import { MAX_PHOTO_BYTES, MAX_PHOTO_EDGE } from './model';
import { validateCheckinPhoto } from './repository';

export const MAX_CHECKIN_BACKUP_LENGTH = 60 * 1024 * 1024;
export interface StoredCheckinPhoto { id: string; width: number; height: number; dataUrl: string }
export interface CheckinPhotoPort {
  get(id: string): Promise<StoredCheckinPhoto | undefined>;
  /** Atomic, never overwrites an existing id; returns only ids inserted by this call. */
  putIfAbsent(photos: readonly StoredCheckinPhoto[]): Promise<string[]>;
  delete(ids: readonly string[]): Promise<void>;
}

function jpegSize(binary: string): [number, number] {
  const byte = (offset: number) => binary.charCodeAt(offset);
  if (binary.length < 20 || byte(0) !== 0xff || byte(1) !== 0xd8 || byte(2) !== 0xff ||
      byte(binary.length - 2) !== 0xff || byte(binary.length - 1) !== 0xd9) throw new Error('照片不是完整的 JPEG 图片');
  let offset = 2;
  let dimensions: [number, number] | undefined;
  const frames = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  while (offset < binary.length - 2) {
    if (byte(offset++) !== 0xff) throw new Error('JPEG 图片头无效');
    while (byte(offset) === 0xff) offset++;
    const marker = byte(offset++);
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9 || offset + 2 > binary.length) break;
    const length = byte(offset) * 256 + byte(offset + 1);
    if (length < 2 || offset + length > binary.length - 2) throw new Error('JPEG 图片内容不完整');
    if (frames.has(marker)) {
      if (length < 8) throw new Error('JPEG 图片尺寸无效');
      dimensions = [byte(offset + 5) * 256 + byte(offset + 6), byte(offset + 3) * 256 + byte(offset + 4)];
    }
    if (marker === 0xda) {
      if (!dimensions || offset + length >= binary.length - 2) throw new Error('JPEG 图片缺少像素内容');
      return dimensions;
    }
    offset += length;
  }
  throw new Error('JPEG 图片缺少有效像素内容');
}

/** Validates bytes and dimensions, not merely the MIME label supplied by a file. */
export function validateStoredCheckinPhoto(value: unknown): StoredCheckinPhoto {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('照片数据无效');
  const item = value as Record<string, unknown>;
  const meta = validateCheckinPhoto({ ...item, caption: '' });
  if (typeof item.dataUrl !== 'string' || !item.dataUrl.startsWith('data:image/jpeg;base64,')) throw new Error('照片只支持 JPEG 格式');
  const encoded = item.dataUrl.slice('data:image/jpeg;base64,'.length);
  if (encoded.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4 || encoded.length % 4 !== 0 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) throw new Error('照片编码无效或超过大小限制');
  let binary: string;
  try { binary = atob(encoded); } catch { throw new Error('照片编码无效'); }
  if (binary.length > MAX_PHOTO_BYTES) throw new Error(`每张照片压缩后最多 ${Math.round(MAX_PHOTO_BYTES / 1000)} KB`);
  const [width, height] = jpegSize(binary);
  if (!width || !height || width > MAX_PHOTO_EDGE || height > MAX_PHOTO_EDGE || width !== meta.width || height !== meta.height) {
    throw new Error(`照片实际尺寸与记录不符，或超过 ${MAX_PHOTO_EDGE} 像素`);
  }
  return { id: meta.id, width, height, dataUrl: item.dataUrl };
}

export function samePhoto(a: StoredCheckinPhoto, b: StoredCheckinPhoto): boolean {
  return a.width === b.width && a.height === b.height && a.dataUrl === b.dataUrl;
}

