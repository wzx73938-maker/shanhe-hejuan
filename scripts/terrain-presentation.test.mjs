import test from 'node:test';
import assert from 'node:assert/strict';
import { recommendedRelief, fitPerspectiveDistance } from '../web/src/three/terrainPresentation.ts';

// Run: node --import tsx --test scripts/terrain-presentation.test.mjs
// Validate the production helpers with synthetic elevations and an independent
// camera-space projection; no WebGL, network, or real scenic-area claims needed.
function demGrid(valueAt, n = 12) {
  const height = Array.from({ length: n * n }, (_, index) => valueAt(index % n, Math.floor(index / n)));
  const finite = height.filter((value) => typeof value === 'number' && Number.isFinite(value));
  return { n, height, min: Math.min(...finite), max: Math.max(...finite), bbox: [100, 20, 112, 32] };
}

test('missing or unusable elevation coverage uses the restrained default relief', () => {
  assert.equal(recommendedRelief(undefined), 8);
  assert.equal(recommendedRelief(demGrid(() => null)), 8);
  const outside = [[[120, 40], [121, 40], [121, 41], [120, 41], [120, 40]]];
  assert.equal(recommendedRelief(demGrid((x) => x * 400), outside), 8);
});

test('fewer than six usable sampling positions do not establish a mountain relief range', () => {
  const dem = { ...demGrid((x) => x === 0 ? 0 : 5000, 2), bbox: [100, 20, 101, 21] };
  const mostlyUncovered = [[[99.5, 19.5], [124.5, 19.5], [124.5, 44.5], [99.5, 44.5], [99.5, 19.5]]];
  assert.equal(recommendedRelief(dem), 4);
  assert.equal(recommendedRelief(dem, mostlyUncovered), 8);
});

test('lowland, rolling terrain, and high mountains receive progressively lower amplification', () => {
  assert.equal(recommendedRelief(demGrid((x) => x < 6 ? 20 : 180)), 8);
  assert.equal(recommendedRelief(demGrid((x) => x < 6 ? 100 : 1300)), 6);
  assert.equal(recommendedRelief(demGrid((x) => x < 6 ? 200 : 4200)), 4);
});

test('zero elevations participate in relief selection instead of being treated as absent', () => {
  assert.equal(recommendedRelief(demGrid((x) => x < 6 ? 0 : 1200)), 6);
});

test('valid below-sea-level elevations participate in the sampled elevation range', () => {
  assert.equal(recommendedRelief(demGrid((x) => x < 6 ? -900 : -50)), 6);
});

test('relief uses sampled elevation variation rather than possibly stale min/max metadata', () => {
  const dem = { ...demGrid((x) => x < 6 ? 0 : 1200), min: 5000, max: 5001 };
  assert.equal(recommendedRelief(dem), 6);
});

test('an isolated elevation outlier does not exaggerate an otherwise flat region', () => {
  const dem = demGrid((x, y) => x === 0 && y === 0 ? 7000 : 80, 25);
  assert.equal(recommendedRelief(dem), 8);
});

test('a selected lowland county samples its own boundary instead of distant provincial mountains', () => {
  const dem = demGrid((x) => x < 6 ? 20 + x : 4200);
  const county = {
    type: 'Polygon',
    coordinates: [[[100.2, 20.2], [103.2, 20.2], [103.2, 31.8], [100.2, 31.8], [100.2, 20.2]]],
  };
  assert.equal(recommendedRelief(dem), 4);
  assert.equal(recommendedRelief(dem, county), 8);
});

const subtract = (a, b) => a.map((value, index) => value - b[index]);
const dot = (a, b) => a.reduce((sum, value, index) => sum + value * b[index], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (value) => {
  const length = Math.hypot(...value);
  return value.map((component) => component / length);
};

function boxPoints(center, width, length, height) {
  const points = [];
  for (const x of [-width / 2, width / 2]) {
    for (const y of [-length / 2, length / 2]) {
      for (const z of [-height / 2, height / 2]) points.push([center[0] + x, center[1] + y, center[2] + z]);
    }
  }
  return points;
}

function assertFramed(points, target, direction, aspect, fovDegrees = 42, padding) {
  const distance = fitPerspectiveDistance(points, target, direction, aspect, fovDegrees, padding);
  assert.ok(Number.isFinite(distance) && distance > 0, 'camera distance must be finite and positive');
  const backwards = unit(direction);
  const horizontalAxis = cross([0, 0, 1], backwards);
  const right = Math.hypot(...horizontalAxis) < 1e-10 ? [1, 0, 0] : unit(horizontalAxis);
  const up = cross(backwards, right);
  const tanVertical = Math.tan(fovDegrees * Math.PI / 360);
  for (const point of points) {
    const relative = subtract(point, target);
    const depth = distance - dot(relative, backwards);
    assert.ok(depth > 0, `point ${point} must remain in front of the camera`);
    const ndcX = dot(relative, right) / (depth * tanVertical * aspect);
    const ndcY = dot(relative, up) / (depth * tanVertical);
    assert.ok(Math.abs(ndcX) <= 1 + 1e-9, `point ${point} clips horizontally: ${ndcX}`);
    assert.ok(Math.abs(ndcY) <= 1 + 1e-9, `point ${point} clips vertically: ${ndcY}`);
  }
  return distance;
}

const target = [5, -3, 0.4];
const oblique = [0, -0.95, 1.12];

for (const { name, dimensions, aspect, direction } of [
  { name: 'a wide region on desktop', dimensions: [20, 2, 1], aspect: 16 / 9, direction: oblique },
  { name: 'a long north-south region', dimensions: [2, 40, 1], aspect: 16 / 9, direction: oblique },
  { name: 'high terrain in an oblique view', dimensions: [3, 3, 18], aspect: 16 / 9, direction: oblique },
  { name: 'a wide mountainous region on a portrait phone', dimensions: [18, 12, 6], aspect: 390 / 844, direction: oblique },
  { name: 'a near-vertical top view', dimensions: [18, 8, 4], aspect: 390 / 844, direction: [0, -0.0001, 1] },
  { name: 'an exactly overhead view', dimensions: [8, 8, 4], aspect: 1, direction: [0, 0, 1] },
]) {
  test(`perspective framing contains every bounding corner of ${name}`, () => {
    assertFramed(boxPoints(target, ...dimensions), target, direction, aspect);
  });
}

test('additional framing padding leaves at least as much room for labels', () => {
  const points = boxPoints(target, 18, 8, 4);
  const normal = assertFramed(points, target, oblique, 16 / 9, 42, 1.16);
  const padded = assertFramed(points, target, oblique, 16 / 9, 42, 1.4);
  assert.ok(padded > normal);
});

test('empty framing inputs and degenerate directions return a usable distance', () => {
  assert.equal(fitPerspectiveDistance([], target, oblique, 16 / 9, 42), 0.002);
  for (const direction of [[0, 0, 0], [0, 0, 1]]) {
    const distance = fitPerspectiveDistance(boxPoints(target, 2, 2, 1), target, direction, 1, 42);
    assert.ok(Number.isFinite(distance) && distance > 0);
  }
});
