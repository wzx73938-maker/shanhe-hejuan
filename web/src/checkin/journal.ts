import type { CheckinPhoto, CheckinPhotoDraft, CheckinRecord, SaveCheckinInput, UpdateCheckinInput } from './model';
import { createCheckinRepository, validateCheckinPhoto, type SaveCheckinMetadataInput } from './repository';
import { MAX_CHECKIN_BACKUP_LENGTH, samePhoto, validateStoredCheckinPhoto, type CheckinPhotoPort, type StoredCheckinPhoto } from './photoStorage';

interface JournalOptions {
  repository: ReturnType<typeof createCheckinRepository>;
  photos: CheckinPhotoPort;
  withWriteLock?: <T>(operation: () => Promise<T>) => Promise<T>;
}

function references(records: readonly CheckinRecord[]): Map<string, CheckinPhoto> {
  const result = new Map<string, CheckinPhoto>();
  for (const item of records) {
    for (const photo of item.photos ?? []) {
      const previous = result.get(photo.id);
      if (previous && (previous.width !== photo.width || previous.height !== photo.height)) throw new Error('照片编号对应了不同尺寸的图片，操作已取消');
      result.set(photo.id, photo);
    }
  }
  return result;
}

function drafts(value: CheckinPhotoDraft[] | undefined) {
  if (value === undefined) return { metadata: undefined, payloads: [] as StoredCheckinPhoto[] };
  if (!Array.isArray(value) || value.length > 6) throw new Error('每篇游记最多 6 张照片');
  const metadata = value.map(validateCheckinPhoto);
  if (new Set(metadata.map((photo) => photo.id)).size !== metadata.length) throw new Error('同篇游记不能重复添加同一张照片');
  const payloads = value.map(validateStoredCheckinPhoto);
  return { metadata, payloads };
}

