import test from 'node:test';
import assert from 'node:assert/strict';
import { CHECKIN_RADIUS_METERS, distanceMeters, evaluateProximity, wgs84ToGcj02 } from '../web/src/checkin/geo.ts';

// Run: node --import tsx --test scripts/checkin-geo.test.mjs
// Synthetic fixes only: no test requests or reads the user's location.
const NOW = Date.UTC(2026, 10, 15, 4);
const HANGZHOU_WGS84 = [120.1551, 30.2741];
// Computed independently from scripts/build-towns-osm.mjs's existing wgs2gcj.
const HANGZHOU_GCJ02 = [120.15979447929637, 30.271771223200254];
const fix = (overrides = {}) => ({
  longitude: HANGZHOU_WGS84[0], latitude: HANGZHOU_WGS84[1], accuracy: 20, timestamp: NOW, ...overrides,
});
const EARTH_RADIUS = 6_371_008.8;
// A foreign point isolates distance thresholds from coordinate conversion.
const LONDON = [-0.1276, 51.5072];
const northOfLondon = metres => [LONDON[0], LONDON[1] + metres / EARTH_RADIUS / (Math.PI / 180)];
const londonFix = (overrides = {}) => ({
  longitude: LONDON[0], latitude: LONDON[1], accuracy: 20, timestamp: NOW, ...overrides,
});

test('Hangzhou WGS-84 vector matches the existing project conversion', () => {
  const before = [...HANGZHOU_WGS84];
  const converted = wgs84ToGcj02(HANGZHOU_WGS84);
  assert.ok(Math.abs(converted[0] - HANGZHOU_GCJ02[0]) < 1e-10);
  assert.ok(Math.abs(converted[1] - HANGZHOU_GCJ02[1]) < 1e-10);
  assert.deepEqual(HANGZHOU_WGS84, before);
  assert.ok(distanceMeters(HANGZHOU_WGS84, converted) > 400);
});

test('foreign coordinates remain unchanged and return a fresh pair', () => {
  assert.deepEqual(wgs84ToGcj02(LONDON), LONDON);
  assert.notEqual(wgs84ToGcj02(LONDON), LONDON);
  assert.deepEqual(wgs84ToGcj02([-74.006, 40.7128]), [-74.006, 40.7128]);
});

test('distance handles zero, antipodes and date-line crossings', () => {
  assert.equal(distanceMeters([0, 0], [0, 0]), 0);
  assert.ok(Math.abs(distanceMeters([0, 0], [180, 0]) - Math.PI * EARTH_RADIUS) < 1e-6);
  assert.ok(Math.abs(distanceMeters([179.9, 0], [-179.9, 0]) - 22_239.0160467) < 0.001);
  assert.ok(Number.isFinite(distanceMeters([180, 90], [-180, -90])));
});

test('converts browser fixes before comparing with GCJ-02 landmarks', () => {
  const result = evaluateProximity(HANGZHOU_GCJ02, fix(), NOW);
  assert.equal(result.status, 'nearby');
  assert.equal(result.radiusMeters, CHECKIN_RADIUS_METERS);
  assert.equal(result.accuracyMeters, 20);
  assert.ok(result.distanceMeters < 0.001);
});

test('requires the whole uncertainty interval inside the radius', () => {
  assert.equal(CHECKIN_RADIUS_METERS, 1_000);
  assert.equal(evaluateProximity(northOfLondon(949.9), londonFix(), NOW).status, 'nearby');
  assert.equal(evaluateProximity(northOfLondon(950.1), londonFix(), NOW).status, 'uncertain');
  assert.equal(evaluateProximity(northOfLondon(1_000), londonFix(), NOW).status, 'uncertain');
  assert.equal(evaluateProximity(northOfLondon(1_049.9), londonFix(), NOW).status, 'uncertain');
  assert.equal(evaluateProximity(northOfLondon(1_050.1), londonFix(), NOW).status, 'far');
  assert.equal(evaluateProximity(northOfLondon(970.1), londonFix({ accuracy: 0 }), NOW).status, 'uncertain');
});

test('accepts 150 m accuracy but rejects larger uncertainty', () => {
  assert.equal(evaluateProximity(HANGZHOU_GCJ02, fix({ accuracy: 150 }), NOW).status, 'nearby');
  const poor = evaluateProximity(HANGZHOU_GCJ02, fix({ accuracy: 150.01 }), NOW);
  assert.equal(poor.status, 'poor-accuracy');
  assert.equal(poor.accuracyMeters, 150.01);
  assert.equal(poor.distanceMeters, undefined);
});

test('limits fix age to sixty seconds and future clock skew to five seconds', () => {
  for (const timestamp of [NOW, NOW - 60_000, NOW + 5_000]) {
    assert.equal(evaluateProximity(HANGZHOU_GCJ02, fix({ timestamp }), NOW).status, 'nearby');
  }
  for (const timestamp of [NOW - 60_001, NOW + 5_001]) {
    assert.equal(evaluateProximity(HANGZHOU_GCJ02, fix({ timestamp }), NOW).status, 'stale');
  }
});

test('rejects malformed coordinates and data without numeric coercion', () => {
  for (const bad of [null, undefined, [], [120], [120, 30, 0], ['120', 30], [NaN, 30], [120, Infinity], [181, 30], [120, -91]]) {
    assert.equal(evaluateProximity(bad, fix(), NOW).status, 'invalid', String(bad));
    assert.throws(() => wgs84ToGcj02(bad), RangeError);
    assert.throws(() => distanceMeters([0, 0], bad), RangeError);
  }
  for (const overrides of [
    { longitude: '120' }, { longitude: NaN }, { longitude: 181 }, { latitude: Infinity }, { latitude: -91 },
    { accuracy: '20' }, { accuracy: NaN }, { accuracy: Infinity }, { accuracy: -1 },
    { timestamp: '123' }, { timestamp: NaN }, { timestamp: Infinity }, { timestamp: 0 }, { timestamp: -1 },
    { timestamp: 8.64e15 + 1 },
  ]) assert.equal(evaluateProximity(HANGZHOU_GCJ02, fix(overrides), NOW).status, 'invalid');
  for (const badFix of [null, undefined, 42, 'location']) {
    assert.equal(evaluateProximity(HANGZHOU_GCJ02, badFix, NOW).status, 'invalid');
  }
  for (const badNow of [NaN, Infinity, 0, -1, '123', 8.64e15 + 1]) {
    assert.equal(evaluateProximity(HANGZHOU_GCJ02, fix(), badNow).status, 'invalid');
  }
});

test('evaluation is deterministic without mutating or retaining location data', () => {
  const input = Object.freeze(fix());
  const point = Object.freeze([...HANGZHOU_GCJ02]);
  const first = evaluateProximity(point, input, NOW);
  assert.deepEqual(first, evaluateProximity(point, input, NOW));
  assert.deepEqual(Object.keys(first).sort(), ['accuracyMeters', 'distanceMeters', 'message', 'radiusMeters', 'status']);
  assert.deepEqual(input, fix());
});