/** Browser IndexedDB stores photo payloads separately from the small localStorage manifest. */
export function createIndexedDbPhotoPort(): CheckinPhotoPort {
  let opening: Promise<IDBDatabase> | undefined;
  function database(): Promise<IDBDatabase> {
    if (!opening) {
      opening = new Promise<IDBDatabase>((resolve, reject) => {
        if (typeof indexedDB === 'undefined') { reject(new Error('浏览器不支持照片存储，请更换浏览器或关闭隐私限制')); return; }
        const request = indexedDB.open('travelmap-checkin-photos', 1);
        let settled = false;
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains('photos')) request.result.createObjectStore('photos', { keyPath: 'id' });
        };
        request.onsuccess = () => {
          if (settled) { request.result.close(); return; }
          settled = true;
          request.result.onversionchange = () => { request.result.close(); opening = undefined; };
          resolve(request.result);
        };
        request.onerror = () => { settled = true; reject(new Error('照片存储打开失败，请检查浏览器的本地存储设置')); };
        request.onblocked = () => { settled = true; reject(new Error('照片存储被另一个页面占用，请关闭旧页面后重试')); };
      }).catch((cause) => { opening = undefined; throw cause; });
    }
    return opening;
  }

  return {
    async get(id) {
      const db = await database();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction('photos', 'readonly');
        const request = transaction.objectStore('photos').get(id);
        let result: StoredCheckinPhoto | undefined;
        request.onsuccess = () => { result = request.result as StoredCheckinPhoto | undefined; };
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = transaction.onabort = () => reject(new Error('照片读取失败，请重试'));
      });
    },
    async putIfAbsent(values) {
      const photos = values.map(validateStoredCheckinPhoto);
      if (!photos.length) return [];
      const db = await database();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction('photos', 'readwrite');
        const objectStore = transaction.objectStore('photos');
        const inserted: string[] = [];
        let conflict: Error | undefined;
        for (const photo of photos) {
          const request = objectStore.get(photo.id);
          request.onsuccess = () => {
            if (conflict) return;
            if (request.result !== undefined) {
              if (!samePhoto(request.result as StoredCheckinPhoto, photo)) {
                conflict = new Error('照片编号冲突，已有图片未被覆盖，请重新选择照片');
                transaction.abort();
              }
            } else {
              objectStore.add(photo);
              inserted.push(photo.id);
            }
          };
        }
        transaction.oncomplete = () => resolve(inserted);
        transaction.onerror = transaction.onabort = () => reject(conflict ?? new Error('照片保存失败，可能是浏览器存储空间不足，本次内容未保存'));
      });
    },
    async delete(ids) {
      if (!ids.length) return;
      const db = await database();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction('photos', 'readwrite');
        const objectStore = transaction.objectStore('photos');
        ids.forEach((id) => { objectStore.delete(id); });
        transaction.oncomplete = () => resolve();
        transaction.onerror = transaction.onabort = () => reject(new Error('临时照片清理失败'));
      });
    },
  };
}

/** Small dependency-free test adapter with the same no-overwrite transaction semantics. */
export function createMemoryPhotoPort(initial: StoredCheckinPhoto[] = []): CheckinPhotoPort {
  const entries = new Map(initial.map((photo) => [photo.id, validateStoredCheckinPhoto(photo)]));
  return {
    async get(id) { const found = entries.get(id); return found ? { ...found } : undefined; },
    async putIfAbsent(values) {
      const planned = values.map(validateStoredCheckinPhoto);
      const incoming = new Map<string, StoredCheckinPhoto>();
      for (const photo of planned) {
        const existing = entries.get(photo.id) ?? incoming.get(photo.id);
        if (existing && !samePhoto(existing, photo)) throw new Error('照片编号冲突，已有图片未被覆盖');
        incoming.set(photo.id, photo);
      }
      const inserted: string[] = [];
      incoming.forEach((photo, id) => { if (!entries.has(id)) { entries.set(id, photo); inserted.push(id); } });
      return inserted;
    },
    async delete(ids) { ids.forEach((id) => { entries.delete(id); }); },
  };
}
