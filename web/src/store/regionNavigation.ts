import type { Region } from 'travel-map-shared';
import { api } from '../api/client';
import { dispatch, getState } from './useStore';
import { childRegionChain, createRegionNavigation, NATIONAL_REGION, REGION_ZOOM } from './regionNavigationCore';

const navigation = createRegionNavigation(api, {
  readChain: () => getState().regionChain,
  commit: (chain) => dispatch({ type: 'SET_REGION_CHAIN', chain }),
});

export const navigateToRegion = navigation.navigate;
export const replaceRegionChain = navigation.replace;
/** Capture before starting a panel request; commit its response only when this remains true. */
export const captureRegionNavigation = navigation.capture;

export function goToNational(): void {
  navigation.replace([NATIONAL_REGION]);
}

export function goToParentRegion(): void {
  const chain = getState().regionChain;
  navigation.replace(chain.length > 1 ? chain.slice(0, -1) : [NATIONAL_REGION]);
}

export function enterChildRegion(region: Region): boolean {
  const chain = childRegionChain(getState().regionChain, region);
  if (!chain) return false;
  navigation.replace(chain);
  return true;
}

export function recenterCurrentRegion(): void {
  const region = getState().regionChain.at(-1) ?? NATIONAL_REGION;
  dispatch({ type: 'MAP_FOCUS', center: region.center, zoom: REGION_ZOOM[region.level] });
}
