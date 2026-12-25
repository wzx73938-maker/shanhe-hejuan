import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Run: node --test scripts/map-region-render.test.mjs
// Bundle the production component and render guard. Only host dependencies are
// virtualized, so these tests exercise real effect dependencies and async work.
const bridges = {
  react: `export const useRef = (...a) => __fixture.hooks.useRef(...a);
    export const useState = (...a) => __fixture.hooks.useState(...a);
    export const useEffect = (...a) => __fixture.hooks.useEffect(...a);`,
  'react/jsx-runtime': `export const jsx = (type, props) => {
      if (props?.ref) props.ref.current = __fixture.element;
      return { type, props };
    }; export const jsxs = jsx; export const Fragment = 'fragment';`,
  '../api/client': 'export const api = __fixture.api;',
  '../store/tripRouteActions': 'export const clearTripRoute = () => {}; export const focusTripRoute = () => {};',
  '../store/useStore': `export const useStore = selector => selector(__fixture.state);
    export const getState = () => __fixture.state;
    export const getCurrentRegion = () => __fixture.state.regionChain.at(-1) ?? null;
    export const currentLevel = () => __fixture.state.regionChain.at(-1)?.level ?? 'country';
    export const dispatch = action => __fixture.dispatch(action);`,
  '../map/amapEngine': 'export const createAmapEngine = options => __fixture.createEngine(options);',
  '../map/leafletEngine': 'export const createLeafletEngine = options => __fixture.createEngine(options);',
  '../store/regionNavigation': `export const enterChildRegion = r => __fixture.enter(r);
    export const goToParentRegion = () => __fixture.parent();
    export const goToNational = () => __fixture.national();
    export const replaceRegionChain = chain => __fixture.replace(chain);
    export const recenterCurrentRegion = () => __fixture.recenter();
    export const captureRegionNavigation = () => {
      const chain = __fixture.state.regionChain;
      return () => __fixture.state.regionChain === chain;
    };`,
  '../store/toast': 'export const toast = { err: message => __fixture.errors.push(message) };',
};
const bundle = await build({
  stdin: {
    contents: `export { MapView } from './web/src/components/MapView';
      export { Breadcrumb } from './web/src/components/Breadcrumb';`,
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    sourcefile: 'map-fixture-entry.ts', loader: 'ts',
  },
  bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic',
  plugins: [{
    name: 'map-host-fixtures',
    setup(plugin) {
      plugin.onResolve({ filter: /.*/ }, args => bridges[args.path] === undefined
        ? undefined : { path: args.path, namespace: 'map-fixture' });
      plugin.onLoad({ filter: /.*/, namespace: 'map-fixture' }, args => ({ contents: bridges[args.path] }));
    },
  }],
});
const componentCode = bundle.outputFiles[0].text;

const country = { adcode: '100000', name: '全国', level: 'country', parentAdcode: '', center: [104.2, 35.9] };
const zhejiang = region('330000', '浙江', 'province', country, [120, 30]);
const jiangsu = region('320000', '江苏', 'province', country, [118, 32]);
const hangzhou = region('330100', '杭州', 'city', zhejiang, [120.1, 30.2]);
const ningbo = region('330200', '宁波', 'city', zhejiang, [121, 29.9]);
const yuhang = region('330110', '余杭', 'district', hangzhou, [119.9, 30.3]);
const town = region('33011001', '街道', 'town', yuhang, [119.95, 30.31]);
const village = region('3301100101', '村', 'village', town, [119.96, 30.32]);
const regions = new Map([country, zhejiang, jiangsu, hangzhou, ningbo, yuhang, town, village].map(r => [r.adcode, r]));
const childCodes = new Map([
  [country.adcode, [zhejiang.adcode, jiangsu.adcode]],
  [zhejiang.adcode, [hangzhou.adcode, ningbo.adcode]],
  [hangzhou.adcode, [yuhang.adcode]],
  [yuhang.adcode, [town.adcode]],
]);

