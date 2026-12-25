import test from 'node:test';
import assert from 'node:assert/strict';
import { checkinShareFileName, formatCheckinShareText, splitShareGraphemes, wrapShareText } from '../web/src/checkin/share.ts';

// Pure text checks only; no DOM, photo access, clipboard, native sharing or uploads.
const record = {
  id: 'visit-1', landmark: { id: 'spot-1', name: '西湖风景区', type: '5A', location: [120.14, 30.24], regionAdcode: '330100' },
  visitedOn: '2026-11-15', createdAt: 1, kind: 'nearby', title: '雨后的湖边', note: '第一段感想。\n第二段慢慢走。',
  photos: [{ id: 'photo-1', width: 1200, height: 800, caption: '湖光' }],
  verification: { distanceMeters: 12, accuracyMeters: 5, radiusMeters: 1000, verifiedAt: 1, coordinateMethod: 'wgs84-to-gcj02-approx' },
};
const width = (text) => splitShareGraphemes(text).length;

test('share text includes the journal while excluding raw GPS, evidence and pseudo-public URLs', () => {
  const value = formatCheckinShareText(record);
  assert.match(value, /雨后的湖边/);
  assert.match(value, /西湖风景区｜2026-11-15/);
  assert.match(value, /第一段感想。\n第二段慢慢走。/);
  assert.match(value, /附近核验/);
  assert.match(value, /照片：1 张/);
  assert.match(value, /尚未公开发布/);
  for (const privateValue of ['120.14', '30.24', 'radiusMeters', 'accuracyMeters', 'distanceMeters', 'localhost', 'http://']) assert.ok(!value.includes(privateValue));
});

test('no-photo manual records have a useful plain-text fallback', () => {
  const value = formatCheckinShareText({ ...record, title: undefined, note: '', kind: 'manual', photos: [] });
  assert.match(value, /^西湖风景区 · 到访记录/);
  assert.match(value, /手动记录/);
  assert.match(value, /照片：0 张/);
  assert.doesNotMatch(value, /undefined|null/);
});

test('Chinese wrapping preserves paragraphs and bounds line widths', () => {
  const result = wrapShareText('春风又绿江南岸\n\n一路慢慢走', 4, width);
  assert.deepEqual(result, { lines: ['春风又绿', '江南岸', '', '一路慢慢', '走'], truncated: false });
  assert.ok(result.lines.every((line) => width(line) <= 4));
});

test('long text is honestly truncated with an ellipsis inside the width', () => {
  const result = wrapShareText('这是一篇很长的旅行游记需要节选展示', 5, width, 2);
  assert.equal(result.truncated, true);
  assert.equal(result.lines.length, 2);
  assert.ok(result.lines[1].endsWith('…'));
  assert.ok(result.lines.every((line) => width(line) <= 5));
});

test('emoji clusters, flags and combining characters are never split apart', () => {
  const emoji = ['👨‍👩‍👧‍👦', '🏞️', '👍🏽', '🇨🇳', 'e\u0301'];
  assert.deepEqual(splitShareGraphemes(emoji.join('')), emoji);
  assert.deepEqual(wrapShareText(emoji.join(''), 1, width).lines, emoji);
  assert.deepEqual(wrapShareText('👨‍👩‍👧‍👦🏞️👍🏽', 2, width, 1).lines, ['👨‍👩‍👧‍👦…']);
});

test('layout parameters reject invalid values and empty content stays empty', () => {
  assert.deepEqual(wrapShareText(' \r\n ', 10, width), { lines: [], truncated: false });
  for (const bad of [0, -1, NaN, Infinity]) assert.throws(() => wrapShareText('文字', bad, width), RangeError);
  for (const bad of [0, -1, 1.2, NaN]) assert.throws(() => wrapShareText('文字', 5, width, bad), RangeError);
});

test('export names are PNG files with filesystem separators removed', () => {
  const name = checkinShareFileName({ ...record, landmark: { ...record.landmark, name: '西湖/杭州:*?<>|\\风景"区' } });
  assert.match(name, /^2026-11-15-/);
  assert.match(name, /\.png$/);
  assert.doesNotMatch(name, /[<>:"/\\|?*]/);
});
