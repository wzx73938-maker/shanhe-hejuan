import test from 'node:test';
import assert from 'node:assert/strict';
import { createCheckinRepository } from '../web/src/checkin/repository.ts';
import { createCheckinJournal } from '../web/src/checkin/journal.ts';
import { createMemoryPhotoPort, validateStoredCheckinPhoto } from '../web/src/checkin/photoStorage.ts';
import { localDay } from '../web/src/checkin/model.ts';

const NOW = new Date(2026, 10, 15, 12).getTime();
const LANDMARK = { id: 'west-lake', name: '西湖', type: '5A', location: [120.14, 30.24], regionAdcode: '330106' };
const evidence = { distanceMeters: 100, accuracyMeters: 20, radiusMeters: 1000, verifiedAt: NOW, coordinateMethod: 'wgs84-to-gcj02-approx' };
const input = (extra = {}) => ({ landmark: LANDMARK, visitedOn: localDay(NOW), note: '', ...extra });
function photo(id = 'photo-1', width = 30, height = 20, pixel = 17) {
  // Small deterministic JPEG marker fixture; no EXIF or visitor coordinates.
  const bytes = [255, 216, 255, 192, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 17, 0,
    255, 218, 0, 8, 1, 1, 0, 0, 63, 0, pixel, 255, 217];
  return { id, width, height, caption: '湖边留影', dataUrl: `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}` };
}
let sequence = 0;
function harness(existingPhotos = []) {
  let raw = null;
  let fail = false;
  let writes = 0;
  let photoWrites = 0;
  const memory = createMemoryPhotoPort(existingPhotos);
  let rejectImages = false;
  const photoPort = {
    get: (id) => memory.get(id),
    async putIfAbsent(values) {
      if (rejectImages) throw new Error('照片空间不足');
      if (values.length) photoWrites++;
      return memory.putIfAbsent(values);
    },
    delete: (ids) => memory.delete(ids),
  };
  const repository = createCheckinRepository({
    storage: { getItem: () => raw, setItem: (_key, value) => { if (fail) throw new Error('quota'); raw = value; writes++; } },
    now: () => NOW, createId: () => `journal-${++sequence}`,
  });
  const journal = createCheckinJournal({ repository, photos: photoPort });
  return { repository, journal, memory, writes: () => writes, photoWrites: () => photoWrites, raw: () => raw,
    failMetadata: (value = true) => { fail = value; }, failImages: () => { rejectImages = true; } };
}

test('photo save splits image payload from immutable localStorage metadata', async () => {
  const h = harness();
  const image = photo();
  const saved = await h.journal.save(input({ title: '西湖半日', note: '沿湖散步', photos: [image] }));
  assert.equal(saved.record.title, '西湖半日');
  assert.equal(saved.record.photos[0].caption, '湖边留影');
  assert.equal(saved.record.photos[0].dataUrl, undefined);
  assert.equal(h.raw().includes('data:image'), false);
  assert.equal(await h.journal.readPhoto(image.id), image.dataUrl);
  assert.ok(Object.isFrozen(saved.record.photos));
});

test('text-only old records need no IndexedDB and support 2000 characters', async () => {
  const h = harness();
  await h.journal.save(input({ note: '字'.repeat(2000) }));
  assert.equal(h.repository.getSnapshot()[0].note.length, 2000);
  assert.equal(h.photoWrites(), 0);
  const backup = JSON.parse(await h.journal.exportJson());
  assert.equal(backup.v, 2);
  assert.deepEqual(backup.photos, []);
});

test('same-day save updates provided journal while empty drafts preserve it', async () => {
  const h = harness();
  const first = await h.journal.save(input({ title: '原游记', note: '原正文', photos: [photo()] }));
  const updated = await h.journal.save(input({ title: '新标题', note: '新正文', photos: [photo('photo-2')] }));
  assert.equal(updated.duplicate, true);
  assert.equal(updated.record.id, first.record.id);
  assert.deepEqual(updated.record.photos.map((item) => item.id), ['photo-1', 'photo-2']);
  const blank = await h.journal.save(input({ title: '', photos: [] }));
  assert.equal(blank.record.title, '新标题');
  assert.equal(blank.record.note, '新正文');
  assert.deepEqual(blank.record.photos.map((item) => item.id), ['photo-1', 'photo-2']);
});