function region(adcode, name, level, parent, center) {
  return { adcode, name, level, parentAdcode: parent.adcode, center };
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}
function boundaryFor(code) {
  const [x, y] = regions.get(code)?.center ?? [118, 32];
  return { boundary: { type: 'Polygon', coordinates: [[[x - 1, y - 1], [x + 1, y - 1], [x + 1, y + 1], [x - 1, y + 1], [x - 1, y - 1]]] } };
}
function attraction(id) {
  return { id, name: id, type: '4A', location: [120, 30], tags: [] };
}

function fixture(initialChain = [country, zhejiang]) {
  const hooks = [];
  const effects = [];
  const listeners = new Map();
  let cursor = 0, pendingEffects = [], dirty = false, MapView, Breadcrumb;
  const h = {
    state: { regionChain: initialChain, selectedTags: [], selectedTypes: [],
      measureMode: false, measurePoints: [null, null], routeResult: null, mapFocus: null },
    events: [], requests: [], actions: [], navigation: [], errors: [], now: 5000,
    listeners, listenerRegistrations: [],
    layout: { mobile: false, panelRect: null,
      mapRect: { top: 48, right: 1280, bottom: 720, left: 0, width: 1280, height: 672 } },
    element: {
      getBoundingClientRect() { return h.layout.mapRect; },
      addEventListener(name, fn) { h.listenerRegistrations.push(name); listeners.set(name, fn); },
      removeEventListener(name, fn) { if (listeners.get(name) === fn) listeners.delete(name); },
    },
    hooks: {
      useRef(initial) {
        const index = cursor++;
        return hooks[index] ??= { current: initial };
      },
      useState(initial) {
        const index = cursor++;
        const slot = hooks[index] ??= { value: initial };
        return [slot.value, value => {
          const next = typeof value === 'function' ? value(slot.value) : value;
          if (!Object.is(next, slot.value)) { slot.value = next; dirty = true; }
        }];
      },
      useEffect(callback, deps) {
        const index = cursor++;
        const previous = effects[index];
        if (!previous || deps.length !== previous.deps.length || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
          pendingEffects.push({ index, callback, deps });
        }
      },
    },
    patch(next) { h.state = { ...h.state, ...next }; dirty = true; },
    navigate(chain) { h.patch({ regionChain: chain, mapFocus: null }); },
    dispatch(action) {
      h.actions.push(action);
      if (action.type === 'MAP_FOCUS') h.patch({ mapFocus: { center: action.center, zoom: action.zoom, seq: h.actions.length } });
      if (action.type === 'MAP_FIT_BOUNDS') h.patch({ mapFocus: { bounds: action.bounds, seq: h.actions.length } });
      if (action.type === 'SET_REGION_CHAIN') h.navigate(action.chain);
    },
    parent() { h.navigation.push('parent'); h.navigate(h.state.regionChain.slice(0, -1)); },
    national() { h.navigation.push('national'); h.navigate([country]); },
    replace(chain) { h.navigation.push('replace'); h.navigate(chain); },
    recenter() {
      const current = h.state.regionChain.at(-1) ?? country;
      h.dispatch({ type: 'MAP_FOCUS', center: current.center, zoom: { country: 4, province: 7, city: 9, district: 11, town: 12.5, village: 14 }[current.level] });
    },
    enter(r) { h.navigation.push(r.adcode); h.navigate([...h.state.regionChain, r]); return true; },
    wheel(deltaY) {
      // The real engine owns ordinary zoom. This fixture records only an
      // unwanted component-level administrative wheel handler.
      listeners.get('wheel')?.({ deltaY });
    },
    breadcrumb() { return Breadcrumb(); },
    render() {
      cursor = 0; pendingEffects = []; dirty = false;
      MapView();
      const changed = pendingEffects;
      changed.forEach(({ index }) => effects[index]?.cleanup?.());
      changed.forEach(({ index, callback, deps }) => { effects[index] = { deps, cleanup: callback() }; });
    },
    async flush() {
      for (let i = 0; i < 30; i++) {
        await Promise.resolve();
        if (dirty) h.render();
      }
      await new Promise(setImmediate);
      if (dirty) h.render();
    },
    unmount() { effects.forEach(effect => effect?.cleanup?.()); },
  };
  const handle = (kind, payload) => {
    h.events.push({ kind, payload });
    let removed = false;
    return { remove() { assert.equal(removed, false, `${kind} removed more than once`); removed = true; h.events.push({ kind: `${kind}:remove`, payload }); } };
  };
  h.engine = {
    destroy() {}, setMeasureMode() {},
    setCenter(center, zoom) { h.events.push({ kind: 'camera:center', center, zoom }); },
    fitBounds(bounds, padding, insets) { h.events.push({ kind: 'camera:bounds', bounds, padding, insets }); },
    addBoundaryLayer(features) { return handle('boundary', features.map(f => f.adcode)); },
    drawRegionOutline(coords) { return handle('outline', coords); },
    drawNeighborLayer(features) { return handle('neighbors', features); },
    drawPointArea(value) { return handle('area', value.adcode); },
    addMarkers(items) { return items.map(item => handle('marker', item.id)); },
    drawRoute(coords, options) {
      const result = handle('route', coords);
      h.events.at(-1).options = options;
      return result;
    },
    drawTripStops(stops) { return handle('tripStops', stops); },
    drawMeasureLine(a, b) { return handle('measure', [a, b]); },
  };
  h.createEngine = async options => { h.engineOptions = options; return h.engine; };
  const api = {
    health: async () => ({ amapJsAvailable: false }),
    getBoundary: async code => boundaryFor(code),
    getChildren: async code => ({ items: (childCodes.get(code) ?? []).map(c => regions.get(c)), pointOnly: code === yuhang.adcode }),
    getAttractions: async query => ({ items: [attraction(`${query.regionAdcode}:${query.tags?.join(',') ?? 'all'}`)] }),
    getProvinces: async () => ({ items: [zhejiang, jiangsu] }),
    getNeighbors: async () => ({ items: [] }),
    getVillages: async () => ({ items: [{ ...village, radiusMeters: 1000 }] }),
    getTownAreas: async () => ({ items: [{ ...town, ring: boundaryFor(town.adcode).boundary.coordinates[0] }] }),
    getProvinceInfo: async () => ({}), getTownProfile: async () => ({}), getAttraction: async id => attraction(id),
  };
  // Request logs wrap calls even when a test replaces one API implementation.
  h.api = new Proxy(api, { get(target, name) {
    const fn = target[name];
    return typeof fn === 'function' ? (...args) => { h.requests.push({ name, args }); return fn(...args); } : fn;
  } });
  const module = { exports: {} };
  vm.runInNewContext(componentCode, {
    module, exports: module.exports, __fixture: h, console,
    window: {
      __leafletMap: { getZoom: () => 9, mouseEventToLatLng: () => ({ lng: 120, lat: 30 }) },
      matchMedia: () => ({ matches: h.layout.mobile }),
    },
    document: {
      getElementById: id => id === 'map' ? h.element : null,
      querySelector: selector => selector === '.trip-panel' && h.layout.panelRect
        ? { getBoundingClientRect: () => h.layout.panelRect } : null,
    },
    performance: { now: () => h.now }, setTimeout, clearTimeout,
  }, { filename: 'MapView.fixture.cjs' });
  MapView = module.exports.MapView;
  Breadcrumb = module.exports.Breadcrumb;
  h.render();
  return h;
}

