import test from 'node:test';
import assert from 'node:assert/strict';
import { createCheckinRepository, CHECKIN_STORAGE_KEY, CHECKIN_LIMIT } from '../web/src/checkin/repository.ts';
import { localDay } from '../web/src/checkin/model.ts';

const NOW = new Date(2026, 10, 15, 12, 0, 0).getTime();
const LANDMARK = { id: 'west-lake', name: '西湖', type: '5A', location: [120.14, 30.24], regionAdcode: '330106' };
const nearby = (verifiedAt = NOW) => ({
  distanceMeters: 300.25, accuracyMeters: 20, radiusMeters: 1000, verifiedAt,
  coordinateMethod: 'wgs84-to-gcj02-approx',
});
const input = (overrides = {}) => ({ landmark: LANDMARK, visitedOn: localDay(NOW), note: '风景很好', ...overrides });
let harnessSequence = 0;
function harness(raw = null) {
  const prefix = ++harnessSequence;
  let stored = raw;
  let writes = 0;
  let fail = false;
  let clock = NOW;
  let sequence = 0;
  const storage = {
    getItem(key) { assert.equal(key, CHECKIN_STORAGE_KEY); return stored; },
    setItem(key, value) {
      assert.equal(key, CHECKIN_STORAGE_KEY);
      if (fail) throw new Error('QuotaExceededError');
      stored = value; writes++;
    },
  };
  const repository = createCheckinRepository({ storage, now: () => clock, createId: () => `record-${prefix}-${++sequence}` });
  return {
    repository, raw: () => stored, writes: () => writes,
    failWrites: (value = true) => { fail = value; },
    clock: (value) => { clock = value; },
    externalWrite: (value) => { stored = value; },
  };
}
const backup = (items) => JSON.stringify({ v: 1, items });

test('empty repository exposes a stable immutable snapshot without writing', () => {
  const h = harness();
  const first = h.repository.getSnapshot();
  assert.equal(first, h.repository.getSnapshot());
  assert.deepEqual(first, []);
  assert.ok(Object.isFrozen(first));
  assert.equal(h.writes(), 0);
});

test('manual record persists only a sanitized landmark and reloads', () => {
  const h = harness();
  const source = { ...LANDMARK, visitorGps: [120, 30] };
  const saved = h.repository.save(input({ landmark: source, note: '  风景很好  ' }));
  assert.equal(saved.duplicate, false);
  assert.equal(saved.record.kind, 'manual');
  assert.equal(saved.record.note, '风景很好');
  assert.equal(saved.record.landmark.visitorGps, undefined);
  assert.equal(saved.record.verification, undefined);
  assert.deepEqual(harness(h.raw()).repository.getSnapshot(), [saved.record]);
  assert.throws(() => { saved.record.landmark.location[0] = 1; }, TypeError);
});

test('same landmark on same date is idempotent but another date is separate', () => {
  const h = harness();
  const first = h.repository.save(input());
  const again = h.repository.save(input());
  assert.equal(again.duplicate, true);
  assert.equal(again.record.id, first.record.id);
  assert.equal(h.writes(), 1);
  h.repository.save(input({ visitedOn: '2026-11-14' }));
  assert.equal(h.repository.getSnapshot().length, 2);
});

test('fresh nearby evidence upgrades a manual record without duplicating it', () => {
  const h = harness();
  const original = h.repository.save(input());
  const result = h.repository.save(input({ verification: nearby(), note: '' }));
  assert.equal(result.duplicate, true);
  assert.equal(result.record.id, original.record.id);
  assert.equal(result.record.kind, 'nearby');
  assert.equal(result.record.note, original.record.note);
  assert.equal(h.repository.getSnapshot().length, 1);
  assert.equal(h.repository.save(input()).record.kind, 'nearby');
});

test('quota errors never publish a successful add or removal', () => {
  const h = harness();
  const saved = h.repository.save(input());
  const snapshot = h.repository.getSnapshot();
  const raw = h.raw();
  h.failWrites();
  assert.throws(() => h.repository.save(input({ visitedOn: '2026-11-14' })), /保存失败/);
  assert.equal(h.repository.getSnapshot(), snapshot);
  assert.equal(h.raw(), raw);
  assert.equal(h.repository.getError(), null);
  assert.throws(() => h.repository.remove(saved.record.id), /保存失败/);
  assert.equal(h.repository.getSnapshot(), snapshot);
  h.failWrites(false);
  h.repository.remove(saved.record.id);
  assert.equal(h.repository.getSnapshot().length, 0);
  assert.equal(h.repository.getError(), null);
});