test('explicit editing can clear all journal content and preserves nearby evidence', async () => {
  const h = harness();
  const saved = await h.journal.save(input({ title: '游记', note: '正文', photos: [photo()], verification: evidence }));
  const updated = await h.journal.update(saved.record.id, { title: '', note: '', photos: [] });
  assert.equal(updated.title, '');
  assert.equal(updated.note, '');
  assert.deepEqual(updated.photos, []);
  assert.equal(updated.kind, 'nearby');
  assert.deepEqual(updated.verification, evidence);
  assert.ok(await h.memory.get('photo-1'));
});

test('metadata failure leaves existing record and its images, cleans only newly inserted unreferenced photos', async () => {
  const h = harness();
  const old = photo('old');
  const saved = await h.journal.save(input({ photos: [old], note: '原记录' }));
  const snapshot = h.repository.getSnapshot();
  h.failMetadata();
  await assert.rejects(h.journal.update(saved.record.id, { title: '失败修改', note: '未保存', photos: [old, photo('new')] }), /保存失败/);
  assert.equal(h.repository.getSnapshot(), snapshot);
  assert.ok(await h.memory.get('old'));
  assert.equal(await h.memory.get('new'), undefined);
  assert.equal(h.repository.getError(), null);
  h.failMetadata(false);
  await h.journal.update(saved.record.id, { title: '重试成功', note: '成功', photos: [old] });
  assert.equal(h.repository.getSnapshot()[0].title, '重试成功');
});

test('image write failure never publishes a metadata-only journal', async () => {
  const h = harness();
  h.failImages();
  await assert.rejects(h.journal.save(input({ photos: [photo()] })), /照片空间不足/);
  assert.equal(h.writes(), 0);
  assert.equal(h.repository.getSnapshot().length, 0);
});

test('remove retains photos and legacy v1 metadata restores an undo', async () => {
  const h = harness();
  const saved = await h.journal.save(input({ title: '留影', photos: [photo()] }));
  await h.journal.remove(saved.record.id);
  assert.equal(h.repository.getSnapshot().length, 0);
  assert.ok(await h.memory.get('photo-1'));
  assert.equal(await h.journal.importJson(JSON.stringify({ v: 1, items: [saved.record] })), 1);
  assert.equal(h.repository.getSnapshot()[0].title, '留影');
  assert.equal(await h.journal.readPhoto('photo-1'), photo().dataUrl);
});

test('v2 is a self-contained round trip with all photos and no silent downgrade', async () => {
  const source = harness();
  await source.journal.save(input({ title: '一起旅行', note: '记录', photos: [photo('one'), photo('two', 40, 30)], verification: evidence }));
  const raw = await source.journal.exportJson();
  const parsed = JSON.parse(raw);
  assert.equal(parsed.v, 2);
  assert.equal(parsed.photos.length, 2);
  assert.equal(parsed.items[0].photos[0].dataUrl, undefined);
  const target = harness();
  assert.equal(await target.journal.importJson(raw), 1);
  assert.equal(await target.journal.importJson(raw), 0);
  assert.deepEqual(target.repository.getSnapshot(), source.repository.getSnapshot());
  assert.equal(await target.journal.readPhoto('two'), photo('two', 40, 30).dataUrl);
});

test('import duplicate preserves local journal and photos while upgrading nearby evidence', async () => {
  const source = harness();
  await source.journal.save(input({ title: '备份标题', note: '备份正文', photos: [photo('backup-image')], verification: evidence }));
  const target = harness();
  const local = await target.journal.save(input({ title: '本地标题', note: '本地正文', photos: [photo('local-image')] }));
  await target.journal.importJson(await source.journal.exportJson());
  const record = target.repository.getSnapshot()[0];
  assert.equal(record.id, local.record.id);
  assert.equal(record.title, '本地标题');
  assert.equal(record.note, '本地正文');
  assert.equal(record.photos[0].id, 'local-image');
  assert.equal(record.kind, 'nearby');
  assert.equal(await target.memory.get('backup-image'), undefined);
});

test('missing images cause explicit export and legacy restore errors', async () => {
  const source = harness();
  const saved = await source.journal.save(input({ photos: [photo()] }));
  const target = harness();
  await assert.rejects(target.journal.importJson(JSON.stringify({ v: 1, items: [saved.record] })), /缺失/);
  assert.equal(target.writes(), 0);
  await source.memory.delete(['photo-1']);
  await assert.rejects(source.journal.exportJson(), /缺失/);
  await assert.rejects(source.journal.readPhoto('photo-1'), /缺失/);
});