const cameras = events => events.filter(e => e.kind.startsWith('camera:'));
const geometry = events => events.filter(e => /^(boundary|outline|neighbors|area)(:remove)?$/.test(e.kind));
const count = (events, kind) => events.filter(e => e.kind === kind).length;

test('pending parent/child geometry preserves old layers, then swaps once and moves once', async t => {
  const h = fixture(); t.after(() => h.unmount()); await h.flush();
  const children = deferred(), parent = deferred(), child = deferred();
  const originalBoundary = h.api.getBoundary;
  h.api.getChildren = code => code === hangzhou.adcode ? children.promise : Promise.resolve({ items: [], pointOnly: false });
  h.api.getBoundary = code => code === hangzhou.adcode ? parent.promise : code === yuhang.adcode ? child.promise : originalBoundary(code);
  const start = h.events.length;
  h.navigate([country, zhejiang, hangzhou]); await h.flush();
  assert.ok(h.requests.some(r => r.name === 'getChildren' && r.args[0] === hangzhou.adcode));
  assert.ok(h.requests.some(r => r.name === 'getBoundary' && r.args[0] === hangzhou.adcode), 'own boundary begins before children return');
  assert.ok(h.requests.some(r => r.name === 'getAttractions' && r.args[0].regionAdcode === hangzhou.adcode), 'markers begin while region children are still pending');
  assert.equal(geometry(h.events.slice(start)).length, 0);
  assert.equal(cameras(h.events.slice(start)).length, 0);
  children.resolve({ items: [yuhang], pointOnly: false }); await h.flush();
  parent.resolve(boundaryFor(hangzhou.adcode)); await h.flush();
  assert.equal(geometry(h.events.slice(start)).length, 0, 'a missing child boundary still preserves old layers');
  child.resolve(boundaryFor(yuhang.adcode)); await h.flush();
  const delta = h.events.slice(start);
  for (const kind of ['boundary:remove', 'outline:remove', 'boundary', 'outline']) assert.equal(count(delta, kind), 1, kind);
  assert.equal(cameras(delta).length, 1);
  assert.equal(cameras(delta)[0].kind, 'camera:bounds');
  assert.equal(h.requests.filter(r => r.name === 'getChildren' && r.args[0] === hangzhou.adcode).length, 1, 'children are not fetched twice');
  assert.deepEqual(Array.from(cameras(delta)[0].bounds, pair => Array.from(pair)), [[119.1, 29.2], [121.1, 31.2]], 'fit the complete parent boundary');
});