test('invalid and future dates, long notes, bad coordinates and types reject before writing', () => {
  for (const bad of [
    { visitedOn: '2026-02-30' }, { visitedOn: '2026-11-16' }, { visitedOn: '2026-2-1' },
    { note: '字'.repeat(2001) }, { note: 3 },
    { landmark: { ...LANDMARK, type: 'secret-type' } },
    { landmark: { ...LANDMARK, location: [NaN, 30] } },
    { landmark: { ...LANDMARK, location: [181, 30] } },
    { landmark: { ...LANDMARK, name: '' } },
  ]) {
    const h = harness();
    assert.throws(() => h.repository.save(input(bad)));
    assert.equal(h.writes(), 0);
  }
});

test('nearby save rejects stale, future, imprecise and uncertainty-overlapping evidence', () => {
  for (const bad of [
    nearby(NOW - 60_001), nearby(NOW + 5001),
    { ...nearby(), accuracyMeters: 151 },
    { ...nearby(), distanceMeters: 960, accuracyMeters: 20 },
    { ...nearby(), radiusMeters: 2000 },
    { ...nearby(), distanceMeters: Infinity },
    { ...nearby(), coordinateMethod: 'raw-gps' },
  ]) {
    const h = harness();
    assert.throws(() => h.repository.save(input({ verification: bad })));
    assert.equal(h.writes(), 0);
  }
  const h = harness();
  assert.throws(() => h.repository.save(input({ visitedOn: '2026-11-14', verification: nearby() })), /今天/);
});

test('nearby bound is inclusive and only summary evidence is saved', () => {
  const h = harness();
  const saved = h.repository.save(input({ verification: { ...nearby(), distanceMeters: 950, accuracyMeters: 20, gps: [1, 2] } }));
  assert.equal(saved.record.kind, 'nearby');
  assert.equal(saved.record.verification.gps, undefined);
  assert.equal(saved.record.verification.distanceMeters, 950);
});

test('corrupt stored data blocks destructive overwrite and remains available for external repair', () => {
  const raw = '{not-json';
  const h = harness(raw);
  assert.deepEqual(h.repository.getSnapshot(), []);
  assert.match(h.repository.getError(), /未被覆盖/);
  assert.throws(() => h.repository.save(input()), /无法读取/);
  assert.throws(() => h.repository.exportJson(), /无法读取/);
  assert.equal(h.raw(), raw);
  h.externalWrite(null);
  h.repository.refresh();
  h.repository.save(input());
  assert.equal(h.repository.getSnapshot().length, 1);
});

test('storage getter denial is handled without crashing read and blocks writes', () => {
  const repository = createCheckinRepository({ storage: () => { throw new Error('denied'); }, now: () => NOW });
  assert.deepEqual(repository.getSnapshot(), []);
  assert.match(repository.getError(), /无法读取/);
  assert.throws(() => repository.save(input()), /无法读取/);
});

test('backups merge idempotently, preserve current records and keep historical nearby evidence', () => {
  const source = harness();
  source.repository.save(input({ verification: nearby() }));
  const h = harness();
  h.clock(NOW + 3 * 86400000);
  assert.equal(h.repository.importJson(source.repository.exportJson()), 1);
  assert.equal(h.repository.getSnapshot()[0].kind, 'nearby');
  assert.equal(h.repository.importJson(source.repository.exportJson()), 0);
  assert.equal(h.writes(), 1);
  h.repository.save(input({ landmark: { ...LANDMARK, id: 'another-spot' } }));
  assert.equal(h.repository.importJson(backup([])), 0);
  assert.equal(h.repository.getSnapshot().length, 2);
});

test('import upgrades manual evidence without downgrading verified records', () => {
  const source = harness();
  source.repository.save(input({ verification: nearby() }));
  const h = harness();
  const manual = h.repository.save(input());
  const manualBackup = h.repository.exportJson();
  assert.equal(h.repository.importJson(source.repository.exportJson()), 0);
  assert.equal(h.repository.getSnapshot()[0].id, manual.record.id);
  assert.equal(h.repository.getSnapshot()[0].kind, 'nearby');
  h.repository.importJson(manualBackup);
  assert.equal(h.repository.getSnapshot()[0].kind, 'nearby');
});

