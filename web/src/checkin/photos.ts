import { MAX_CHECKIN_PHOTOS, MAX_PHOTO_BYTES, MAX_PHOTO_EDGE, type CheckinPhotoDraft } from './model';

export const MAX_ORIGINAL_PHOTO_BYTES = 12 * 1024 * 1024;
export const MAX_ORIGINAL_PHOTO_PIXELS = 40_000_000;
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function fitPhotoSize(width: number, height: number, edge = MAX_PHOTO_EDGE) {
  if (![width, height, edge].every(value => Number.isFinite(value) && value > 0)) throw new Error('照片尺寸无效');
  const scale = Math.min(1, edge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function photoDataUrlBytes(dataUrl: string): number {
  const data = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Math.floor(data.length * 3 / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
}

/** Check file headers before asking the browser to allocate a decoded bitmap. */
export function inspectPhotoHeader(bytes: Uint8Array, type: string): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0;
  let height = 0;
  if (type === 'image/png' && bytes.length >= 24 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value)
    && String.fromCharCode(...bytes.subarray(12, 16)) === 'IHDR') {
    width = view.getUint32(16); height = view.getUint32(20);
  } else if (type === 'image/jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 3 < bytes.length) {
      if (bytes[offset++] !== 0xff) break;
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
      if (offset + 2 > bytes.length) break;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 8) {
        height = view.getUint16(offset + 3); width = view.getUint16(offset + 5); break;
      }
      offset += length;
    }
  } else if (type === 'image/webp' && bytes.length >= 30 && String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF'
    && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP') {
    const chunk = String.fromCharCode(...bytes.subarray(12, 16));
    if (chunk === 'VP8X') {
      width = 1 + bytes[24] + bytes[25] * 256 + bytes[26] * 65536;
      height = 1 + bytes[27] + bytes[28] * 256 + bytes[29] * 65536;
    } else if (chunk === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      width = view.getUint16(26, true) & 0x3fff; height = view.getUint16(28, true) & 0x3fff;
    } else if (chunk === 'VP8L' && bytes[20] === 0x2f) {
      const packed = view.getUint32(21, true);
      width = (packed & 0x3fff) + 1; height = ((packed >>> 14) & 0x3fff) + 1;
    }
  }
  if (!width || !height) throw new Error('照片内容与格式不符，或图片文件已损坏；请使用 JPG、PNG 或 WebP 图片');
  if (width * height > MAX_ORIGINAL_PHOTO_PIXELS || Math.max(width, height) > 18000) {
    throw new Error('照片像素过大，请先缩小到 4000 万像素以内');
  }
  return { width, height };
}

async function decodePhoto(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; release: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch { /* Some browsers require their normal image decoder. */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('照片无法打开，请换一张图片重试');
  }
}

/** Re-encoding strips source EXIF (including GPS). No network requests are made. */
export async function prepareCheckinPhotos(files: readonly File[]): Promise<CheckinPhotoDraft[]> {
  if (files.length > MAX_CHECKIN_PHOTOS) throw new Error(`每次最多选择 ${MAX_CHECKIN_PHOTOS} 张照片`);
  for (const file of files) {
    if (!TYPES.has(file.type)) throw new Error('请选择 JPG、PNG 或 WebP 照片，暂不支持 HEIC 和 GIF');
    if (!file.size || file.size > MAX_ORIGINAL_PHOTO_BYTES) throw new Error('每张原图需小于 12 MB，且不能为空文件');
  }
  const result: CheckinPhotoDraft[] = [];
  for (const file of files) {
    inspectPhotoHeader(new Uint8Array(await file.arrayBuffer()), file.type);
    const decoded = await decodePhoto(file);
    try {
      if (decoded.width * decoded.height > MAX_ORIGINAL_PHOTO_PIXELS || !decoded.width || !decoded.height) throw new Error('照片尺寸过大或无效');
      let size = fitPhotoSize(decoded.width, decoded.height);
      const canvas = document.createElement('canvas');
      let dataUrl = '';
      for (let attempt = 0; attempt < 7; attempt++) {
        canvas.width = size.width; canvas.height = size.height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('当前浏览器无法处理照片，请使用新版浏览器');
        context.fillStyle = '#ffffff'; context.fillRect(0, 0, size.width, size.height);
        context.drawImage(decoded.source, 0, 0, size.width, size.height);
        for (const quality of [0.88, 0.76, 0.64, 0.5, 0.38]) {
          dataUrl = canvas.toDataURL('image/jpeg', quality);
          if (!dataUrl.startsWith('data:image/jpeg;base64,')) throw new Error('当前浏览器不支持照片压缩');
          if (photoDataUrlBytes(dataUrl) <= MAX_PHOTO_BYTES) break;
        }
        if (photoDataUrlBytes(dataUrl) <= MAX_PHOTO_BYTES) break;
        size = fitPhotoSize(size.width, size.height, Math.max(1, Math.floor(Math.max(size.width, size.height) * 0.8)));
      }
      if (!dataUrl || photoDataUrlBytes(dataUrl) > MAX_PHOTO_BYTES) throw new Error('照片压缩后仍过大，请选择较小的图片');
      const id = typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `photo-${Date.now()}-${Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16)).join('')}`;
      result.push({ id, width: canvas.width, height: canvas.height, caption: '', dataUrl });
      canvas.width = 0; canvas.height = 0;
    } finally {
      decoded.release();
    }
  }
  return result;
}