test('attractions load in parallel and a slow marker response cannot delay boundaries or camera', async t => {
  const h = fixture(); t.after(() => h.unmount()); await h.flush();
  const markers = deferred();
  h.api.getAttractions = () => markers.promise;
  const start = h.events.length;
  h.navigate([country, zhejiang, hangzhou]); await h.flush();
  assert.equal(count(h.events.slice(start), 'boundary'), 1);
  assert.equal(cameras(h.events.slice(start)).length, 1);
  assert.equal(count(h.events.slice(start), 'marker'), 0);
  const afterGeometry = h.events.length;
  markers.resolve({ items: [attraction('new-city')] }); await h.flush();
  assert.equal(count(h.events.slice(afterGeometry), 'marker'), 1);
  assert.equal(geometry(h.events.slice(afterGeometry)).length, 0);
  assert.equal(cameras(h.events.slice(afterGeometry)).length, 0);
});

test('a superseded region response cannot replace layers, markers or camera of the new region', async t => {
  const h = fixture(); t.after(() => h.unmount()); await h.flush();
  const oldBoundary = deferred(), oldMarkers = deferred();
  h.api.getBoundary = code => code === hangzhou.adcode ? oldBoundary.promise : Promise.resolve(boundaryFor(code));
  h.api.getAttractions = query => query.regionAdcode === hangzhou.adcode ? oldMarkers.promise : Promise.resolve({ items: [attraction(query.regionAdcode)] });
  h.navigate([country, zhejiang, hangzhou]); await h.flush();
  h.navigate([country, jiangsu]); await h.flush();
  const settled = h.events.length;
  oldBoundary.resolve(boundaryFor(hangzhou.adcode));
  oldMarkers.resolve({ items: [attraction('stale-city')] }); await h.flush();
  assert.equal(h.events.length, settled, 'late work must not add, remove or move anything');
  assert.deepEqual(h.errors, []);
});

