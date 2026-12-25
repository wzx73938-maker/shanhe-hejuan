import type { Region } from 'travel-map-shared';

/** Keep loading the committed region while a new location is resolving. Explicit focus wins its viewport. */
export function captureRegionRender(
  readState: () => { regionChain: Region[]; mapFocus: unknown | null },
  isLatestRender: () => boolean,
) {
  const chain = readState().regionChain;
  const stale = () => !isLatestRender() || readState().regionChain !== chain;
  return {
    stale,
    canAdjustViewport: () => !stale() && readState().mapFocus === null,
  };
}
