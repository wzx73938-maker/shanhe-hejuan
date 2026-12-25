import test from 'node:test';
import assert from 'node:assert/strict';
import {
  childRegionChain, createRegionNavigation, NATIONAL_REGION, resolveRegionChain,
} from '../web/src/store/regionNavigationCore.ts';
import { dispatch, getState } from '../web/src/store/useStore.ts';
import { captureRegionRender } from '../web/src/map/regionRenderGuard.ts';

const province = (adcode, name) => ({ adcode, name, level: 'province', parentAdcode: '100000', center: [120, 30] });
const zhejiang = province('330000', '浙江省');
const jiangsu = province('320000', '江苏省');
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const fixtureStore = () => {
  let chain = [NATIONAL_REGION];
  return { readChain: () => chain, commit: (next) => { chain = next; } };
};

test('a slower first location request cannot overwrite the most recent selection', async () => {
  const first = deferred();
  const store = fixtureStore();
  const navigation = createRegionNavigation({
    getAncestors: (code) => code === '330000' ? first.promise : Promise.resolve({ chain: [jiangsu] }),
  }, store);
  const older = navigation.navigate('330000');
  const newer = navigation.navigate('320000');
  assert.equal(await newer, true);
  first.resolve({ chain: [zhejiang] });
  assert.equal(await older, false);
  assert.equal(store.readChain().at(-1).adcode, '320000');
});

test('a stale failed request cannot reset the region reached by a later navigation', async () => {
  const first = deferred();
  const store = fixtureStore();
  const navigation = createRegionNavigation({
    getAncestors: () => first.promise,
    getProvinces: () => Promise.reject(new Error('offline')),
  }, store);
  const older = navigation.navigate('330000');
  navigation.replace([jiangsu]);
  first.reject(new Error('timeout'));
  assert.equal(await older, false);
  assert.equal(store.readChain().at(-1).adcode, '320000');
});

test('navigation initiated elsewhere invalidates both pending navigation and old panel responses', async () => {
  const pending = deferred();
  const store = fixtureStore();
  const navigation = createRegionNavigation({ getAncestors: () => pending.promise }, store);
  const panelStillCurrent = navigation.capture();
  const request = navigation.navigate('330000');
  store.commit([NATIONAL_REGION, jiangsu]);
  pending.resolve({ chain: [zhejiang] });
  assert.equal(await request, false);
  assert.equal(panelStillCurrent(), false);
  assert.equal(store.readChain().at(-1).adcode, '320000');
});

test('starting a new navigation immediately discards the old detail even when navigation later fails', async () => {
  const pending = deferred();
  const detail = deferred();
  const store = fixtureStore();
  const originalChain = store.readChain();
  const navigation = createRegionNavigation({
    getAncestors: () => pending.promise,
    getProvinces: async () => { throw new Error('offline'); },
  }, store);
  const detailStillCurrent = navigation.capture();
  let openedDetail = null;
  const detailRequest = detail.promise.then((result) => {
    if (detailStillCurrent()) openedDetail = result;
  });
  const request = navigation.navigate('330000');

  assert.equal(store.readChain(), originalChain, 'the new region has not committed');
  assert.equal(detailStillCurrent(), false, 'intent alone must invalidate the previous detail');
  detail.resolve({ id: 'old-region-detail' });
  await detailRequest;
  assert.equal(openedDetail, null);
  pending.reject(new Error('timeout'));
  await assert.rejects(request, /offline/);
  assert.equal(store.readChain(), originalChain);
  assert.equal(detailStillCurrent(), false, 'a failed request must not revive an obsolete detail');
});

test('a second pending intent invalidates guards captured after the first intent without a chain change', async () => {
  const first = deferred();
  const second = deferred();
  const store = fixtureStore();
  const navigation = createRegionNavigation({
    getAncestors: (code) => code === '330000' ? first.promise : second.promise,
  }, store);
  const older = navigation.navigate('330000');
  const duringFirst = navigation.capture();
  assert.equal(duringFirst(), true);
  const newer = navigation.navigate('320000');
  assert.equal(duringFirst(), false);
  second.resolve({ chain: [jiangsu] });
  assert.equal(await newer, true);
  first.resolve({ chain: [zhejiang] });
  assert.equal(await older, false);
});

test('a pending location intent leaves committed-region rendering valid until a different region commits', async () => {
  const pending = deferred();
  const store = fixtureStore();
  const navigation = createRegionNavigation({ getAncestors: () => pending.promise }, store);
  const rendering = captureRegionRender(() => ({ regionChain: store.readChain(), mapFocus: null }), () => true);
  const details = navigation.capture();
  const request = navigation.navigate('330000');
  assert.equal(details(), false);
  assert.equal(rendering.stale(), false, 'current map data can finish while a destination resolves');
  assert.equal(rendering.canAdjustViewport(), true, 'normal region fitting still works without explicit focus');
  pending.resolve({ chain: [zhejiang] });
  await request;
  assert.equal(rendering.stale(), true, 'committing another region invalidates the old map data');
  assert.equal(rendering.canAdjustViewport(), false);
});

test('a superseded render cannot draw or adjust the map even when its region chain is unchanged', () => {
  const state = { regionChain: [NATIONAL_REGION, zhejiang], mapFocus: null };
  let latest = true;
  const rendering = captureRegionRender(() => state, () => latest);
  assert.equal(rendering.stale(), false);
  latest = false;
  assert.equal(rendering.stale(), true);
  assert.equal(rendering.canAdjustViewport(), false);
});