for (const beforeRender of [true, false]) {
  test(`explicit MAP_FOCUS wins when requested ${beforeRender ? 'before' : 'during'} boundary loading`, async t => {
    const h = fixture(); t.after(() => h.unmount()); await h.flush();
    const pending = deferred();
    h.api.getBoundary = code => code === hangzhou.adcode ? pending.promise : Promise.resolve(boundaryFor(code));
    const start = h.events.length;
    h.navigate([country, zhejiang, hangzhou]);
    if (!beforeRender) await h.flush();
    h.dispatch({ type: 'MAP_FOCUS', center: [121.5, 31.2], zoom: 13 }); await h.flush();
    pending.resolve(boundaryFor(hangzhou.adcode)); await h.flush();
    assert.equal(count(h.events.slice(start), 'boundary'), 1, 'focused searches still receive region geometry');
    const moves = cameras(h.events.slice(start));
    assert.equal(moves.length, 1, 'late bounds must not steal focus');
    assert.equal(moves[0].kind, 'camera:center');
    assert.deepEqual(Array.from(moves[0].center), [121.5, 31.2]);
    assert.equal(moves[0].zoom, 13);
  });
}

test('filter changes refresh markers without refetching geometry or moving the map', async t => {
  const h = fixture(); t.after(() => h.unmount()); await h.flush();
  const start = h.events.length, requested = h.requests.length;
  h.patch({ selectedTags: ['nature'], selectedTypes: ['4A'] }); await h.flush();
  const requests = h.requests.slice(requested);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].name, 'getAttractions');
  assert.deepEqual(Array.from(requests[0].args[0].tags), ['nature']);
  assert.deepEqual(Array.from(requests[0].args[0].types), ['4A']);
  assert.equal(count(h.events.slice(start), 'marker'), 1);
  assert.equal(geometry(h.events.slice(start)).length, 0);
  assert.equal(cameras(h.events.slice(start)).length, 0);
});

test('a late filter response cannot overwrite a more recent filter selection', async t => {
  const h = fixture(); t.after(() => h.unmount()); await h.flush();
  const old = deferred();
  h.api.getAttractions = query => query.tags?.[0] === 'nature' ? old.promise : Promise.resolve({ items: [attraction('history-result')] });
  h.patch({ selectedTags: ['nature'] }); await h.flush();
  h.patch({ selectedTags: ['history'] }); await h.flush();
  const settled = h.events.length;
  old.resolve({ items: [attraction('obsolete-nature')] }); await h.flush();
  assert.equal(h.events.length, settled);
});

for (const chain of [[country], [country, zhejiang], [country, zhejiang, hangzhou], [country, zhejiang, hangzhou, yuhang]]) {
  test(`rapid large wheel gestures never change the ${chain.at(-1).level} administrative region`, async t => {
    const h = fixture(chain); t.after(() => h.unmount());
    // Even a residual legacy opt-in property must not revive wheel navigation.
    h.patch({ wheelDrill: true }); await h.flush();
    assert.equal(h.listeners.has('wheel'), false, 'MapView never attaches an administrative wheel listener');
    assert.equal(h.listenerRegistrations.includes('wheel'), false, 'no listener was registered and subsequently hidden');
    const originalChain = h.state.regionChain;
    const requested = h.requests.length, drawn = h.events.length, actions = h.actions.length;
    for (let round = 0; round < 12; round++) {
      for (const delta of [-1600, -720, 1800, 960]) {
        h.now += round % 3 === 0 ? 1800 : 16;
        h.wheel(delta);
      }
      await h.flush();
    }
    assert.equal(h.state.regionChain, originalChain, 'zooming never commits another region');
    assert.equal(h.requests.length, requested, 'zooming never requests another administrative region or its attractions');
    assert.equal(h.events.length, drawn, 'zooming never replaces layers or issues a region camera movement');
    assert.equal(h.actions.length, actions, 'zooming never dispatches a focus or navigation action');
    assert.deepEqual(h.navigation, []);
  });
}

