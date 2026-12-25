import { localDay, MAX_CHECKIN_PHOTOS, MAX_PHOTO_EDGE, type CheckinLandmark, type CheckinRecord, type CheckinPhoto, type SaveCheckinInput } from './model';

export const CHECKIN_STORAGE_KEY = 'travelmap:checkins:v1';
export const CHECKIN_LIMIT = 1000;
const MAX_BACKUP_LENGTH = 8_000_000;
const EMPTY: readonly CheckinRecord[] = Object.freeze([]);
const TYPES = new Set(['5A', '4A', '3A', '2A', 'hotel', 'residence', 'ancient_village', 'urban_residence']);

interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface RepositoryOptions {
  storage: StoragePort | (() => StoragePort);
  now?: () => number;
  createId?: () => string;
}

export type SaveCheckinMetadataInput = Omit<SaveCheckinInput, 'photos'> & { photos?: CheckinPhoto[] };
export interface UpdateCheckinMetadataInput { title: string; note: string; photos: CheckinPhoto[] }

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('记录结构无效');
  return value as Record<string, unknown>;
}

function boundedText(value: unknown, max: number, label: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f]/.test(value)) {
    throw new Error(`${label}无效`);
  }
  return value.trim();
}

function timestamp(value: unknown, now: number, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > now + 5000) {
    throw new Error(`${label}无效或晚于当前时间`);
  }
  return value;
}

function utcDay(timestamp: number): string { return new Date(timestamp).toISOString().slice(0, 10); }

// A historical visit date was written in the visitor's local time zone. UTC−12
// through UTC+14 are valid, so travelling must not make a good backup unreadable.
function possibleDays(timestamp: number): [string, string] {
  return [utcDay(timestamp - 12 * 3_600_000), utcDay(timestamp + 14 * 3_600_000)];
}

