import test from 'node:test';
import assert from 'node:assert/strict';
import { moveMapViewport } from '../web/src/map/viewportTransition.ts';

function fixture() {
  const calls = [];
  const map = {
    stop: () => calls.push(['stop']),
    getZoom: () => 7,
    getCenter: () => [30, 120],
    project: ([lat, lng]) => ({ distanceTo: () => Math.hypot(lat - 30, lng - 120) * 100 }),
    getSize: () => ({ x: 1000 }),
    panTo: (...args) => calls.push(['pan', ...args]),
    flyTo: (...args) => calls.push(['fly', ...args]),
    setView: (...args) => calls.push(['set', ...args]),
  };
  return { map, calls };
}

test('a region zoom stops the old flight and makes a single bounded transition', () => {
  const { map, calls } = fixture();
  moveMapViewport(map, [31, 121], 9, false);
  assert.deepEqual(calls.map(([type]) => type), ['stop', 'fly']);
  assert.equal(calls[1][2], 9);
  assert.ok(calls[1][3].duration >= 0.42 && calls[1][3].duration <= 0.7);
});

test('same-scale location changes pan without an unnecessary zoom excursion', () => {
  const { map, calls } = fixture();
  moveMapViewport(map, [31, 121], 7, false);
  assert.deepEqual(calls.map(([type]) => type), ['stop', 'pan']);
});

test('an already aligned view stops obsolete motion without starting another animation', () => {
  const { map, calls } = fixture();
  moveMapViewport(map, [30, 120], 7, false);
  assert.deepEqual(calls, [['stop']]);
});

test('reduced motion changes the view directly without a flight', () => {
  const { map, calls } = fixture();
  moveMapViewport(map, [31, 121], 11, true);
  assert.deepEqual(calls.map(([type]) => type), ['stop', 'set']);
  assert.deepEqual(calls[1].slice(1), [[31, 121], 11, { animate: false }]);
});

test('rapid destinations cancel and retarget instead of queuing animations', () => {
  const { map, calls } = fixture();
  moveMapViewport(map, [31, 121], 9, false);
  moveMapViewport(map, [32, 118], 12, false);
  assert.deepEqual(calls.map(([type]) => type), ['stop', 'fly', 'stop', 'fly']);
  assert.deepEqual(calls.at(-1)[1], [32, 118]);
});
