/** Geographic DEM relief. No synthesized heights; vertical exaggeration is explicit. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { polygonsOf, polygonArea, polygonContains, project, unproject, sampleDem } from './terrainData';
import { triangulateTerrain, type TerrainTriangulation } from './terrainMesh';
import { fitPerspectiveDistance, type ScenePoint } from './terrainPresentation';
import type { DemGrid, LngLat, TerrainPolygon } from './terrainData';
export type { DemGrid } from './terrainData';
export interface RiverLine { nameZh?: string; coordinates: number[][][] | number[][] }
export interface LakePoly { nameZh?: string; coordinates: number[][][] | number[][] }
export interface SpotMark { id: string; name: string; location: LngLat; type: string; color: string; classic: boolean }
export interface ChinaProvince { adcode: string; name: string; center: LngLat; coordinates: unknown }
export interface NeighborLand { name: string; coordinates: unknown }
export interface ActiveRegion {
  adcode: string; name: string; level?: string; center: LngLat; boundary: unknown;
  dem?: DemGrid; spots: SpotMark[]; rivers: RiverLine[]; lakes: LakePoly[];
}
export interface ChinaBlockOptions {
  canvas: HTMLCanvasElement; provinces: ChinaProvince[]; neighbors?: NeighborLand[]; reducedMotion?: boolean; mobile?: boolean;
  onProvinceClick?: (adcode: string) => void; onSpotClick?: (index: number) => void;
}
export interface ChinaController {
  screenOf(adcode: string): { x: number; y: number } | null;
  spotScreenOf(index: number): { x: number; y: number } | null;
  stats(): { provinces: number; activeChildren: number; rise: number; spots: number; tris: number; zMin: number; zMax: number; terrainLoaded: number };
  setActive(region: ActiveRegion | null, options?: { frame?: boolean }): void;
  setTerrain(adcode: string, dem: DemGrid): void;
  setRelief(value: number): void;
  setView(mode: 'oblique' | 'top'): void;
  interactionVersion(): number;
  resetView(): void; zoom(factor: number): void; setContours(on: boolean): void; setLabels(on: boolean): void;
  focusSpot(index: number): void; focusNearestSpot(): boolean; hoverSpot(index: number | null): void; dispose(): void;
}
const METERS = 10 / 40075016.686;
const stops: [number, THREE.Color][] = [
  [0, new THREE.Color('#7e9873')], [250, new THREE.Color('#9eaa7b')], [900, new THREE.Color('#b7b087')],
  [1800, new THREE.Color('#b4a088')], [3300, new THREE.Color('#a99c8d')], [4500, new THREE.Color('#ccc5b5')], [5700, new THREE.Color('#e8e7df')],
];
function terrainColor(m: number): THREE.Color {
  for (let i = 1; i < stops.length; i++) if (m <= stops[i][0]) return stops[i - 1][1].clone().lerp(stops[i][1], THREE.MathUtils.clamp((m - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]), 0, 1));
  return stops[stops.length - 1][1].clone();
}
function bounds(poly: TerrainPolygon) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of poly[0]) { const [x, y] = project(...q); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}
function sprite(text: string, accent: string, width = 100): THREE.Sprite {
  const cv = document.createElement('canvas'); cv.width = Math.max(180, Math.min(440, text.length * 34 + 66)); cv.height = 96;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = 'rgba(20,40,47,.84)'; ctx.beginPath(); ctx.roundRect(5, 10, cv.width - 10, 76, 18); ctx.fill();
  ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(28, 48, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f6f4e9'; ctx.font = '500 34px "Microsoft YaHei",sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText(text.length > 10 ? text.slice(0, 10) + '…' : text, 48, 48);
  const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false }));
  label.userData.px = width * cv.width / 300; label.userData.ratio = cv.height / cv.width; label.renderOrder = 20; return label;
}
function disposeTree(group: THREE.Object3D) {
  group.traverse((object) => {
    const mesh = object as THREE.Mesh; mesh.geometry?.dispose();
    if (mesh.material) for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) { (mat as THREE.MeshStandardMaterial).map?.dispose(); mat.dispose(); }
  }); group.clear();
}
/** Low-detail geographic context only: no elevation is synthesized outside the DEM coverage. */
export function neighboringLand(items: NeighborLand[]): THREE.Group {
  const group = new THREE.Group(), positions: number[] = [], indices: number[] = [];
  // Extend beyond the default country camera so clipping does not look like a rectangular coastline.
  const limits: [number, number, number, number] = [15, -45, 180, 80];
  const unwrap = (ring: LngLat[], reference = 105): LngLat[] => {
    let previous = reference;
    return ring.map(([rawLng, lat]) => {
      let lng = rawLng;
      while (lng - previous > 180) lng -= 360;
      while (lng - previous < -180) lng += 360;
      previous = lng;
      return [lng, lat];
    });
  };
  // Clip before triangulating so the world dataset stays a small regional backdrop.
  const clipRing = (input: LngLat[]): LngLat[] => {
    let points = input;
    for (const [axis, limit, keepGreater] of [[0, limits[0], true], [0, limits[2], false], [1, limits[1], true], [1, limits[3], false]] as const) {
      if (!points.length) break;
      const output: LngLat[] = [];
      const inside = (p: LngLat) => keepGreater ? p[axis] >= limit : p[axis] <= limit;
      for (let i = 0; i < points.length; i++) {
        const a = points[(i + points.length - 1) % points.length], b = points[i];
        const inA = inside(a), inB = inside(b);
        if (inA !== inB) {
          const t = (limit - a[axis]) / (b[axis] - a[axis]);
          output.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
        }
        if (inB) output.push(b);
      }
      points = output;
    }
    points = points.filter((p, i) => !i || Math.abs(p[0] - points[i - 1][0]) + Math.abs(p[1] - points[i - 1][1]) > 1e-9);
    if (points.length > 1 && Math.abs(points[0][0] - points.at(-1)![0]) + Math.abs(points[0][1] - points.at(-1)![1]) < 1e-9) points.pop();
    return points.length >= 3 ? points : [];
  };
  for (const item of items) for (const polygon of polygonsOf(item.coordinates)) {
    const unwrapped = unwrap(polygon[0]);
    if (!unwrapped.length) continue;
    const reference = unwrapped.reduce((sum, p) => sum + p[0], 0) / unwrapped.length;
    const shift = Math.round((105 - reference) / 360) * 360;
    const exterior = clipRing(unwrapped.map(([lng, lat]) => [lng + shift, lat]));
    if (!exterior.length) continue;
    const holes = polygon.slice(1).map((ring) => clipRing(unwrap(ring, reference).map(([lng, lat]) => [lng + shift, lat]))).filter((ring) => ring.length);
    const contour = exterior.map((q) => new THREE.Vector2(...project(...q)));
    const holeVectors = holes.map((ring) => ring.map((q) => new THREE.Vector2(...project(...q))));
    const faces = THREE.ShapeUtils.triangulateShape(contour, holeVectors), offset = positions.length / 3;
    const points = [contour, ...holeVectors].flat();
    for (const p of points) positions.push(p.x, p.y, -0.022);
    for (const face of faces) {
      const a = points[face[0]], b = points[face[1]], c = points[face[2]];
      // Clipping a concave ring at the frame edge can leave a sliver across an inlet.
      if (!polygonContains(unproject((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3), polygon)) continue;
      for (const index of face) indices.push(offset + index);
    }
  }
  if (indices.length) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); geometry.setIndex(indices); geometry.computeBoundingSphere();
    group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: '#526469', side: THREE.DoubleSide })));
  }
  return group;
}
export function createChinaBlock(opts: ChinaBlockOptions): ChinaController {
  const { canvas, provinces, reducedMotion = false, mobile = false } = opts;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
  // DEM normals and geographic hillshade describe relief without a shadow-map halo or striping.
  // A world-scale shadow map cannot resolve both tiny islands and the full country accurately.
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#153844'); scene.fog = new THREE.FogExp2('#153844', 0.055);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.00005, 30); camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.09; controls.minPolarAngle = 0.02; controls.maxPolarAngle = 1.22;
  controls.minDistance = 0.001; controls.maxDistance = 12; controls.zoomSpeed = 0.8; controls.rotateSpeed = 0.65; controls.panSpeed = 0.8; controls.screenSpacePanning = true;
  const sunlight = new THREE.DirectionalLight('#fff0d7', 2.3);
  sunlight.position.set(-1.8, 1.2, 2.7);
  const ambient = new THREE.HemisphereLight('#c5dbe1', '#7f775e', 1.0); ambient.position.set(0, 0, 1);
  scene.add(sunlight, sunlight.target, ambient);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), new THREE.MeshStandardMaterial({ color: '#214d58', roughness: 0.62, metalness: 0.08 }));
  sea.position.z = -0.025; scene.add(sea);
  const backdrop = neighboringLand(opts.neighbors ?? []); scene.add(backdrop);
  const national = new THREE.Group(), activeGroup = new THREE.Group(), labels = new THREE.Group(); scene.add(national, activeGroup, labels);
  const provinceGroups = new Map<string, THREE.Group>(), source = new Map<string, ChinaProvince>(), dems = new Map<string, DemGrid>();
  const centers = new Map<string, LngLat>(), provinceLabels = new Map<string, THREE.Sprite>(), contours = { value: 0 };
  const meshCache = new Map<string, TerrainTriangulation>();
  let relief = 8, labelsOn = true, disposed = false, active: ActiveRegion | null = null;
  let raf = 0, needsRender = true, hasPose = false, selectedProvince: string | null = null;
  let flight: { from: THREE.Vector3; target: THREE.Vector3; fromEye: THREE.Vector3; eye: THREE.Vector3; start: number } | null = null;
  let lastTris = 0, zMin = 0, zMax = 0, viewMode: 'oblique' | 'top' = 'oblique';
  let focusIndex: number | null = null, hoverIndex: number | null = null, framingDistance = 1, interaction = 0;
  let pins: THREE.Mesh[] = [], spotLabels: THREE.Sprite[] = [], spotPoints: THREE.Vector3[] = [];
  const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
  let pointerDown: { x: number; y: number; button: number } | null = null;
  function kick() { needsRender = true; if (!raf && !disposed) raf = requestAnimationFrame(tick); }
  function height(dem: DemGrid | undefined, x: number, y: number) {
    const [lng, lat] = unproject(x, y), raw = dem ? sampleDem(dem, lng, lat) : null;
    const valid = raw !== null && raw > -1000 && raw < 9000, meters = valid ? raw : 0;
    return { meters, valid, z: meters * METERS * relief / Math.cos(lat * Math.PI / 180) };
  }
  function material() {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0, side: THREE.DoubleSide });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uContours = contours;
      shader.vertexShader = 'attribute float elevation; varying float vElevation;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvElevation = elevation;');
      shader.fragmentShader = 'uniform float uContours; varying float vElevation;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float contour = vElevation / 250.0;
        float edge = abs(fract(contour - 0.5) - 0.5);
        float line = 1.0 - smoothstep(0.0, max(fwidth(contour) * 0.8, 0.002), edge);
        diffuseColor.rgb *= 1.0 - line * uContours * 0.22;`);
    }; mat.customProgramCacheKey = () => 'terrain-contours-v1'; return mat;
  }
  function buildLand(coords: unknown, dem: DemGrid | undefined, detail: boolean, adcode: string, edgeOnly = false): THREE.Group {
    const group = new THREE.Group(), polygons = polygonsOf(coords), maxArea = Math.max(1e-12, ...polygons.map(polygonArea));
    const focusAreas = detail && active && active.level !== 'province' && coords !== active.boundary
      ? polygonsOf(active.boundary).map((polygon) => ({ polygon, bounds: bounds(polygon) })) : null;
    const contextColor = new THREE.Color('#627777');
    const position: number[] = [], colors: number[] = [], elevations: number[] = [], indices: number[] = [], edgePoints: number[] = [];
    const lightDir = new THREE.Vector3(-0.55, 0.5, 0.7).normalize();
    for (const [polygonIndex, polygon] of polygons.entries()) {
      const bb = bounds(polygon), span = Math.max(bb.w, bb.h); if (span <= 0) continue;
      const n = dem ? Math.max(4, Math.round((detail ? (mobile ? 96 : 160) : (mobile ? 36 : 64)) * Math.sqrt(polygonArea(polygon) / maxArea))) : 4;
      const rings = polygon.map((r) => r.map((p) => project(...p))), offset = position.length / 3;
      const cacheKey = `${adcode}:${coords === source.get(adcode)?.coordinates ? 'overview' : 'region'}:${n}:${polygonIndex}`;
      let mesh = edgeOnly ? { points: rings.flat(), indices: [] } : meshCache.get(cacheKey);
      if (!mesh) {
        mesh = triangulateTerrain(rings, n < 8 ? span : span / n);
        meshCache.set(cacheKey, mesh);
        if (meshCache.size > 44) meshCache.delete(meshCache.keys().next().value!);
      }
      const local = mesh.points, triangles = mesh.indices;
      const e = Math.max(span / n, 0.0002);
      for (const [x, y] of local) {
        const h = height(dem, x, y); position.push(x, y, h.z); elevations.push(h.meters);
        const color = h.valid ? terrainColor(h.meters) : new THREE.Color('#9ca79d');
        if (h.valid && dem) {
          const west = height(dem, x - e, y), east = height(dem, x + e, y), south = height(dem, x, y - e), north = height(dem, x, y + e);
          const gradient = new THREE.Vector3((west.z - east.z) / (2 * e), (south.z - north.z) / (2 * e), 1).normalize();
          const shade = THREE.MathUtils.clamp(0.82 + gradient.dot(lightDir) * 0.25, 0.55, 1.08);
          const basin = Math.max(0, (west.meters + east.meters + south.meters + north.meters) / 4 - h.meters);
          color.multiplyScalar(shade * (1 - Math.min(0.12, basin / 1800)));
        }
        // Keep one continuous province surface, but mute land outside the selected city/county.
        if (focusAreas && !focusAreas.some(({ polygon, bounds: b }) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && polygonContains(unproject(x, y), polygon))) color.lerp(contextColor, 0.5).multiplyScalar(0.72);
        colors.push(color.r, color.g, color.b);
      }
      for (const i of triangles) indices.push(offset + i);
      for (const ring of rings) for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length]; edgePoints.push(a[0], a[1], height(dem, ...a).z + 0.00025, b[0], b[1], height(dem, ...b).z + 0.00025);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('elevation', new THREE.Float32BufferAttribute(elevations, 1)); geo.setIndex(indices); geo.computeVertexNormals(); geo.computeBoundingSphere();
    if (edgeOnly) geo.dispose();
    else {
      const land = new THREE.Mesh(geo, material()); land.userData.adcode = adcode; land.userData.land = true; group.add(land);
    }
    const edgeGeo = new THREE.BufferGeometry(); edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePoints, 3));
    group.add(new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial({ color: detail ? '#e7c78b' : '#e5dfc5', transparent: true, opacity: detail ? 0.8 : 0.32, depthWrite: false })));
    if (detail && !edgeOnly) { lastTris = indices.length / 3; zMin = position.length ? Infinity : 0; zMax = 0; for (let i = 2; i < position.length; i += 3) { zMin = Math.min(zMin, position[i]); zMax = Math.max(zMax, position[i]); } }
    return group;
  }
  function buildProvince(adcode: string) {
    const p = source.get(adcode); if (!p) return;
    const previous = provinceGroups.get(adcode); if (previous) { national.remove(previous); disposeTree(previous); }
    const group = buildLand(p.coordinates, dems.get(adcode), false, adcode); group.userData.builtRelief = relief;
    provinceGroups.set(adcode, group); national.add(group);
    group.traverse((object) => {
      if (object instanceof THREE.Mesh) (object.material as THREE.MeshStandardMaterial).color.set(active ? '#819194' : '#ffffff');
      if (object instanceof THREE.LineSegments) (object.material as THREE.LineBasicMaterial).opacity = active ? 0.12 : 0.32;
    });
    const label = provinceLabels.get(adcode), center = centers.get(adcode); if (label && center) label.position.z = height(dems.get(adcode), ...center).z + 0.008;
  }
  const nationalBounds = new THREE.Box3();
  for (const p of provinces) {
    source.set(p.adcode, p); const center = project(...p.center); centers.set(p.adcode, center); buildProvince(p.adcode);
    const label = sprite(p.name.replace(/省|市|自治区|特别行政区/g, ''), '#d6dfce', mobile ? 56 : 64);
    label.position.set(...center, 0.008); provinceLabels.set(p.adcode, label); labels.add(label);
    for (const poly of polygonsOf(p.coordinates)) if (polygonArea(poly) > 0.002) { const b = bounds(poly); nationalBounds.expandByPoint(new THREE.Vector3(b.x0, b.y0, 0)); nationalBounds.expandByPoint(new THREE.Vector3(b.x1, b.y1, 0)); }
  }
  const countryCenter = nationalBounds.isEmpty() ? new THREE.Vector3() : nationalBounds.getCenter(new THREE.Vector3());
  function regionFrame() {
    const center = countryCenter.clone(), points: ScenePoint[] = [];
    if (active) {
      const all = polygonsOf(active.boundary).sort((a, b) => polygonArea(b) - polygonArea(a));
      // Keep substantial islands in the fit, without letting a remote tiny islet shrink the mainland.
      const polygons = all.filter((p) => polygonArea(p) >= polygonArea(all[0]) * 0.01);
      const bb = new THREE.Box3();
      for (const polygon of polygons) {
        const b = bounds(polygon);
        for (const [x, y] of polygon[0].map((p) => project(...p))) points.push([x, y, height(active.dem, x, y).z]);
        for (let y = 0; y <= 10; y++) for (let x = 0; x <= 10; x++) {
          const px = b.x0 + b.w * x / 10, py = b.y0 + b.h * y / 10;
          if (polygonContains(unproject(px, py), polygon)) points.push([px, py, height(active.dem, px, py).z]);
        }
      }
      for (const p of points) bb.expandByPoint(new THREE.Vector3(...p));
      if (!bb.isEmpty()) bb.getCenter(center);
    }
    if (!points.length && !nationalBounds.isEmpty()) {
      for (const x of [nationalBounds.min.x, nationalBounds.max.x]) for (const y of [nationalBounds.min.y, nationalBounds.max.y]) {
        points.push([x, y, 0], [x, y, 0.045]);
      }
    }
    const direction = viewMode === 'top' ? new THREE.Vector3(0, -0.018, 1).normalize() : new THREE.Vector3(0, -0.95, 1.12).normalize();
    const distance = fitPerspectiveDistance(points, center.toArray() as ScenePoint, direction.toArray() as ScenePoint, camera.aspect, camera.fov, mobile ? 1.26 : 1.18);
    framingDistance = distance;
    return { center, direction, distance };
  }
  function flyTo(center: THREE.Vector3, eye: THREE.Vector3, animated = true) {
    if (!animated || reducedMotion || !hasPose) { controls.target.copy(center); camera.position.copy(eye); controls.update(); hasPose = true; flight = null; }
    else flight = { from: controls.target.clone(), target: center, fromEye: camera.position.clone(), eye, start: performance.now() };
    kick();
  }
  function frame(animated = true) {
    const { center, direction, distance } = regionFrame();
    flyTo(center, center.clone().addScaledVector(direction, distance), animated);
  }
  function focusSpot(index: number) {
    const point = spotPoints[index]; if (!point || !active) return;
    focusIndex = index;
    const fromTop = viewMode === 'top';
    viewMode = 'oblique';
    const { distance } = regionFrame();
    const bbox = active.dem?.bbox;
    const southwest = bbox ? project(bbox[0], bbox[1]) : [0, 0];
    const northeast = bbox ? project(bbox[2], bbox[3]) : [0, 0];
    const cell = active.dem ? Math.max(Math.abs(northeast[0] - southwest[0]), Math.abs(northeast[1] - southwest[1])) / active.dem.n : 0;
    // A close view, bounded by the source grid's resolution; this is not street imagery.
    const closeDistance = Math.max(distance * 0.22, cell * 5, 0.008);
    const direction = camera.position.clone().sub(controls.target).normalize();
    if (direction.lengthSq() < 0.1 || fromTop) direction.set(0, -0.65, 0.76).normalize();
    flyTo(point.clone(), point.clone().addScaledVector(direction, Math.max(0.002, closeDistance)));
  }
  function waterAndSpots(region: ActiveRegion) {
    const polygons = polygonsOf(region.boundary), primary = [...polygons].sort((a, b) => polygonArea(b) - polygonArea(a))[0];
    const span = primary ? Math.max(bounds(primary).w, bounds(primary).h) : 0.2, inside = (q: LngLat) => polygons.some((p) => polygonContains(q, p));
    for (const river of region.rivers) {
      const lines = Array.isArray(river.coordinates[0]?.[0]) ? river.coordinates as number[][][] : [river.coordinates as number[][]];
      for (const line of lines) {
        let segment: THREE.Vector3[] = [];
        const flush = () => { if (segment.length > 1) activeGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(segment), new THREE.LineBasicMaterial({ color: '#5aabbc', transparent: true, opacity: 0.86, depthWrite: false }))); segment = []; };
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1], b = line[i]; if (!a?.every(Number.isFinite) || !b?.every(Number.isFinite)) { flush(); continue; }
          const steps = Math.max(1, Math.min(32, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.035)));
          for (let k = 0; k < steps; k++) {
            const t = k / steps, q: LngLat = [THREE.MathUtils.lerp(a[0], b[0], t), THREE.MathUtils.lerp(a[1], b[1], t)];
            if (!inside(q)) { flush(); continue; } const p = project(...q); segment.push(new THREE.Vector3(...p, height(region.dem, ...p).z + Math.min(0.0004, span / 800)));
          }
        } flush();
      }
    }
    for (const lake of region.lakes) for (const poly of polygonsOf(lake.coordinates)) {
      if (!poly[0]?.some((q) => inside(q))) continue;
      const shape = new THREE.Shape(poly[0].map((q) => new THREE.Vector2(...project(...q))));
      for (const hole of poly.slice(1)) shape.holes.push(new THREE.Path(hole.map((q) => new THREE.Vector2(...project(...q)))));
      const g = new THREE.ShapeGeometry(shape), a = g.getAttribute('position');
      for (let i = 0; i < a.count; i++) a.setZ(i, height(region.dem, a.getX(i), a.getY(i)).z + 0.0003);
      g.computeVertexNormals(); activeGroup.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#3f899d', roughness: 0.38, metalness: 0.08, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false })));
    }
    region.spots.forEach((spot, i) => {
      const p = project(...spot.location), h = height(region.dem, ...p).z;
      const pin = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshStandardMaterial({ color: spot.color, roughness: 0.45, emissive: spot.color, emissiveIntensity: 0.12, depthTest: false }));
      pin.position.set(...p, h); pin.userData.spotIndex = i; pin.renderOrder = 12;
      const label = sprite(spot.name, spot.color, mobile ? 98 : 112); label.userData.spotIndex = i; label.position.set(...p, h);
      activeGroup.add(pin, label); pins.push(pin); spotLabels.push(label); spotPoints.push(new THREE.Vector3(...p, h));
    });
  }
  function rebuildActive() {
    disposeTree(activeGroup); pins = []; spotLabels = []; spotPoints = []; lastTris = 0; zMin = 0; zMax = 0;
    selectedProvince = active ? [...source.keys()].find((code) => active!.adcode.slice(0, 2) === code.slice(0, 2)) ?? null : null;
    for (const [code, group] of provinceGroups) {
      group.visible = !(active && code === selectedProvince);
      group.traverse((object) => {
        if (object instanceof THREE.Mesh) (object.material as THREE.MeshStandardMaterial).color.set(active ? '#819194' : '#ffffff');
        if (object instanceof THREE.LineSegments) (object.material as THREE.LineBasicMaterial).opacity = active ? 0.12 : 0.32;
      });
    }
    backdrop.traverse((object) => { if (object instanceof THREE.Mesh) (object.material as THREE.MeshBasicMaterial).color.set(active ? '#354f59' : '#526469'); });
    if (active) {
      const parent = selectedProvince ? source.get(selectedProvince) : undefined;
      // A child boundary sits on one continuous province surface; overlapping coarse/fine meshes create false ridges.
      if (active.level !== 'province' && parent) activeGroup.add(buildLand(parent.coordinates, active.dem, true, parent.adcode));
      activeGroup.add(buildLand(active.boundary, active.dem, true, active.adcode, active.level !== 'province' && !!parent));
      activeGroup.position.z = 0; waterAndSpots(active);
    }
    else activeGroup.position.z = 0;
    if (hasPose) regionFrame();
    kick();
  }
  function layout() {
    const w = canvas.clientWidth || 1280, h = canvas.clientHeight || 720, boxes: number[][] = [];
    const fit = (label: THREE.Sprite, p: THREE.Vector3, width: number, priority = false) => {
      const unit = 2 * camera.position.distanceTo(p) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / h;
      const screen = p.clone().project(camera), x = (screen.x + 1) * w / 2, y = (1 - screen.y) * h / 2;
      const hh = width * (label.userData.ratio as number);
      label.scale.set(width * unit, hh * unit, 1); const b = [x - width / 2, y - hh / 2, x + width / 2, y + hh / 2];
      label.visible = labelsOn && screen.z >= -1 && screen.z <= 1 && x > 0 && x < w && y > 35 && y < h - 90 && (priority || !boxes.some((r) => b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1]));
      if (label.visible) boxes.push(b);
    };
    const distance = camera.position.distanceTo(controls.target);
    const allDistance = active ? framingDistance : distance;
    const near = active && distance < allDistance * 0.48;
    const nameBudget = mobile ? (near ? 9 : 4) : (near ? 18 : 8);
    let named = 0;
    const order = (active?.spots ?? []).map((_, i) => i).sort((a, b) => Number(b === focusIndex || b === hoverIndex) - Number(a === focusIndex || a === hoverIndex) || Number(active!.spots[b].classic) - Number(active!.spots[a].classic) || spotPoints[a].distanceToSquared(controls.target) - spotPoints[b].distanceToSquared(controls.target));
    for (const i of order) {
      const p = spotPoints[i], pin = pins[i], label = spotLabels[i], on = i === focusIndex || i === hoverIndex;
      const unit = 2 * camera.position.distanceTo(p) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / h;
      pin.scale.setScalar(unit * (on ? 5 : 3.4)); pin.position.z = p.z + unit * 3; label.position.set(p.x, p.y, p.z + unit * 18);
      if (on || named < nameBudget) { fit(label, label.position, label.userData.px as number, on); if (label.visible) named++; }
      else label.visible = false;
      (pin.material as THREE.MeshStandardMaterial).emissiveIntensity = on ? 0.65 : 0.12;
    }
    for (const [code, label] of provinceLabels) {
      fit(label, label.position, label.userData.px as number);
      if (active && code !== selectedProvince || active && active.level !== 'province') label.visible = false;
    }
  }
  function tick() {
    raf = 0; if (disposed) return;
    if (flight) { const t = Math.min(1, (performance.now() - flight.start) / 700), eased = 1 - (1 - t) ** 3; camera.position.lerpVectors(flight.fromEye, flight.eye, eased); controls.target.lerpVectors(flight.from, flight.target, eased); if (t === 1) flight = null; }
    const changed = controls.update();
    // Preserve depth precision at country scale while allowing close city/county views.
    const near = Math.max(0.00001, camera.position.distanceTo(controls.target) / 500);
    if (Math.abs(camera.near - near) > near * 0.05) { camera.near = near; camera.updateProjectionMatrix(); }
    layout(); renderer.render(scene, camera);
    if ((flight || changed || needsRender) && !raf) raf = requestAnimationFrame(tick);
    needsRender = false;
  }
  const onControlStart = () => { interaction += 1; flight = null; kick(); }; controls.addEventListener('start', onControlStart); controls.addEventListener('change', kick);
  const pointRay = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); pointer.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(pointer, camera); };
  const onDown = (e: PointerEvent) => { pointerDown = { x: e.clientX, y: e.clientY, button: e.button }; };
  const onUp = (e: PointerEvent) => {
    const start = pointerDown; pointerDown = null; if (!start || start.button !== 0 || Math.hypot(start.x - e.clientX, start.y - e.clientY) > 6) return;
    pointRay(e); const spot = ray.intersectObjects([...pins, ...spotLabels].filter((m) => m.visible), false)[0];
    if (spot) { opts.onSpotClick?.(spot.object.userData.spotIndex as number); return; }
    const hit = ray.intersectObjects([...national.children.filter((g) => g.visible), activeGroup], true).find((r) => r.object.userData.land);
    if (hit && hit.object.parent?.parent !== activeGroup) opts.onProvinceClick?.(hit.object.userData.adcode);
  };
  const onMove = (e: PointerEvent) => { if (pointerDown) return; pointRay(e); const hit = ray.intersectObjects(pins, false)[0], next = hit ? hit.object.userData.spotIndex as number : null; if (hoverIndex !== next) { hoverIndex = next; canvas.style.cursor = next !== null ? 'pointer' : 'grab'; kick(); } };
  const onCancel = () => { pointerDown = null; };
  canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointerup', onUp); canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointercancel', onCancel);
  const resize = () => { const w = canvas.clientWidth || 1280, h = canvas.clientHeight || 720; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); if (!hasPose) frame(false); else { regionFrame(); kick(); } };
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();
  const screenOf = (p: THREE.Vector3) => { const v = p.clone().project(camera), r = canvas.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; };
  return {
    screenOf(code) { const p = centers.get(code); return p ? screenOf(new THREE.Vector3(...p, height(dems.get(code), ...p).z)) : null; },
    spotScreenOf(index) { return spotPoints[index] ? screenOf(spotPoints[index]) : null; },
    stats() { return { provinces: source.size, activeChildren: activeGroup.children.length, rise: active ? 1 : 0, spots: pins.length, tris: lastTris, zMin, zMax, terrainLoaded: dems.size }; },
    interactionVersion() { return interaction; },
    setTerrain(code, dem) { if (disposed) return; dems.set(code, dem); buildProvince(code); if (active && code === selectedProvince) { provinceGroups.get(code)!.visible = false; if (!active.dem) { active.dem = dem; rebuildActive(); } } kick(); },
    setActive(region, options) {
      active = region; focusIndex = null; hoverIndex = null;
      // Loading another region must not continue an old flight or pull the camera out to China.
      flight = null;
      rebuildActive();
      if (options?.frame !== false) frame();
    },
    setRelief(value) {
      if (!Number.isFinite(value)) return;
      const next = THREE.MathUtils.clamp(value, 1, 40); if (relief === next) return;
      const oldZ = active ? height(active.dem, controls.target.x, controls.target.y).z : 0;
      relief = next; flight = null;
      // Overview meshes only change their vertical scale; do not recreate 34 province meshes per selection.
      for (const [code, group] of provinceGroups) {
        group.scale.z = relief / (group.userData.builtRelief as number);
        const label = provinceLabels.get(code), center = centers.get(code);
        if (label && center) label.position.z = height(dems.get(code), ...center).z + 0.008;
      }
      rebuildActive();
      const delta = active ? height(active.dem, controls.target.x, controls.target.y).z - oldZ : 0;
      controls.target.z += delta; camera.position.z += delta; controls.update(); kick();
    },
    setView(mode) { viewMode = mode; frame(); }, resetView() { viewMode = 'oblique'; frame(); },
    zoom(factor) { if (!Number.isFinite(factor) || factor <= 0) return; interaction += 1; flight = null; const offset = camera.position.clone().sub(controls.target); camera.position.copy(controls.target).add(offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance))); controls.update(); kick(); },
    setContours(on) { contours.value = on ? 1 : 0; kick(); }, setLabels(on) { labelsOn = on; kick(); },
    focusSpot,
    focusNearestSpot() {
      if (!spotPoints.length) return false;
      let index = focusIndex ?? hoverIndex;
      if (index === null) {
        let closest = Infinity;
        spotPoints.forEach((p, i) => { const screen = p.clone().project(camera); if (screen.z < -1 || screen.z > 1) return; const d = screen.x ** 2 + screen.y ** 2; if (d < closest) { closest = d; index = i; } });
      }
      if (index === null) index = 0;
      focusSpot(index); return true;
    },
    hoverSpot(index) { hoverIndex = index; kick(); },
    dispose() { disposed = true; cancelAnimationFrame(raf); ro.disconnect(); canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointerup', onUp); canvas.removeEventListener('pointermove', onMove); canvas.removeEventListener('pointercancel', onCancel); controls.removeEventListener('start', onControlStart); controls.removeEventListener('change', kick); controls.dispose(); disposeTree(national); disposeTree(activeGroup); disposeTree(labels); disposeTree(backdrop); meshCache.clear(); sea.geometry.dispose(); (sea.material as THREE.Material).dispose(); sunlight.shadow.dispose(); renderer.dispose(); },
  };
}