test('incomplete, invalid and extra-image v2 backup writes no metadata or images', async () => {
  const source = harness();
  await source.journal.save(input({ photos: [photo()] }));
  const valid = JSON.parse(await source.journal.exportJson());
  const cases = [
    { ...valid, photos: [] },
    { ...valid, photos: [...valid.photos, photo('extra')] },
    { ...valid, photos: [{ ...valid.photos[0], dataUrl: 'data:image/svg+xml;base64,AA==' }] },
    { ...valid, items: [{ ...valid.items[0], note: '字'.repeat(2001) }] },
    { ...valid, photos: [valid.photos[0], valid.photos[0]] },
  ];
  for (const data of cases) {
    const h = harness();
    await assert.rejects(h.journal.importJson(JSON.stringify(data)));
    assert.equal(h.writes(), 0);
    assert.equal(h.photoWrites(), 0);
  }
});

test('same image id with different payload rejects atomically and never overwrites the old picture', async () => {
  const source = harness();
  await source.journal.save(input({ photos: [photo('collision', 30, 20, 18), photo('innocent')] }));
  const target = harness([photo('collision')]);
  await assert.rejects(target.journal.importJson(await source.journal.exportJson()), /编号冲突/);
  assert.equal(target.writes(), 0);
  assert.equal(target.photoWrites(), 0);
  assert.equal((await target.memory.get('collision')).dataUrl, photo('collision').dataUrl);
  assert.equal(await target.memory.get('innocent'), undefined);
  await assert.rejects(target.journal.save(input({ photos: [photo('collision', 30, 20, 18)] })), /编号冲突/);
  assert.equal(target.writes(), 0);
});

test('validators check JPEG bytes, real dimensions, size, caption and photo count before any write', async () => {
  assert.throws(() => validateStoredCheckinPhoto({ ...photo(), dataUrl: 'data:image/jpeg;base64,SGVsbG8=' }), /JPEG/);
  assert.throws(() => validateStoredCheckinPhoto({ ...photo(), width: 99 }), /尺寸/);
  assert.throws(() => validateStoredCheckinPhoto(photo('wide', 1601, 30)), /1600/);
  assert.throws(() => validateStoredCheckinPhoto({ ...photo(), dataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(600004) }), /限制/);
  for (const extras of [
    { photos: Array.from({ length: 7 }, (_, index) => photo(`too-many-${index}`)) },
    { photos: [{ ...photo(), caption: '字'.repeat(121) }] },
    { title: '字'.repeat(81), photos: [photo()] },
  ]) {
    const h = harness();
    await assert.rejects(h.journal.save(input(extras)));
    assert.equal(h.writes(), 0);
    assert.equal(h.photoWrites(), 0);
  }
});

test('concurrent writes on this page serialize and a failed write does not poison the queue', async () => {
  const h = harness();
  const saved = await h.journal.save(input());
  const results = await Promise.allSettled([
    h.journal.update(saved.record.id, { title: '第一次', note: '一', photos: [photo('first')] }),
    h.journal.update(saved.record.id, { title: '字'.repeat(81), note: '无效', photos: [] }),
    h.journal.update(saved.record.id, { title: '最后一次', note: '三', photos: [photo('last')] }),
  ]);
  assert.deepEqual(results.map((result) => result.status), ['fulfilled', 'rejected', 'fulfilled']);
  assert.equal(h.repository.getSnapshot()[0].title, '最后一次');
  assert.equal(h.repository.getSnapshot()[0].photos[0].id, 'last');
});

test('failed import metadata cleanup never removes a pre-existing unreferenced photo', async () => {
  const source = harness();
  await source.journal.save(input({ photos: [photo('existing'), photo('new')] }));
  const target = harness([photo('existing')]);
  target.failMetadata();
  await assert.rejects(target.journal.importJson(await source.journal.exportJson()), /保存失败/);
  assert.ok(await target.memory.get('existing'));
  assert.equal(await target.memory.get('new'), undefined);
  assert.equal(target.repository.getSnapshot().length, 0);
});

test('same-day photo append deduplicates ids and rejects a seventh picture before any write', async () => {
  const h = harness();
  const originals = Array.from({ length: 6 }, (_, index) => photo(`original-${index}`));
  await h.journal.save(input({ photos: originals }));
  const duplicate = await h.journal.save(input({ photos: [originals[0]] }));
  assert.equal(duplicate.record.photos.length, 6);
  const writes = h.writes();
  const imageWrites = h.photoWrites();
  await assert.rejects(h.journal.save(input({ photos: [photo('seventh')] })), /最多 6/);
  assert.equal(h.repository.getSnapshot()[0].photos.length, 6);
  assert.equal(h.writes(), writes);
  assert.equal(h.photoWrites(), imageWrites);
  assert.equal(await h.memory.get('seventh'), undefined);
});