test('late region bounds cannot override attraction focus before or during the region render', async () => {
  for (const focusBeforeRender of [false, true]) {
    const boundary = deferred();
    const state = {
      regionChain: [NATIONAL_REGION, zhejiang],
      mapFocus: focusBeforeRender ? { center: [120.15, 30.24], zoom: 12, seq: 1 } : null,
    };
    let viewport = state.mapFocus?.center ?? null;
    let drawnBoundaries = 0;
    const guard = captureRegionRender(() => state, () => true);
    const rendering = boundary.promise.then(() => {
      if (guard.stale()) return;
      drawnBoundaries++;
      if (guard.canAdjustViewport()) viewport = zhejiang.center;
    });
    if (!focusBeforeRender) {
      state.mapFocus = { center: [120.15, 30.24], zoom: 12, seq: 1 };
      viewport = state.mapFocus.center;
    }
    boundary.resolve();
    await rendering;
    assert.equal(drawnBoundaries, 1, 'explicit focus must not discard the region layer');
    assert.deepEqual(viewport, [120.15, 30.24], 'the selected attraction stays centered');
  }
});

test('partial ancestor responses recover the exact Fuyang town instead of the Yuhang prefix', async () => {
  const hangzhou = { adcode: '330100', name: '杭州市', level: 'city', parentAdcode: '330000', center: [120, 30] };
  const yuhang = { adcode: '330110', name: '余杭区', level: 'district', parentAdcode: '330100', center: [120, 30] };
  const fuyang = { ...yuhang, adcode: '330111', name: '富阳区' };
  const longmen = { adcode: '33011101', name: '龙门镇', level: 'town', parentAdcode: '330111', center: [119.96, 29.92] };
  const calls = [];
  const chain = await resolveRegionChain('33011101', {
    getAncestors: async () => ({ chain: [zhejiang, hangzhou, yuhang] }),
    getProvinces: async () => ({ items: [zhejiang] }),
    getChildren: async (code) => {
      calls.push(code);
      return { items: { '330000': [hangzhou], '330100': [yuhang, fuyang], '330111': [longmen] }[code] ?? [], pointOnly: code === '330111' };
    },
  });
  assert.deepEqual(chain.map((r) => r.adcode), ['100000', '330000', '330100', '330111', '33011101']);
  assert.deepEqual(calls, ['330000', '330100', '330111']);
});

test('municipality navigation skips a fictional city tier and reaches its town', async () => {
  const beijing = province('110000', '北京市');
  const dongcheng = { adcode: '110101', name: '东城区', level: 'city', parentAdcode: '110000', center: [116.4, 39.9] };
  const town = { adcode: '11010101', name: '东华门街道', level: 'town', parentAdcode: '110101', center: [116.4, 39.9] };
  const chain = await resolveRegionChain('11010101', {
    getAncestors: async () => ({ chain: [] }),
    getProvinces: async () => ({ items: [beijing] }),
    getChildren: async (code) => ({ items: code === '110000' ? [dongcheng] : [town], pointOnly: code !== '110000' }),
  });
  assert.deepEqual(chain.map((r) => r.level), ['country', 'province', 'district', 'town']);
  assert.equal(chain.at(-1).parentAdcode, '110101');
});

test('rapid map clicks replace a sibling and ignore clicks whose old parent is no longer visible', () => {
  const chain = [NATIONAL_REGION, zhejiang];
  const sibling = childRegionChain(chain, jiangsu);
  assert.deepEqual(sibling.map((r) => r.adcode), ['100000', '320000']);
  const oldTown = { adcode: '33011101', name: '龙门镇', level: 'town', parentAdcode: '330111', center: [120, 30] };
  assert.equal(childRegionChain(sibling, oldTown), null);
});

test('atomic region replacement preserves filters and closes obsolete details and measurement', () => {
  dispatch({ type: 'TOGGLE_TAG', tag: 'nature' });
  dispatch({ type: 'TOGGLE_TYPE', attractionType: '5A' });
  dispatch({ type: 'SET_MEASURE_MODE', on: true });
  dispatch({ type: 'PLACE_MEASURE_POINT', lngLat: [120, 30] });
  dispatch({ type: 'SET_PROVINCE', info: { adcode: '330000', name: '浙江省' } });
  dispatch({ type: 'SET_TOWN', town: { adcode: '33011101', name: '龙门镇' } });
  dispatch({ type: 'SELECT_ATTRACTION', attraction: { id: 'old', name: '旧详情' } });
  dispatch({ type: 'SET_ROUTE_RESULT', result: { mode: 'driving' } });
  dispatch({ type: 'SET_REGION_CHAIN', chain: [NATIONAL_REGION, jiangsu] });
  const result = getState();
  assert.deepEqual(result.selectedTags, ['nature']);
  assert.deepEqual(result.selectedTypes, ['5A']);
  assert.equal(result.measureMode, true);
  assert.equal(result.selectedProvince, null);
  assert.equal(result.selectedTown, null);
  assert.equal(result.selectedAttraction, null);
  assert.equal(result.routeResult, null);
  assert.deepEqual(result.measurePoints, [null, null]);
});
