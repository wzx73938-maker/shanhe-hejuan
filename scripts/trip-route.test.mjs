import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import {
  buildTripRoute,
  MAX_TRIP_ROUTE_STOPS,
  parseTripPolyline,
  tripRouteSignature,
} from '../web/src/map/tripRoute.ts';

// Run: node --import tsx --test scripts/trip-route.test.mjs
// Exercise the production route builder with controlled network responses.
const stop = (id, location = [120 + id / 100, 30 + id / 100]) => ({
  id: String(id), name: `景点${id}`, location, regionAdcode: '330100',
});
const routeResult = (origin, destination, overrides = {}) => ({
  mode: 'driving', origin, destination, distance: 1234, duration: 120,
  polyline: `${origin.join(',')};${destination.join(',')}`,
  isMock: false, ...overrides,
});
const immediateRoute = async (origin, destination) => routeResult(origin, destination);
const options = { delayMs: 0 };

function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

test('route signature preserves selected order and changes when a route stop changes', () => {
  const trip = [stop(1), stop(2), stop(3)];
  const signature = tripRouteSignature(trip);
  assert.notEqual(signature, tripRouteSignature([...trip].reverse()));
  assert.notEqual(signature, tripRouteSignature([trip[0], { ...trip[1], location: [121, 31] }, trip[2]]));
  assert.notEqual(signature, tripRouteSignature([trip[0], trip[2]]));
  assert.equal(signature, tripRouteSignature(trip.map(s => ({ ...s, visitMinutes: 300, note: '改备注' }))));
});

test('polyline parsing accepts valid coordinates, including range boundaries', () => {
  assert.deepEqual(parseTripPolyline('-180,-90;180,90'), [[-180, -90], [180, 90]]);
  assert.deepEqual(parseTripPolyline('120.1,30.2; 120.3, 30.4'), [[120.1, 30.2], [120.3, 30.4]]);
});

test('a broken point invalidates the whole path instead of bridging across it', () => {
  for (const line of [
    undefined, '', '120,30', '120,30;', ';120,30;121,31',
    '120,30;broken;121,31', '120,30;121,;122,32',
    '120,30;181,31', '120,30;121,91', '120,30;Infinity,31',
    '120,30;121,31,99', '120,30;;121,31',
  ]) assert.equal(parseTripPolyline(line), null, String(line));
});

test('requires between two and twenty stops and supported travel mode before requests', async () => {
  let calls = 0;
  const request = async (...args) => { calls++; return immediateRoute(...args); };
  for (const trip of [[], [stop(1)], Array.from({ length: MAX_TRIP_ROUTE_STOPS + 1 }, (_, i) => stop(i))]) {
    await assert.rejects(buildTripRoute(trip, 'driving', request, options), /至少 2|最多连接 20/);
  }
  await assert.rejects(buildTripRoute([stop(1), stop(2)], 'railway', request, options), /自驾或骑行/);
  assert.equal(calls, 0);
});

test('invalid stop coordinates are rejected before any segment is requested', async () => {
  let calls = 0;
  for (const bad of [[181, 30], [120, -91], [NaN, 30], [120, Infinity], ['120', 30], [120], null]) {
    await assert.rejects(buildTripRoute([stop(1), stop(2, bad)], 'driving', async (...args) => {
      calls++; return immediateRoute(...args);
    }, options), /第 2 站.*坐标无效/);
  }
  assert.equal(calls, 0);
});

test('three stops request only consecutive legs in user order and never close the route', async () => {
  const trip = [stop(1), stop(2), stop(3)];
  const before = structuredClone(trip);
  const calls = [], progress = [];
  const plan = await buildTripRoute(trip, 'bicycling', async (...args) => {
    calls.push(args);
    return routeResult(args[0], args[1], { mode: 'bicycling' });
  }, { ...options, onProgress: (...p) => progress.push(p) });
  assert.deepEqual(calls.map(c => c.slice(0, 3)), [
    [trip[0].location, trip[1].location, 'bicycling'],
    [trip[1].location, trip[2].location, 'bicycling'],
  ]);
  assert.deepEqual(calls.map(c => c.slice(3, 5)), [['3301', '3301'], ['3301', '3301']]);
  assert.deepEqual(plan.stops, before);
  assert.deepEqual(trip, before, 'the builder does not modify the saved trip');
  assert.deepEqual(plan.legs.map(l => [l.fromIndex, l.toIndex]), [[0, 1], [1, 2]]);
  assert.deepEqual(progress, [[0, 2], [1, 2], [2, 2]]);
  assert.equal(plan.distance, 2468);
  assert.equal(plan.duration, 240);
  assert.equal(plan.isMock, false);
  assert.equal(plan.approximate, false);
});

