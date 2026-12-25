import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegionRequestCache } from '../web/src/api/regionRequestCache.ts';
import { api } from '../web/src/api/client.ts';

function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

test('coalesces concurrent loads, then reuses the successful response', async () => {
  const cache = createRegionRequestCache();
  const pending = deferred();
  let calls = 0;
  const load = () => { calls++; return pending.promise; };
  const one = cache.get('/a', load);
  const two = cache.get('/a', load);
  assert.equal(one, two);
  await Promise.resolve();
  assert.equal(calls, 1);
  pending.resolve({ boundary: [1, 2] });
  const result = await one;
  assert.equal(await cache.get('/a', load), result);
  assert.equal(calls, 1);
});

test('failed and synchronously thrown loads can be retried', async () => {
  const cache = createRegionRequestCache();
  await assert.rejects(cache.get('/a', () => Promise.reject(new Error('offline'))), /offline/);
  assert.equal(await cache.get('/a', async () => 'recovered'), 'recovered');
  await assert.rejects(cache.get('/b', () => { throw new Error('sync'); }), /sync/);
  assert.equal(await cache.get('/b', async () => 'recovered'), 'recovered');
});

test('TTL begins at completion and an expired response is fetched again', async () => {
  let now = 0;
  const cache = createRegionRequestCache({ ttlMs: 100, now: () => now });
  const pending = deferred();
  const first = cache.get('/a', () => pending.promise);
  now = 500;
  pending.resolve('first');
  await first;
  now = 599;
  assert.equal(await cache.get('/a', async () => 'wrong'), 'first');
  now = 600;
  assert.equal(await cache.get('/a', async () => 'next'), 'next');
});

test('LRU eviction bounds completed and pending entries', async () => {
  const cache = createRegionRequestCache({ maxEntries: 2 });
  await cache.get('/a', async () => 'a');
  await cache.get('/b', async () => 'b');
  await cache.get('/a', async () => 'wrong');
  await cache.get('/c', async () => 'c');
  assert.equal(await cache.get('/a', async () => 'wrong'), 'a');
  assert.equal(await cache.get('/b', async () => 'new b'), 'new b');

  const small = createRegionRequestCache({ maxEntries: 1 });
  const pending = deferred();
  const first = small.get('/pending', () => pending.promise);
  await small.get('/other', async () => 'other');
  assert.equal(await small.get('/pending', async () => 'new'), 'new');
  pending.resolve('old');
  assert.equal(await first, 'old');
  assert.equal(await small.get('/pending', async () => 'wrong'), 'new');
});

test('an evicted failed request cannot delete the newer request for its URL', async () => {
  const cache = createRegionRequestCache({ maxEntries: 1 });
  const pending = deferred();
  const old = cache.get('/a', () => pending.promise);
  const oldRejected = assert.rejects(old, /old failure/);
  await cache.get('/b', async () => 'b');
  await cache.get('/a', async () => 'new a');
  pending.reject(new Error('old failure'));
  await oldRejected;
  assert.equal(await cache.get('/a', async () => 'wrong'), 'new a');
});

test('API caches only static region endpoints and keys them by the final share-code URL', async () => {
  const originalFetch = globalThis.fetch;
  const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const calls = [];
  let search = '?sharecode=region-test-a';
  Object.defineProperty(globalThis, 'location', { configurable: true, get: () => ({ search }) });
  globalThis.fetch = async url => {
    calls.push(String(url));
    return { ok: true, json: async () => ({ items: [], boundary: {}, chain: [], ok: true }) };
  };
  try {
    await Promise.all([api.getBoundary('990001'), api.getBoundary('990001')]);
    await api.getBoundary('990001');
    assert.equal(calls.length, 1);
    assert.equal(calls[0], '/api/regions/990001/boundary?sharecode=region-test-a');
    search = '?sharecode=region-test-b';
    await api.getBoundary('990001');
    assert.equal(calls.length, 2);
    assert.equal(calls[1], '/api/regions/990001/boundary?sharecode=region-test-b');
    search = '?sharecode=region-test-a';
    await api.getBoundary('990001');
    assert.equal(calls.length, 2);

    for (const request of [
      () => api.health(), () => api.getAttraction('cache-regression'),
      () => api.getFeatured('990001'), () => api.search('cache-regression'),
      () => api.getTownProfile('99000101'), () => api.getProvinceInfo('990000'),
    ]) {
      const before = calls.length;
      await request(); await request();
      assert.equal(calls.length - before, 2, 'mutable requests must remain fresh');
    }
    for (const request of [
      () => api.getRootRegion(), () => api.getProvinces(), () => api.getNeighbors(),
      () => api.getChildren('990001'), () => api.getVillages('99000101'),
      () => api.getAncestors('990001'), () => api.getTownAreas('990001'),
    ]) {
      const before = calls.length;
      await request(); await request();
      assert.equal(calls.length - before, 1, 'static region requests should be reused');
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (originalLocation) Object.defineProperty(globalThis, 'location', originalLocation);
    else delete globalThis.location;
  }
});