test('explicit map region clicks still enter the selected city and county once', async t => {
  const h = fixture(); t.after(() => h.unmount()); await h.flush();
  for (const child of [hangzhou, yuhang]) {
    const start = h.events.length;
    h.engineOptions.onRegionClick(child);
    assert.equal(h.state.regionChain.at(-1).adcode, child.adcode);
    await h.flush();
    assert.equal(cameras(h.events.slice(start)).length, 1, 'an explicit click fits the selected region once');
  }
  assert.deepEqual(h.navigation, [hangzhou.adcode, yuhang.adcode]);
  assert.equal(h.listeners.has('wheel'), false, 'click navigation does not reactivate automatic wheel drilling');
});

function buttons(tree) {
  if (Array.isArray(tree)) return tree.flatMap(buttons);
  if (!tree || typeof tree !== 'object') return [];
  return [...(tree.type === 'button' ? [tree] : []), ...buttons(tree.props?.children)];
}

test('breadcrumb clicks still return to a chosen parent and to the national view', async t => {
  const h = fixture([country, zhejiang, hangzhou, yuhang]); t.after(() => h.unmount()); await h.flush();
  const parentButton = buttons(h.breadcrumb()).find(button => button.props.children?.[0] === hangzhou.name);
  assert.ok(parentButton, 'the actual Breadcrumb renders the city parent button');
  let start = h.events.length;
  parentButton.props.onClick();
  assert.equal(h.state.regionChain.at(-1).adcode, hangzhou.adcode);
  assert.equal(cameras(h.events.slice(start)).length, 0, 'no preliminary movement before parent geometry');
  await h.flush();
  assert.equal(cameras(h.events.slice(start)).length, 1);
  const nationalButton = buttons(h.breadcrumb()).find(button => button.props['aria-label'] === '返回全国视图');
  assert.ok(nationalButton);
  start = h.events.length;
  nationalButton.props.onClick(); await h.flush();
  assert.equal(h.state.regionChain.at(-1).adcode, country.adcode);
  assert.equal(cameras(h.events.slice(start)).length, 1);
  assert.deepEqual(h.navigation, ['replace', 'national']);
});

test('returning to country retains old geometry until provinces and neighbors are ready', async t => {
  const h = fixture(); t.after(() => h.unmount()); await h.flush();
  const neighbors = deferred(); h.api.getNeighbors = () => neighbors.promise;
  const start = h.events.length;
  h.navigate([country]); await h.flush();
  assert.equal(geometry(h.events.slice(start)).length, 0);
  assert.equal(cameras(h.events.slice(start)).length, 0);
  neighbors.resolve({ items: [{ name: 'Example', coordinates: boundaryFor(jiangsu.adcode).boundary.coordinates }] }); await h.flush();
  assert.equal(count(h.events.slice(start), 'boundary:remove'), 1);
  assert.equal(count(h.events.slice(start), 'neighbors'), 1);
  assert.equal(count(h.events.slice(start), 'boundary'), 1);
  assert.equal(cameras(h.events.slice(start)).length, 1);
  assert.equal(cameras(h.events.slice(start))[0].zoom, 4);
});

test('district town-area loading preserves old geometry and swaps with one camera move', async t => {
  const h = fixture([country, zhejiang, hangzhou]); t.after(() => h.unmount()); await h.flush();
  const areas = deferred(); h.api.getTownAreas = () => areas.promise;
  const start = h.events.length;
  h.navigate([country, zhejiang, hangzhou, yuhang]); await h.flush();
  assert.equal(geometry(h.events.slice(start)).length, 0);
  areas.resolve({ items: [{ ...town, ring: boundaryFor(town.adcode).boundary.coordinates[0] }] }); await h.flush();
  assert.equal(count(h.events.slice(start), 'boundary'), 1);
  assert.equal(count(h.events.slice(start), 'boundary:remove'), 1);
  assert.equal(cameras(h.events.slice(start)).length, 1);
  assert.equal(cameras(h.events.slice(start))[0].kind, 'camera:bounds', 'town-area views fit their complete district boundary');
  assert.deepEqual(Array.from(cameras(h.events.slice(start))[0].bounds, pair => Array.from(pair)), [[118.9, 29.3], [120.9, 31.3]]);
});