function day(value: unknown, now: number, historical = false): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('到访日期无效');
  const date = new Date(`${value}T12:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value || value > (historical ? possibleDays(now)[1] : localDay(now))) {
    throw new Error('到访日期无效或晚于今天');
  }
  return value;
}

function landmark(value: unknown): CheckinLandmark {
  const v = object(value);
  const coordinates = v.location;
  if (!Array.isArray(coordinates) || coordinates.length !== 2 || !coordinates.every((n) => typeof n === 'number' && Number.isFinite(n)) ||
      Math.abs(coordinates[0]) > 180 || Math.abs(coordinates[1]) > 90) throw new Error('地标坐标无效');
  if (typeof v.type !== 'string' || !TYPES.has(v.type)) throw new Error('地标类型无效');
  return {
    id: boundedText(v.id, 160, '地标编号'),
    name: boundedText(v.name, 160, '地标名称'),
    type: v.type as CheckinLandmark['type'],
    location: [coordinates[0], coordinates[1]],
    regionAdcode: boundedText(v.regionAdcode, 32, '地区编号'),
  };
}

function note(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2000) throw new Error('游记正文最多 2000 字');
  return value.trim();
}

function title(value: unknown): string {
  if (typeof value !== 'string' || value.length > 80 || /[\u0000-\u001f]/.test(value)) throw new Error('游记标题最多 80 字，不能包含换行');
  return value.trim();
}

export function validateCheckinPhoto(value: unknown): CheckinPhoto {
  const v = object(value);
  if (!Number.isInteger(v.width) || !Number.isInteger(v.height) || (v.width as number) < 1 || (v.height as number) < 1 ||
      (v.width as number) > MAX_PHOTO_EDGE || (v.height as number) > MAX_PHOTO_EDGE) throw new Error(`照片长边最多 ${MAX_PHOTO_EDGE} 像素`);
  if (typeof v.caption !== 'string' || v.caption.length > 120) throw new Error('照片说明最多 120 字');
  return { id: boundedText(v.id, 160, '照片编号'), width: v.width as number, height: v.height as number, caption: v.caption.trim() };
}

function photoList(value: unknown): CheckinPhoto[] {
  if (!Array.isArray(value) || value.length > MAX_CHECKIN_PHOTOS) throw new Error(`每篇游记最多 ${MAX_CHECKIN_PHOTOS} 张照片`);
  const items = value.map(validateCheckinPhoto);
  if (new Set(items.map((item) => item.id)).size !== items.length) throw new Error('同篇游记不能重复添加同一张照片');
  return items;
}

function evidence(value: unknown, now: number, fresh: boolean): NonNullable<CheckinRecord['verification']> {
  const v = object(value);
  if (v.coordinateMethod !== 'wgs84-to-gcj02-approx' || v.radiusMeters !== 1000 ||
      typeof v.distanceMeters !== 'number' || !Number.isFinite(v.distanceMeters) || v.distanceMeters < 0 ||
      typeof v.accuracyMeters !== 'number' || !Number.isFinite(v.accuracyMeters) || v.accuracyMeters < 0 || v.accuracyMeters > 150 ||
      v.distanceMeters + v.accuracyMeters + 30 > 1000) throw new Error('附近核验信息无效，请重新定位');
  const verifiedAt = timestamp(v.verifiedAt, now, '核验时间');
  if (fresh && now - verifiedAt > 60_000) throw new Error('定位结果已过期，请重新定位后保存');
  return {
    distanceMeters: v.distanceMeters,
    accuracyMeters: v.accuracyMeters,
    radiusMeters: 1000,
    verifiedAt,
    coordinateMethod: 'wgs84-to-gcj02-approx',
  };
}

function record(value: unknown, now: number): CheckinRecord {
  const v = object(value);
  const visitedOn = day(v.visitedOn, now, true);
  const createdAt = timestamp(v.createdAt, now, '保存时间');
  if (visitedOn > possibleDays(createdAt)[1]) throw new Error('到访日期不能晚于保存日期');
  if (v.kind !== 'manual' && v.kind !== 'nearby') throw new Error('打卡类型无效');
  const verification = v.kind === 'nearby' ? evidence(v.verification, now, false) : undefined;
  if (v.kind === 'manual' && v.verification !== undefined) throw new Error('手动记录不能带有定位核验');
  if (verification) {
    const [earliestDay, latestDay] = possibleDays(verification.verifiedAt);
    if (visitedOn < earliestDay || visitedOn > latestDay || verification.verifiedAt > createdAt + 5000) {
      throw new Error('核验时间与记录日期不符');
    }
  }
  return {
    id: boundedText(v.id, 160, '打卡编号'),
    landmark: landmark(v.landmark),
    visitedOn, createdAt, kind: v.kind, note: note(v.note),
    ...(v.title === undefined ? {} : { title: title(v.title) }),
    ...(v.photos === undefined ? {} : { photos: photoList(v.photos) }),
    ...(verification ? { verification } : {}),
  };
}

function identity(v: CheckinRecord): string { return JSON.stringify([v.landmark.id, v.visitedOn]); }

export function decodeCheckinMetadata(raw: string, now: number): CheckinRecord[] {
  if (raw.length > MAX_BACKUP_LENGTH) throw new Error('备份内容过大');
  let parsed: Record<string, unknown>;
  try { parsed = object(JSON.parse(raw)); } catch { throw new Error('不是有效的打卡 JSON 备份'); }
  if (parsed.v !== 1 || !Array.isArray(parsed.items) || parsed.items.length > CHECKIN_LIMIT) {
    throw new Error(`备份版本无效，或超过 ${CHECKIN_LIMIT} 条记录`);
  }
  const records = parsed.items.map((v) => record(v, now));
  const ids = new Set<string>();
  const keys = new Set<string>();
  for (const item of records) {
    if (ids.has(item.id) || keys.has(identity(item))) throw new Error('备份中有重复的打卡编号或同日地标记录');
    ids.add(item.id); keys.add(identity(item));
  }
  return records;
}

function immutable(records: CheckinRecord[]): readonly CheckinRecord[] {
  records.sort((a, b) => b.visitedOn.localeCompare(a.visitedOn) || b.createdAt - a.createdAt);
  for (const item of records) {
    Object.freeze(item.landmark.location);
    Object.freeze(item.landmark);
    if (item.verification) Object.freeze(item.verification);
    if (item.photos) {
      item.photos.forEach(Object.freeze);
      Object.freeze(item.photos);
    }
    Object.freeze(item);
  }
  return Object.freeze(records);
}

/** No browser dependencies: tests inject memory/quota-failing storage and a clock. */
export function createCheckinRepository(options: RepositoryOptions) {
  const now = options.now ?? Date.now;
  const createId = options.createId ?? (() => globalThis.crypto?.randomUUID?.() ?? `checkin-${now().toString(36)}-${Math.random().toString(36).slice(2)}`);
  const listeners = new Set<() => void>();
  let state: readonly CheckinRecord[] = EMPTY;
  let initialized = false;
  let blocked = false;
  let error: string | null = null;
  let lastRaw: string | null | undefined;
  const storage = () => typeof options.storage === 'function' ? options.storage() : options.storage;
  const emit = () => { for (const cb of listeners) cb(); };

  function refresh(): void {
    const previousError = error;
    let changed = false;
    try {
      const raw = storage().getItem(CHECKIN_STORAGE_KEY);
      if (raw !== lastRaw || blocked || !initialized) {
        const records = raw === null ? [] : decodeCheckinMetadata(raw, now());
        state = immutable(records);
        lastRaw = raw;
        changed = true;
      }
      error = null; blocked = false;
    } catch (cause) {
      error = `打卡存储无法读取：${cause instanceof Error ? cause.message : '浏览器存储不可用'}。原始记录未被覆盖，请先备份或修复存储。`;
      blocked = true;
    }
    initialized = true;
    if (changed || previousError !== error) emit();
  }

  function ensureLoaded() { if (!initialized) refresh(); }

  function beforeWrite() {
    refresh();
    if (blocked) throw new Error(error ?? '打卡存储暂不可用');
  }

  function commit(next: CheckinRecord[]) {
    if (next.length > CHECKIN_LIMIT) throw new Error(`最多保存 ${CHECKIN_LIMIT} 条打卡，请先备份并整理记录`);
    const raw = JSON.stringify({ v: 1, items: next });
    try { storage().setItem(CHECKIN_STORAGE_KEY, raw); }
    catch {
      // Report a failed write to its caller without turning a transient quota
      // problem into a permanent read-only UI. The previous snapshot stays valid.
      throw new Error('打卡保存失败：浏览器存储不可用或空间已满，本次更改未保存。请备份记录后重试。');
    }
    lastRaw = raw;
    state = immutable(next);
    error = null;
    emit();
  }

  function planSave(input: SaveCheckinMetadataInput) {
    beforeWrite();
    const time = now();
    const visitedOn = day(input.visitedOn, time);
    const verification = input.verification === undefined ? undefined : evidence(input.verification, time, true);
    if (verification && (visitedOn !== localDay(time) || visitedOn !== localDay(verification.verifiedAt))) {
      throw new Error('附近核验只可记录今天到访，请重新定位');
    }
    const next = record({
      id: createId(), landmark: input.landmark, visitedOn, createdAt: time,
      kind: verification ? 'nearby' : 'manual', note: input.note,
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.photos === undefined ? {} : { photos: input.photos }),
      ...(verification ? { verification } : {}),
    }, time);
    const existing = state.find((item) => identity(item) === identity(next));
    if (existing) {
      const upgrading = existing.kind === 'manual' && next.kind === 'nearby';
      let combinedPhotos = existing.photos;
      if (next.photos?.length) {
        const combined = new Map((existing.photos ?? []).map((photo) => [photo.id, photo]));
        for (const photo of next.photos) {
          const old = combined.get(photo.id);
          if (old && (old.width !== photo.width || old.height !== photo.height)) throw new Error('照片编号对应了不同尺寸，原照片未被替换');
          combined.set(photo.id, photo);
        }
        combinedPhotos = photoList([...combined.values()]);
      }
      const updated: CheckinRecord = {
        ...existing,
        ...(upgrading ? { kind: next.kind, verification: next.verification, createdAt: time } : {}),
        ...(next.note ? { note: next.note } : {}),
        ...(next.title ? { title: next.title } : {}),
        ...(combinedPhotos ? { photos: combinedPhotos } : {}),
      };
      const changed = JSON.stringify(updated) !== JSON.stringify(existing);
      return { record: changed ? updated : existing, duplicate: true, changed, items: state.map((item) => item.id === existing.id ? updated : item) };
    }
    if (state.some((item) => item.id === next.id)) throw new Error('打卡编号冲突，请重试');
    if (state.length >= CHECKIN_LIMIT) throw new Error(`最多保存 ${CHECKIN_LIMIT} 条打卡，请先备份并整理记录`);
    return { record: next, duplicate: false, changed: true, items: [...state, next] };
  }

  function planUpdate(id: string, input: UpdateCheckinMetadataInput) {
    beforeWrite();
    const existing = state.find((item) => item.id === id);
    if (!existing) throw new Error('这条打卡记录已不存在，请刷新后重试');
    const updated = record({ ...existing, title: title(input.title), note: note(input.note), photos: photoList(input.photos) }, now());
    return { record: updated, items: state.map((item) => item.id === id ? updated : item) };
  }

  function planImport(raw: string) {
    beforeWrite();
    if (typeof raw !== 'string') throw new Error('请粘贴打卡 JSON 备份');
    const incoming = decodeCheckinMetadata(raw, now());
    const merged = new Map(state.map((item) => [identity(item), item]));
    const ids = new Set(state.map((item) => item.id));
    let added = 0;
    let changed = false;
    for (const candidate of incoming) {
      const key = identity(candidate);
      const existing = merged.get(key);
      if (existing) {
        // Restoring/merging must not replace an existing journal or downgrade a
        // nearby check. An empty old journal can acquire the imported content.
        const upgrading = existing.kind === 'manual' && candidate.kind === 'nearby';
        const updated: CheckinRecord = {
          ...existing,
          ...(upgrading ? { kind: candidate.kind, verification: candidate.verification, createdAt: Math.max(existing.createdAt, candidate.createdAt) } : {}),
          ...(!existing.note && candidate.note ? { note: candidate.note } : {}),
          ...(!existing.title && candidate.title ? { title: candidate.title } : {}),
          ...(!existing.photos?.length && candidate.photos?.length ? { photos: candidate.photos } : {}),
        };
        if (JSON.stringify(updated) !== JSON.stringify(existing)) { merged.set(key, updated); changed = true; }
        continue;
      }
      if (ids.has(candidate.id)) throw new Error('备份中的打卡编号与其他记录冲突，未导入');
      merged.set(key, candidate); ids.add(candidate.id); added++; changed = true;
    }
    if (merged.size > CHECKIN_LIMIT) throw new Error(`最多保存 ${CHECKIN_LIMIT} 条打卡，请先备份并整理记录`);
    return { items: [...merged.values()], incoming, added, changed };
  }

  return {
    getSnapshot(): readonly CheckinRecord[] { ensureLoaded(); return state; },
    getError(): string | null { ensureLoaded(); return error; },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    refresh,
    previewSave: planSave,
    previewUpdate: planUpdate,
    previewImport: planImport,
    save(input: SaveCheckinMetadataInput): { record: CheckinRecord; duplicate: boolean } {
      const planned = planSave(input);
      if (planned.changed) commit(planned.items);
      return { record: planned.record, duplicate: planned.duplicate };
    },
    update(id: string, input: UpdateCheckinMetadataInput): CheckinRecord {
      const planned = planUpdate(id, input);
      commit(planned.items);
      return planned.record;
    },
    remove(id: string): void {
      beforeWrite();
      if (!state.some((item) => item.id === id)) return;
      commit(state.filter((item) => item.id !== id));
    },
    exportJson(): string {
      ensureLoaded();
      if (blocked) throw new Error(error ?? '存储记录损坏，无法生成有效备份');
      return JSON.stringify({ v: 1, items: state }, null, 2);
    },
    importJson(raw: string): number {
      const planned = planImport(raw);
      if (planned.changed) commit(planned.items);
      return planned.added;
    },
  };
}