test('snapshot coordinates isolate in-flight requests from later item edits', async () => {
  const trip = [stop(1), stop(2), stop(3)];
  const pending = deferred();
  const seen = [];
  const result = buildTripRoute(trip, 'driving', async (origin, destination) => {
    seen.push([origin, destination]);
    if (seen.length === 1) await pending.promise;
    return routeResult(origin, destination);
  }, options);
  trip[0].location[0] = 99;
  trip[1].location[1] = 25;
  pending.resolve();
  const plan = await result;
  assert.deepEqual(plan.stops.map(s => s.location), [[120.01, 30.01], [120.02, 30.02], [120.03, 30.03]]);
  assert.deepEqual(seen[1], [[120.02, 30.02], [120.03, 30.03]]);
});

test('mock routes are explicit endpoint sketches even when a mock supplies a road-shaped polyline', async () => {
  const trip = [stop(1), stop(2)];
  const plan = await buildTripRoute(trip, 'driving', async (origin, destination) => routeResult(origin, destination, {
    isMock: true, polyline: '110,20;111,21;112,22',
  }), options);
  assert.equal(plan.isMock, true);
  assert.equal(plan.approximate, true);
  assert.equal(plan.legs[0].isMock, true);
  assert.equal(plan.legs[0].approximate, true);
  assert.deepEqual(plan.legs[0].coordinates, trip.map(s => s.location));
});

test('missing or corrupt real geometry is explicitly approximate, never silently joined across bad points', async () => {
  const trip = [stop(1), stop(2)];
  for (const polyline of [undefined, '120.01,30.01;bad;120.02,30.02']) {
    const plan = await buildTripRoute(trip, 'driving', async (origin, destination) => routeResult(origin, destination, { polyline }), options);
    assert.equal(plan.isMock, false);
    assert.equal(plan.approximate, true);
    assert.equal(plan.legs[0].approximate, true);
    assert.deepEqual(plan.legs[0].coordinates, trip.map(s => s.location));
  }
});

test('mixed real and approximate legs remain separate with individual source flags', async () => {
  const trip = [stop(1), stop(2), stop(3)];
  let n = 0;
  const plan = await buildTripRoute(trip, 'driving', async (origin, destination) => routeResult(origin, destination, { isMock: ++n === 2 }), options);
  assert.deepEqual(plan.legs.map(l => [l.isMock, l.approximate]), [[false, false], [true, true]]);
  assert.deepEqual(plan.legs.map(l => l.coordinates), [
    [[120.01, 30.01], [120.02, 30.02]],
    [[120.02, 30.02], [120.03, 30.03]],
  ]);
  assert.equal(plan.isMock, true);
  assert.equal(plan.approximate, true);
});

test('viewport bounds cover the complete road path, not only selected stop centers', async () => {
  const plan = await buildTripRoute([stop(1), stop(2)], 'driving', async (origin, destination) => routeResult(origin, destination, {
    polyline: `${origin.join(',')};119,29;123,33;${destination.join(',')}`,
  }), options);
  assert.deepEqual(plan.bounds, [[119, 29], [123, 33]]);
});

test('bad distance or duration values fail instead of producing NaN or misleading totals', async () => {
  for (const overrides of [
    { distance: NaN }, { distance: -1 }, { distance: null }, { distance: Infinity },
    { duration: NaN }, { duration: -1 }, { duration: null }, { duration: Infinity },
    { isMock: undefined },
  ]) await assert.rejects(buildTripRoute([stop(1), stop(2)], 'driving', async (origin, destination) => routeResult(origin, destination, overrides), options), /距离或耗时无效/);
});

