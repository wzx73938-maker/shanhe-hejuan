import type { TripPlanItem } from 'travel-map-shared';
import { api } from '../api/client';
import { buildTripRoute, tripRouteSignature, type TripRouteMode, type TripRouteState } from '../map/tripRoute';
import { getPersisted, subscribePersisted } from './persist';
import { dispatch, getState } from './useStore';

let generation = 0;
let activeController: AbortController | null = null;

function emptyState(error: string | null = null): TripRouteState {
  return { status: error ? 'error' : 'idle', plan: null, error,
    progress: { completed: 0, total: 0 }, signature: null, focusSeq: getState().tripRoute.focusSeq };
}

export function clearTripRoute(): void {
  generation++;
  activeController?.abort();
  activeController = null;
  dispatch({ type: 'SET_TRIP_ROUTE', state: emptyState() });
}

export function cancelTripRoute(): void { clearTripRoute(); }

export function focusTripRoute(): void {
  const route = getState().tripRoute;
  if (!route.plan || route.status !== 'ready') return;
  if (getState().show3D) dispatch({ type: 'SET_SHOW_3D', on: false });
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('travelmap:trip-route-focus'));
  dispatch({ type: 'MAP_FIT_BOUNDS', bounds: route.plan.bounds });
}

/** Requests are committed atomically and only while the same ordered trip is still selected. */
export async function generateTripRoute(trip: readonly TripPlanItem[], mode: TripRouteMode): Promise<void> {
  const signature = tripRouteSignature(trip);
  // A queued click from an obsolete render must not replace the current route with a stuck loading state.
  if (signature !== tripRouteSignature(getPersisted().trip)) return;
  const request = ++generation;
  activeController?.abort();
  const controller = new AbortController();
  activeController = controller;
  const current = () => request === generation && !controller.signal.aborted &&
    signature === tripRouteSignature(getPersisted().trip);
  dispatch({ type: 'SET_SHOW_3D', on: false });
  dispatch({ type: 'SET_MEASURE_MODE', on: false });
  dispatch({ type: 'SET_ROUTE_RESULT', result: null });
  dispatch({ type: 'SET_TRIP_ROUTE', state: { ...emptyState(), status: 'loading', signature,
    progress: { completed: 0, total: Math.max(0, trip.length - 1) } } });
  try {
    const plan = await buildTripRoute(trip, mode, api.route, {
      signal: controller.signal,
      onProgress: (completed, total) => {
        if (!current()) return;
        dispatch({ type: 'SET_TRIP_ROUTE', state: { ...getState().tripRoute, progress: { completed, total } } });
      },
    });
    if (!current()) return;
    dispatch({ type: 'SET_TRIP_ROUTE', state: { ...getState().tripRoute, status: 'ready', plan, error: null } });
    focusTripRoute();
  } catch (error) {
    if (!current()) return;
    dispatch({ type: 'SET_TRIP_ROUTE', state: { ...emptyState(), status: 'error', signature,
      error: error instanceof Error ? error.message : '路线生成失败，请稍后重试' } });
  } finally {
    if (activeController === controller) activeController = null;
  }
}

// Stops can also change through detail cards/imports while the trip panel is closed.
const unsubscribe = subscribePersisted(() => {
  const route = getState().tripRoute;
  if (route.signature === null || route.signature === tripRouteSignature(getPersisted().trip)) return;
  generation++;
  activeController?.abort();
  activeController = null;
  dispatch({ type: 'SET_TRIP_ROUTE', state: emptyState('行程地点或顺序已变更，请重新生成地图路线') });
});

if (import.meta.hot) import.meta.hot.dispose(() => {
  generation++;
  activeController?.abort();
  unsubscribe();
});