function tripRouteState() {
  const stops = [
    { id: 'trip-a', name: '第一站', location: [120, 30] },
    { id: 'trip-b', name: '第二站', location: [120.2, 30.2] },
    { id: 'trip-c', name: '第三站', location: [120.4, 30.4] },
  ];
  return { status: 'ready', signature: 'trip', error: null, focusSeq: 0,
    plan: { stops, legs: [
      { coordinates: [stops[0].location, stops[1].location], approximate: false },
      { coordinates: [stops[1].location, stops[2].location], approximate: true },
    ], bounds: [[120, 30], [120.4, 30.4]], approximate: true },
  };
}

test('multi-stop map layers preserve individual segments and clear independently from measurement', async t => {
  const h = fixture(); t.after(() => h.unmount()); await h.flush();
  const start = h.events.length;
  const tripRoute = tripRouteState();
  h.patch({ tripRoute }); await h.flush();
  const newLayers = h.events.slice(start);
  assert.equal(count(newLayers, 'route'), 2, 'one native path per leg, no bridge between legs');
  assert.equal(count(newLayers, 'tripStops'), 1);
  assert.deepEqual(newLayers.filter(e => e.kind === 'route').map(e => e.options.dashed), [false, true]);
  assert.ok(newLayers.filter(e => e.kind === 'route').every(e => e.options.color === '#1762e8'));
  assert.equal(cameras(newLayers).length, 0, 'drawing alone never retakes the viewport');
  h.patch({ measurePoints: [attraction('m1'), attraction('m2')], routeResult: { polyline: '119,29;119.1,29.1' } });
  await h.flush();
  const clearStart = h.events.length;
  h.patch({ tripRoute: { status: 'idle', plan: null } }); await h.flush();
  const removed = h.events.slice(clearStart);
  assert.equal(count(removed, 'route:remove'), 2, 'clears both trip path handles');
  assert.equal(count(removed, 'tripStops:remove'), 1, 'clears numbered trip stops');
  assert.equal(count(removed, 'measure:remove'), 0, 'preserves measurement line');
  assert.ok(removed.filter(e => e.kind === 'route:remove').every(e => e.payload[0][0] === 120 || e.payload[0][0] === 120.2), 'preserves the independent measurement route');
});

test('full-trip focus beats late administrative bounds and keeps the selected region unchanged', async t => {
  const h = fixture(); t.after(() => h.unmount()); await h.flush();
  const pending = deferred();
  h.api.getBoundary = code => code === hangzhou.adcode ? pending.promise : Promise.resolve(boundaryFor(code));
  h.navigate([country, zhejiang, hangzhou]); await h.flush();
  const start = h.events.length;
  const bounds = [[118, 28], [122, 32]];
  h.dispatch({ type: 'MAP_FIT_BOUNDS', bounds }); await h.flush();
  pending.resolve(boundaryFor(hangzhou.adcode)); await h.flush();
  const moves = cameras(h.events.slice(start));
  assert.equal(moves.length, 1);
  assert.equal(moves[0].kind, 'camera:bounds');
  assert.equal(moves[0].bounds, bounds);
  assert.equal(moves[0].padding, 0, 'insets already include marker clearance; do not add double padding');
  assert.deepEqual(JSON.parse(JSON.stringify(moves[0].insets)), { top: 116, right: 48, bottom: 60, left: 48 });
  assert.equal(h.state.regionChain.at(-1).adcode, hangzhou.adcode);
});