test('a partially invalid, duplicate, conflicting or unknown-version backup writes nothing', () => {
  const source = harness();
  const good = source.repository.save(input()).record;
  const raws = [
    backup([good, { ...good, id: 'bad-date', visitedOn: '2026-99-99' }]),
    backup([good, good]),
    JSON.stringify({ v: 2, items: [good] }),
    backup([{ ...good, kind: 'manual', verification: nearby() }]),
    backup([{ ...good, kind: 'nearby', verification: nearby(NOW + 10000) }]),
  ];
  for (const raw of raws) {
    const h = harness();
    assert.throws(() => h.repository.importJson(raw));
    assert.equal(h.writes(), 0);
    assert.deepEqual(h.repository.getSnapshot(), []);
  }
  const h = harness();
  const current = h.repository.save(input()).record;
  assert.throws(() => h.repository.importJson(backup([{ ...good, id: current.id, landmark: { ...LANDMARK, id: 'other' } } ])), /冲突/);
  assert.equal(h.repository.getSnapshot().length, 1);
});

test('refresh reacts to another tab and failed reload retains the last valid snapshot', () => {
  const h = harness();
  const source = harness();
  let notifications = 0;
  h.repository.getSnapshot();
  h.repository.subscribe(() => { notifications++; });
  source.repository.save(input());
  h.externalWrite(source.repository.exportJson());
  h.repository.refresh();
  assert.equal(h.repository.getSnapshot().length, 1);
  const snapshot = h.repository.getSnapshot();
  h.externalWrite('broken');
  h.repository.refresh();
  assert.equal(h.repository.getSnapshot(), snapshot);
  assert.match(h.repository.getError(), /无法读取/);
  assert.equal(notifications, 2);
});

test('overflowing backup rejects rather than silently truncating', () => {
  const h = harness();
  assert.throws(() => h.repository.importJson(backup(Array(CHECKIN_LIMIT + 1).fill({}))), /超过/);
  assert.equal(h.writes(), 0);
});

test('historical nearby backups stay valid across global time zones', () => {
  const instant = Date.parse('2026-11-15T11:30:00Z');
  // At this instant UTC−12 is still Nov 14, while UTC+14 is already Nov 16.
  for (const visitedOn of ['2026-11-14', '2026-11-15', '2026-11-16']) {
    const h = harness();
    h.clock(instant);
    const historical = {
      id: 'traveller', landmark: LANDMARK, visitedOn, createdAt: instant,
      kind: 'nearby', note: '旅行中的本地日期', verification: nearby(instant),
    };
    assert.equal(h.repository.importJson(backup([historical])), 1);
    const restored = harness(h.raw());
    restored.clock(instant + 3600000);
    assert.equal(restored.repository.getSnapshot()[0].visitedOn, visitedOn);
    assert.equal(restored.repository.getError(), null);
  }
  const h = harness();
  h.clock(instant);
  assert.throws(() => h.repository.importJson(backup([{
    id: 'bad-date', landmark: LANDMARK, visitedOn: '2026-11-13', createdAt: instant,
    kind: 'nearby', note: '', verification: nearby(instant),
  }])), /核验时间与记录日期不符/);
  // New manual entries still cannot select tomorrow in the current local zone.
  const tomorrow = new Date(instant); tomorrow.setDate(tomorrow.getDate() + 1);
  assert.throws(() => h.repository.save(input({ visitedOn: localDay(tomorrow.getTime()) })), /晚于今天/);
});

test('same-day resave updates non-empty note without losing nearby evidence or clearing old notes', () => {
  const h = harness();
  const saved = h.repository.save(input({ verification: nearby() })).record;
  const updated = h.repository.save(input({ note: '补充到访感想' }));
  assert.equal(updated.duplicate, true);
  assert.equal(updated.record.id, saved.id);
  assert.equal(updated.record.kind, 'nearby');
  assert.equal(updated.record.note, '补充到访感想');
  assert.deepEqual(updated.record.verification, saved.verification);
  assert.equal(h.repository.getSnapshot().length, 1);
  const writes = h.writes();
  const emptyResave = h.repository.save(input({ note: '   ' }));
  assert.equal(emptyResave.record.note, '补充到访感想');
  assert.equal(h.writes(), writes);
});
