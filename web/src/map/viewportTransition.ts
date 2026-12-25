import type { Map as LeafletMap } from 'leaflet';

/** One region commit produces one interruptible movement from the current view. */
export function moveMapViewport(
  map: Pick<LeafletMap, 'stop' | 'getZoom' | 'getCenter' | 'project' | 'getSize' | 'panTo' | 'flyTo' | 'setView'>,
  center: [number, number],
  zoom: number,
  reducedMotion: boolean,
) {
  // A newer destination retargets from the visible position, not from an old endpoint.
  map.stop();
  const currentZoom = map.getZoom();
  const zoomDelta = Math.abs(currentZoom - zoom);
  const distance = map.project(center, currentZoom).distanceTo(map.project(map.getCenter(), currentZoom));
  if (zoomDelta < 0.01 && distance < 1) return;
  if (reducedMotion) {
    map.setView(center, zoom, { animate: false });
    return;
  }
  if (zoomDelta < 0.01) {
    map.panTo(center, { animate: true, duration: 0.35, easeLinearity: 0.3 });
    return;
  }
  const screens = distance / Math.max(1, map.getSize().x);
  const duration = Math.min(0.7, 0.42 + zoomDelta * 0.045 + Math.min(screens, 2) * 0.06);
  map.flyTo(center, zoom, { duration, easeLinearity: 0.3 });
}
