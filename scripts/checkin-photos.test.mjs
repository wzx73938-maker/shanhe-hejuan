import test from 'node:test';
import assert from 'node:assert/strict';
import { fitPhotoSize, inspectPhotoHeader, photoDataUrlBytes, prepareCheckinPhotos } from '../web/src/checkin/photos.ts';

test('photo fit preserves proportions and never enlarges', () => {
  assert.deepEqual(fitPhotoSize(6000, 4000), { width: 1600, height: 1067 });
  assert.deepEqual(fitPhotoSize(100, 200), { width: 100, height: 200 });
  assert.deepEqual(fitPhotoSize(1, 18000), { width: 1, height: 1600 });
  for (const n of [0, -1, NaN, Infinity]) assert.throws(() => fitPhotoSize(n, 1));
});

test('base64 bytes account for padding', () => {
  assert.equal(photoDataUrlBytes('data:image/jpeg;base64,AA=='), 1);
  assert.equal(photoDataUrlBytes('data:image/jpeg;base64,AAA='), 2);
  assert.equal(photoDataUrlBytes('data:image/jpeg;base64,AAAA'), 3);
});

test('PNG headers reject huge pixels and format mismatches before decode', () => {
  const png = new Uint8Array(32);
  png.set([137, 80, 78, 71, 13, 10, 26, 10]); png.set([73, 72, 68, 82], 12);
  const view = new DataView(png.buffer);
  view.setUint32(16, 6000); view.setUint32(20, 4000);
  assert.deepEqual(inspectPhotoHeader(png, 'image/png'), { width: 6000, height: 4000 });
  assert.throws(() => inspectPhotoHeader(png, 'image/jpeg'));
  view.setUint32(16, 10000); view.setUint32(20, 10000);
  assert.throws(() => inspectPhotoHeader(png, 'image/png'), /像素过大/);
});

test('JPEG reads SOF after metadata, malformed segment lengths reject', () => {
  const jpeg = Uint8Array.from([255,216,255,225,0,4,1,2,255,192,0,8,8,15,160,23,112,1]);
  assert.deepEqual(inspectPhotoHeader(jpeg, 'image/jpeg'), { width: 6000, height: 4000 });
  jpeg[4] = 255; assert.throws(() => inspectPhotoHeader(jpeg, 'image/jpeg'));
});

test('WebP supports VP8X, VP8 and VP8L dimension headers', () => {
  const webp = new Uint8Array(32); const view = new DataView(webp.buffer);
  webp.set([82,73,70,70]); webp.set([87,69,66,80], 8); webp.set([86,80,56,88], 12);
  webp[24] = 99; webp[27] = 49;
  assert.deepEqual(inspectPhotoHeader(webp, 'image/webp'), { width: 100, height: 50 });
  webp[15] = 32; webp.set([157,1,42], 23); view.setUint16(26, 640, true); view.setUint16(28, 480, true);
  assert.deepEqual(inspectPhotoHeader(webp, 'image/webp'), { width: 640, height: 480 });
  webp[15] = 76; webp[20] = 47; view.setUint32(21, 639 | (479 << 14), true);
  assert.deepEqual(inspectPhotoHeader(webp, 'image/webp'), { width: 640, height: 480 });
});

test('input rejects unsupported, oversized, empty and too many files without browser decoding', async () => {
  await assert.rejects(prepareCheckinPhotos([{ type: 'image/heic', size: 30 }]), /请选择/);
  await assert.rejects(prepareCheckinPhotos([{ type: 'image/jpeg', size: 13 * 1024 * 1024 }]), /12 MB/);
  await assert.rejects(prepareCheckinPhotos([{ type: 'image/png', size: 0 }]), /不能为空/);
  await assert.rejects(prepareCheckinPhotos(Array(7).fill({ type: 'image/jpeg', size: 1 })), /最多选择/);
  assert.deepEqual(await prepareCheckinPhotos([]), []);
});