test('a ready trip waits for engine initialization, then draws once and honors deferred full-route focus', async t => {
  const h = fixture(); t.after(() => h.unmount());
  const tripRoute = tripRouteState();
  h.patch({ tripRoute });
  h.dispatch({ type: 'MAP_FIT_BOUNDS', bounds: tripRoute.plan.bounds });
  await h.flush();
  assert.equal(count(h.events, 'route'), 2);
  assert.equal(count(h.events, 'tripStops'), 1);
  const moves = cameras(h.events);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].kind, 'camera:bounds');
  assert.equal(moves[0].bounds, tripRoute.plan.bounds);
});

test('full-route framing reserves the desktop trip panel width on the right', async t => {
  const h = fixture(); t.after(() => h.unmount()); await h.flush();
  h.layout.mapRect = { top: 48, right: 1440, bottom: 900, left: 0, width: 1440, height: 852 };
  h.layout.panelRect = { top: 48, right: 1440, bottom: 900, left: 1020, width: 420, height: 852 };
  const start = h.events.length;
  h.dispatch({ type: 'MAP_FIT_BOUNDS', bounds: [[118, 28], [122, 32]] }); await h.flush();
  const moves = cameras(h.events.slice(start));
  assert.equal(moves.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(moves[0].insets)), { top: 116, right: 448, bottom: 60, left: 48 });
});

test('full-route framing reserves the mobile bottom sheet and top controls', async t => {
  const h = fixture(); t.after(() => h.unmount()); await h.flush();
  h.layout.mobile = true;
  h.layout.mapRect = { top: 48, right: 390, bottom: 844, left: 0, width: 390, height: 796 };
  h.layout.panelRect = { top: 500, right: 390, bottom: 844, left: 0, width: 390, height: 344 };
  const start = h.events.length;
  h.dispatch({ type: 'MAP_FIT_BOUNDS', bounds: [[118, 28], [122, 32]] }); await h.flush();
  const moves = cameras(h.events.slice(start));
  assert.equal(moves.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(moves[0].insets)), { top: 170, right: 28, bottom: 360, left: 28 });
});

test('mobile framing retains top-control clearance even after the trip panel closes', async t => {
  const h = fixture(); t.after(() => h.unmount()); await h.flush();
  h.layout.mobile = true;
  h.layout.mapRect = { top: 48, right: 390, bottom: 844, left: 0, width: 390, height: 796 };
  const start = h.events.length;
  h.dispatch({ type: 'MAP_FIT_BOUNDS', bounds: [[118, 28], [122, 32]] }); await h.flush();
  const moves = cameras(h.events.slice(start));
  assert.equal(moves.length, 1);
  assert.equal(moves[0].padding, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(moves[0].insets)), { top: 170, right: 28, bottom: 60, left: 28 });
});

test('very small viewports proportionally cap insets to retain a usable map area', async t => {
  for (const mobile of [false, true]) {
    const h = fixture(); t.after(() => h.unmount()); await h.flush();
    h.layout.mobile = mobile;
    h.layout.mapRect = { top: 48, right: 280, bottom: 288, left: 0, width: 280, height: 240 };
    h.layout.panelRect = { top: 80, right: 280, bottom: 288, left: 20, width: 260, height: 208 };
    const start = h.events.length;
    h.dispatch({ type: 'MAP_FIT_BOUNDS', bounds: [[118, 28], [122, 32]] }); await h.flush();
    const moves = cameras(h.events.slice(start));
    assert.equal(moves.length, 1);
    assert.equal(moves[0].padding, 0);
    const { top, right, bottom, left } = moves[0].insets;
    assert.ok([top, right, bottom, left].every(n => Number.isInteger(n) && n >= 0));
    assert.ok(280 - left - right >= Math.min(140, 280 * 0.4), 'retain at least 40% width up to 140px');
    assert.ok(240 - top - bottom >= Math.min(140, 240 * 0.4), 'retain at least 40% height up to 140px');
    if (mobile) assert.ok(bottom > top, 'bottom sheet remains the larger vertical obstruction');
    else assert.ok(right > left, 'right panel remains the larger horizontal obstruction');
  }
});