/** Coordinates localStorage metadata with IndexedDB payloads; no location data is involved. */
export function createCheckinJournal({ repository, photos, withWriteLock }: JournalOptions) {
  let pending = Promise.resolve();
  function serialized<T>(operation: () => Promise<T>): Promise<T> {
    const result = pending.then(() => withWriteLock ? withWriteLock(operation) : operation());
    pending = result.then(() => undefined, () => undefined);
    return result;
  }

  async function read(id: string): Promise<StoredCheckinPhoto> {
    const stored = await photos.get(id);
    if (!stored) throw new Error('有照片在当前浏览器中缺失，请恢复包含照片的完整备份后重试');
    const valid = validateStoredCheckinPhoto(stored);
    if (valid.id !== id) throw new Error('照片编号与存储内容不符');
    return valid;
  }

  async function checkReferences(records: readonly CheckinRecord[], payloads: readonly StoredCheckinPhoto[] = []) {
    const supplied = new Map(payloads.map((photo) => [photo.id, photo]));
    for (const [id, meta] of references(records)) {
      const photo = supplied.get(id) ?? await read(id);
      if (photo.width !== meta.width || photo.height !== meta.height) throw new Error('照片尺寸与游记记录不符，操作已取消');
    }
  }

  async function cleanup(inserted: readonly string[]) {
    if (!inserted.length) return;
    try {
      repository.refresh();
      // If the current manifest is unreadable, it is unsafe to assume an image
      // is unreferenced. Retaining an orphan is preferable to deleting a visit.
      if (repository.getError()) return;
      const used = references(repository.getSnapshot());
      await photos.delete(inserted.filter((id) => !used.has(id)));
    } catch { /* A cleanup failure must never mask the original save error. */ }
  }

  async function withPhotos<T>(payloads: readonly StoredCheckinPhoto[], commit: () => T): Promise<T> {
    const inserted = await photos.putIfAbsent(payloads);
    try { return commit(); }
    catch (cause) { await cleanup(inserted); throw cause; }
  }

  return {
    save(input: SaveCheckinInput): Promise<{ record: CheckinRecord; duplicate: boolean }> {
      return serialized(async () => {
        const prepared = drafts(input.photos);
        const metadata: SaveCheckinMetadataInput = { ...input, photos: prepared.metadata };
        const planned = repository.previewSave(metadata);
        references(planned.items);
        await checkReferences([planned.record], prepared.payloads);
        return withPhotos(prepared.payloads, () => repository.save(metadata));
      });
    },
    update(id: string, input: UpdateCheckinInput): Promise<CheckinRecord> {
      return serialized(async () => {
        const prepared = drafts(input.photos);
        if (!prepared.metadata) throw new Error('照片列表无效');
        const metadata = { title: input.title, note: input.note, photos: prepared.metadata };
        const planned = repository.previewUpdate(id, metadata);
        references(planned.items);
        await checkReferences([planned.record], prepared.payloads);
        return withPhotos(prepared.payloads, () => repository.update(id, metadata));
      });
    },
    remove(id: string): Promise<void> {
      return serialized(async () => {
        // Keep image payloads for the UI's undo operation. Only metadata is removed.
        repository.remove(id);
      });
    },
    readPhoto(id: string): Promise<string> { return read(id).then((photo) => photo.dataUrl); },
    exportJson(): Promise<string> {
      return serialized(async () => {
        repository.refresh();
        if (repository.getError()) throw new Error(repository.getError() ?? '打卡存储无法读取');
        const items = repository.getSnapshot();
        const payloads: StoredCheckinPhoto[] = [];
        let length = JSON.stringify(items).length + 100;
        for (const [id, meta] of references(items)) {
          const photo = await read(id);
          if (photo.width !== meta.width || photo.height !== meta.height) throw new Error('有照片尺寸与记录不符，完整备份未生成');
          length += photo.dataUrl.length + 300;
          if (length > MAX_CHECKIN_BACKUP_LENGTH) throw new Error('完整照片备份超过 60 MB，请减少照片后重试');
          payloads.push(photo);
        }
        const raw = JSON.stringify({ v: 2, items, photos: payloads });
        if (raw.length > MAX_CHECKIN_BACKUP_LENGTH) throw new Error('完整照片备份超过 60 MB，请减少照片后重试');
        return raw;
      });
    },
    importJson(raw: string): Promise<number> {
      return serialized(async () => {
        if (typeof raw !== 'string' || raw.length > MAX_CHECKIN_BACKUP_LENGTH) throw new Error('备份内容无效或超过 60 MB');
        let parsed: Record<string, unknown>;
        try {
          const value = JSON.parse(raw);
          if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
          parsed = value as Record<string, unknown>;
        } catch { throw new Error('不是有效的打卡 JSON 备份'); }
        if (parsed.v !== 1 && parsed.v !== 2) throw new Error('不支持此打卡备份版本');
        const metadata = JSON.stringify({ v: 1, items: parsed.items });
        const planned = repository.previewImport(metadata);
        references(planned.items);
        let payloads: StoredCheckinPhoto[] = [];
        if (parsed.v === 2) {
          if (!Array.isArray(parsed.photos) || parsed.photos.length > 6000) throw new Error('备份照片列表无效');
          payloads = parsed.photos.map(validateStoredCheckinPhoto);
          const supplied = new Map(payloads.map((photo) => [photo.id, photo]));
          if (supplied.size !== payloads.length) throw new Error('备份包含重复的照片编号');
          const incoming = references(planned.incoming);
          if (supplied.size !== incoming.size || [...incoming.keys()].some((id) => !supplied.has(id))) {
            throw new Error('备份照片不完整或包含未引用图片，未恢复任何内容');
          }
          await checkReferences(planned.incoming, payloads);
          // Validate every collision before starting any image write, including
          // images on a duplicate journal that will remain unchanged locally.
          for (const photo of payloads) {
            const existing = await photos.get(photo.id);
            if (existing && !samePhoto(validateStoredCheckinPhoto(existing), photo)) throw new Error('照片编号冲突，已有图片未被覆盖');
          }
        }
        await checkReferences(planned.items, payloads);
        const used = references(planned.items);
        return withPhotos(payloads.filter((photo) => used.has(photo.id)), () => repository.importJson(metadata));
      });
    },
  };
}