test('one failed segment rejects the full build, identifies the segment, and does not request later ones', async () => {
  const trip = [stop(1), stop(2), stop(3), stop(4)];
  const calls = [];
  await assert.rejects(buildTripRoute(trip, 'driving', async (origin, destination) => {
    calls.push([origin, destination]);
    if (calls.length === 2) throw new Error('请求失败: 429');
    return routeResult(origin, destination);
  }, options), /第 2 段「景点2 → 景点3」生成失败.*429/);
  assert.equal(calls.length, 2);
});

test('an already cancelled request performs no API calls', async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  await assert.rejects(buildTripRoute([stop(1), stop(2)], 'driving', async (...args) => {
    calls++; return immediateRoute(...args);
  }, { ...options, signal: controller.signal }), { name: 'AbortError' });
  assert.equal(calls, 0);
});

test('a cancelled in-flight request cannot finish or begin the next leg, even if the response resolves', async () => {
  const controller = new AbortController(), pending = deferred();
  const trip = [stop(1), stop(2), stop(3)];
  let calls = 0;
  const promise = buildTripRoute(trip, 'driving', async (origin, destination, _mode, _city1, _city2, signal) => {
    assert.equal(signal, controller.signal);
    calls++;
    await pending.promise;
    return routeResult(origin, destination);
  }, { ...options, signal: controller.signal });
  controller.abort();
  pending.resolve();
  await assert.rejects(promise, { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('cancellation during rate-limit spacing immediately prevents the next request', async () => {
  const controller = new AbortController();
  let calls = 0;
  const promise = buildTripRoute([stop(1), stop(2), stop(3)], 'driving', async (...args) => {
    calls++;
    return immediateRoute(...args);
  }, {
    signal: controller.signal, delayMs: 10_000,
    onProgress(completed) { if (completed === 1) queueMicrotask(() => controller.abort()); },
  });
  await assert.rejects(promise, { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('twenty selected stops remain complete without silently truncating the saved itinerary', async () => {
  const trip = Array.from({ length: MAX_TRIP_ROUTE_STOPS }, (_, i) => stop(i));
  const plan = await buildTripRoute(trip, 'driving', immediateRoute, options);
  assert.equal(plan.stops.length, 20);
  assert.equal(plan.legs.length, 19);
  assert.equal(trip.length, 20);
});

test('coincident consecutive stops are retained and may legitimately take zero distance and time', async () => {
  const trip = [stop(1, [120, 30]), stop(2, [120, 30])];
  const plan = await buildTripRoute(trip, 'driving', async (origin, destination) => routeResult(origin, destination, { distance: 0, duration: 0 }), options);
  assert.equal(plan.stops.length, 2);
  assert.equal(plan.legs.length, 1);
  assert.equal(plan.distance, 0);
  assert.equal(plan.duration, 0);
});

// Keep the production coordinator and route builder; replace only the host stores
// and network so delayed/stale responses are deterministic and do not use sockets.
const coordinatorBridges = {
  '../api/client': 'export const api = { route: (...args) => __fixture.requestRoute(...args) };',
  './persist': `export const getPersisted = () => __fixture.persisted;
    export const subscribePersisted = listener => {
      __fixture.persistListeners.add(listener);
      return () => __fixture.persistListeners.delete(listener);
    };`,
  './useStore': `export const getState = () => __fixture.state;
    export const dispatch = action => __fixture.dispatch(action);`,
};
const coordinatorBundle = await build({
  entryPoints: [fileURLToPath(new URL('../web/src/store/tripRouteActions.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs',
  define: { 'import.meta.hot': 'undefined' },
  plugins: [{
    name: 'trip-route-host-fixtures',
    setup(plugin) {
      plugin.onResolve({ filter: /.*/ }, args => coordinatorBridges[args.path] === undefined
        ? undefined : { path: args.path, namespace: 'trip-route-fixture' });
      plugin.onLoad({ filter: /.*/, namespace: 'trip-route-fixture' }, args => ({ contents: coordinatorBridges[args.path] }));
    },
  }],
});
const coordinatorCode = coordinatorBundle.outputFiles[0].text;

function coordinatorFixture(trip = [stop(1), stop(2)]) {
  const h = {
    persisted: { trip, favorites: [] }, persistListeners: new Set(), calls: [], actions: [],
    state: {
      tripRoute: { status: 'idle', plan: null, error: null, progress: { completed: 0, total: 0 }, signature: null, focusSeq: 0 },
      show3D: true, measureMode: true, routeResult: { old: true },
    },
    requestRoute(...args) {
      const pending = deferred();
      h.calls.push({ args, ...pending });
      return pending.promise;
    },
    dispatch(action) {
      h.actions.push(action);
      if (action.type === 'SET_TRIP_ROUTE') h.state.tripRoute = action.state;
      else if (action.type === 'SET_SHOW_3D') h.state.show3D = action.on;
      else if (action.type === 'SET_MEASURE_MODE') h.state.measureMode = action.on;
      else if (action.type === 'SET_ROUTE_RESULT') h.state.routeResult = action.result;
    },
    mutateTrip(next) {
      h.persisted = { ...h.persisted, trip: next };
      for (const listener of h.persistListeners) listener();
    },
    resolve(index, overrides = {}) {
      const call = h.calls[index];
      call.resolve(routeResult(call.args[0], call.args[1], { mode: call.args[2], ...overrides }));
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(coordinatorCode, {
    __fixture: h, module, exports: module.exports,
    AbortController, DOMException, Error, setTimeout, clearTimeout,
  });
  h.api = module.exports;
  return h;
}

test('coordinator commits only a full route, exits measurement/3D, fits once, and leaves the saved trip intact', async () => {
  const h = coordinatorFixture();
  const before = JSON.stringify(h.persisted);
  const pending = h.api.generateTripRoute(h.persisted.trip, 'driving');
  assert.equal(h.state.tripRoute.status, 'loading');
  assert.equal(h.state.tripRoute.plan, null);
  assert.equal(h.state.show3D, false);
  assert.equal(h.state.measureMode, false);
  assert.equal(h.state.routeResult, null);
  assert.equal(h.actions.filter(a => a.type === 'MAP_FIT_BOUNDS').length, 0);
  h.resolve(0);
  await pending;
  assert.equal(h.state.tripRoute.status, 'ready');
  assert.equal(h.state.tripRoute.plan.stops.length, 2);
  assert.equal(h.actions.filter(a => a.type === 'MAP_FIT_BOUNDS').length, 1);
  assert.equal(JSON.stringify(h.persisted), before);
});

test('a newer generation wins even when an older API response resolves last', async () => {
  const h = coordinatorFixture();
  const first = h.api.generateTripRoute(h.persisted.trip, 'driving');
  const firstSignal = h.calls[0].args[5];
  const second = h.api.generateTripRoute(h.persisted.trip, 'bicycling');
  assert.equal(firstSignal.aborted, true);
  h.resolve(1, { distance: 900 });
  await second;
  const readyPlan = h.state.tripRoute.plan;
  h.resolve(0, { distance: 99999 });
  await first;
  assert.equal(h.state.tripRoute.plan, readyPlan);
  assert.equal(h.state.tripRoute.plan.mode, 'bicycling');
  assert.equal(h.state.tripRoute.plan.distance, 900);
  assert.equal(h.actions.filter(a => a.type === 'MAP_FIT_BOUNDS').length, 1);
  assert.equal(h.actions.filter(a => a.type === 'SET_TRIP_ROUTE' && a.state.status === 'ready').length, 1);
});

test('stale trip parameters are ignored before loading or requests and preserve an already valid route', async () => {
  const h = coordinatorFixture();
  const staleTrip = [stop(8), stop(9)];
  const idle = h.state.tripRoute;
  const staleIdleAttempt = h.api.generateTripRoute(staleTrip, 'driving');
  assert.equal(h.calls.length, 0);
  assert.equal(h.actions.length, 0);
  assert.equal(h.state.tripRoute, idle);
  await staleIdleAttempt;

  const pending = h.api.generateTripRoute(h.persisted.trip, 'driving');
  h.resolve(0);
  await pending;
  const ready = h.state.tripRoute;
  const actionCount = h.actions.length;
  const staleReadyAttempt = h.api.generateTripRoute(staleTrip, 'bicycling');
  assert.equal(h.calls.length, 1, 'the stale event creates no new network request');
  assert.equal(h.actions.length, actionCount, 'the stale event cannot clear or refocus a current route');
  assert.equal(h.state.tripRoute, ready);
  await staleReadyAttempt;
});

test('clearing or cancelling prevents an in-flight response from restoring map layers', async () => {
  for (const method of ['clearTripRoute', 'cancelTripRoute']) {
    const h = coordinatorFixture();
    const pending = h.api.generateTripRoute(h.persisted.trip, 'driving');
    h.api[method]();
    const afterClear = h.state.tripRoute;
    assert.equal(h.calls[0].args[5].aborted, true);
    assert.equal(afterClear.status, 'idle');
    assert.equal(afterClear.plan, null);
    h.resolve(0);
    await pending;
    assert.equal(h.state.tripRoute, afterClear);
    assert.equal(h.actions.filter(a => a.type === 'MAP_FIT_BOUNDS').length, 0);
  }
});

test('reordering or removing saved stops cancels work and invalidates geometry even without an open trip panel', async () => {
  for (const mutate of [trip => [...trip].reverse(), trip => trip.slice(0, 1)]) {
    const h = coordinatorFixture();
    const pending = h.api.generateTripRoute(h.persisted.trip, 'driving');
    h.mutateTrip(mutate(h.persisted.trip));
    assert.equal(h.state.tripRoute.status, 'error');
    assert.match(h.state.tripRoute.error, /地点或顺序已变更/);
    assert.equal(h.state.tripRoute.plan, null);
    assert.equal(h.calls[0].args[5].aborted, true);
    const invalidated = h.state.tripRoute;
    h.resolve(0);
    await pending;
    assert.equal(h.state.tripRoute, invalidated);
  }
});

test('editing a note or visit duration keeps valid route geometry', async () => {
  const h = coordinatorFixture();
  const pending = h.api.generateTripRoute(h.persisted.trip, 'driving');
  h.resolve(0);
  await pending;
  const readyPlan = h.state.tripRoute.plan;
  h.mutateTrip(h.persisted.trip.map(s => ({ ...s, note: '需预约', visitMinutes: 180 })));
  assert.equal(h.state.tripRoute.status, 'ready');
  assert.equal(h.state.tripRoute.plan, readyPlan);
});

test('a ready route is invalidated after coordinates change and does not silently continue showing the old path', async () => {
  const h = coordinatorFixture();
  const pending = h.api.generateTripRoute(h.persisted.trip, 'driving');
  h.resolve(0);
  await pending;
  h.mutateTrip([h.persisted.trip[0], { ...h.persisted.trip[1], location: [121, 31] }]);
  assert.equal(h.state.tripRoute.status, 'error');
  assert.equal(h.state.tripRoute.plan, null);
});

test('a failed generation exposes a useful error and never fits a partial route', async () => {
  const h = coordinatorFixture();
  const pending = h.api.generateTripRoute(h.persisted.trip, 'driving');
  h.calls[0].reject(new Error('服务暂不可用'));
  await pending;
  assert.equal(h.state.tripRoute.status, 'error');
  assert.match(h.state.tripRoute.error, /景点1 → 景点2.*服务暂不可用/);
  assert.equal(h.state.tripRoute.plan, null);
  assert.equal(h.actions.filter(a => a.type === 'MAP_FIT_BOUNDS').length, 0);
});

test('explicit full-route focus is repeatable and does not regenerate or alter the trip', async () => {
  const h = coordinatorFixture();
  h.api.focusTripRoute();
  assert.equal(h.actions.length, 0, 'idle focus is harmless');
  const pending = h.api.generateTripRoute(h.persisted.trip, 'driving');
  h.resolve(0);
  await pending;
  h.state.show3D = true;
  h.api.focusTripRoute();
  h.api.focusTripRoute();
  assert.equal(h.state.show3D, false);
  assert.equal(h.calls.length, 1);
  assert.equal(h.actions.filter(a => a.type === 'MAP_FIT_BOUNDS').length, 3);
  assert.equal(h.state.tripRoute.status, 'ready');
});
