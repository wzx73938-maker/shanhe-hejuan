import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Run: node --test scripts/leaflet-marker.test.mjs
// Compile the actual engine methods with a small Leaflet host. No DOM, network,
// or duplicated marker implementation is needed for lifecycle regressions.
const source = readFileSync(new URL('../web/src/map/leafletEngine.ts', import.meta.url), 'utf8');
const ast = ts.createSourceFile('leafletEngine.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
let addMarkers;
(function visit(node) {
  if (ts.isMethodDeclaration(node) && node.name.getText(ast) === 'addMarkers') addMarkers = node.getText(ast);
  ts.forEachChild(node, visit);
})(ast);
assert.ok(addMarkers, 'production marker method exists');
const geometryNames = new Set(['isMultiPolygon', 'distToSegment', 'pointInRing', 'polygonCentroid', 'calculatePolygonCentroid']);
const geometry = ast.statements.filter(node =>
  (ts.isFunctionDeclaration(node) && geometryNames.has(node.name?.text)) ||
  (ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(ast) === 'polygonCentroidCache')),
).map(node => node.getText(ast)).join('\n');
const compiled = ts.transpileModule(`${geometry}\nconst addMarkers = ({ ${addMarkers} }).addMarkers;\n({ addMarkers, polygonCentroid });`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

function fixture(initialZoom = 8) {
  let zoom = initialZoom;
  const listeners = new Set();
  const h = { created: [], clicked: [], listeners };
  const map = {
    getZoom: () => zoom,
    on(event, fn) { assert.equal(event, 'zoomend'); listeners.add(fn); },
    off(event, fn) { assert.equal(event, 'zoomend'); listeners.delete(fn); },
  };
  const L = {
    divIcon: value => value,
    point: (x, y) => [x, y],
    DomEvent: { stopPropagation() {} },
    marker(position, initial) {
      return {
        position, icon: initial.icon, updates: 0, removals: 0, events: {},
        addTo() { h.created.push(this); return this; },
        setIcon(icon) { this.icon = icon; this.updates++; return this; },
        on(event, fn) { this.events[event] = fn; return this; },
        openTooltip() { this.renderedTip = typeof this.tip === 'function' ? this.tip(this) : this.tip; },
        bindTooltip(tip) { this.tip = tip; return this; },
        remove() { this.removals++; },
        setLatLng(value) { this.position = value; },
      };
    },
  };
  Object.assign(h, vm.runInNewContext(compiled, {
    L, map, TYPE_META: { '4A': { color: '#fff', icon: '*' } },
    options: { onAttractionClick: m => h.clicked.push(m.id) },
  }));
  h.zoom = value => { zoom = value; [...listeners].forEach(fn => fn()); };
  return h;
}
const marker = (id, name = id) => ({ id, name, type: '4A', location: [120, 30] });

test('markers change size only across tiers and retain click, position and data bindings', () => {
  const h = fixture();
  const handles = h.addMarkers([marker('a', '甲'), marker('b', '乙'), marker('hidden')], { visible: m => m.id !== 'hidden' });
  assert.equal(handles.length, 2);
  h.zoom(8.8);
  assert.deepEqual(h.created.map(m => m.updates), [0, 0], 'within-tier zoom preserves marker DOM');
  h.zoom(9);
  assert.deepEqual(h.created.map(m => m.updates), [1, 1]);
  assert.ok(h.created[0].icon.html.includes('tier-lg') && h.created[0].icon.html.includes('>甲<'));
  assert.ok(h.created[1].icon.html.includes('>乙<'));
  h.created[0].events.click({ originalEvent: {} });
  assert.deepEqual(h.clicked, ['a']);
  handles[0].setPosition([123, 33]);
  assert.deepEqual(Array.from(h.created[0].position), [33, 123]);
  handles[0].remove();
  h.zoom(6);
  assert.deepEqual(h.created.map(m => m.updates), [1, 2], 'removed markers no longer receive updates');
  assert.ok(h.created[1].icon.html.includes('tier-dot'));
  handles[1].remove();
});

test('last removal releases zoom listeners, repeated removal is safe and navigation does not leak', () => {
  const h = fixture();
  const data = [marker('a'), marker('b')];
  const handles = h.addMarkers(data);
  assert.equal(h.listeners.size, 1);
  handles[0].remove(); handles[0].remove();
  assert.equal(h.created[0].removals, 1);
  assert.equal(h.listeners.size, 1, 'keep updates for the remaining marker');
  handles[1].remove();
  assert.equal(h.listeners.size, 0);
  assert.equal(h.addMarkers(data, { visible: () => false }).length, 0);
  assert.equal(h.listeners.size, 0, 'empty filtered results never register a listener');
  for (let i = 0; i < 80; i++) {
    const next = h.addMarkers(data);
    assert.equal(h.listeners.size, 1);
    next.forEach(handle => handle.remove());
    assert.equal(h.listeners.size, 0, `navigation cycle ${i}`);
  }
});

test('a 500-marker render defers tooltip calculations until the individual tooltip opens', () => {
  const h = fixture();
  let calls = 0;
  const data = Array.from({ length: 500 }, (_, i) => marker(`景点${i}`));
  const handles = h.addMarkers(data, { tooltipFor: m => { calls++; return `详情${m.name}`; } });
  assert.equal(calls, 0, 'no proximity sorting during initial marker creation');
  h.created[22].openTooltip();
  assert.equal(h.created[22].renderedTip, '详情景点22');
  assert.equal(calls, 1);
  h.zoom(8.8); h.zoom(9);
  assert.equal(calls, 1, 'neither same-tier nor cross-tier zoom computes tooltip content');
  handles.forEach(handle => handle.remove());
  const plain = h.addMarkers([marker('default', '默认名称')]);
  h.created.at(-1).openTooltip();
  assert.equal(h.created.at(-1).renderedTip, '默认名称');
  plain[0].remove();
});

test('visual centers remain correct and reused geometry is not sampled again', () => {
  const h = fixture();
  let locked = false;
  const square = new Proxy([[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]], {
    get(target, prop) {
      if (locked) throw new Error('Coordinates were sampled again');
      return Reflect.get(target, prop);
    },
  });
  const center = h.polygonCentroid(square);
  assert.deepEqual(Array.from(center), [1, 1]);
  locked = true;
  assert.equal(h.polygonCentroid(square), center, 'a revisited coordinate object hits the weak cache');
  const islands = [[[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]], [[[10, 10], [14, 10], [14, 14], [10, 14], [10, 10]]]];
  assert.deepEqual(Array.from(h.polygonCentroid(islands)), [12, 12], 'labels stay inside the largest polygon');
});
