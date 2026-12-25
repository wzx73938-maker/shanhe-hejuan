import type { Region } from 'travel-map-shared';

export const NATIONAL_REGION: Region = {
  adcode: '100000', name: '全国', level: 'country', parentAdcode: '', center: [104.2, 35.9],
};

export const REGION_ZOOM: Record<Region['level'], number> = {
  country: 4, province: 7, city: 9, district: 11, town: 12.5, village: 14,
};

export interface RegionNavigationClient {
  getProvinces(): Promise<{ items: Region[] }>;
  getAncestors(adcode: string): Promise<{ chain: Region[] }>;
  getChildren(adcode: string): Promise<{ items: Region[]; pointOnly: boolean }>;
}

const MUNICIPALITIES = new Set(['110000', '120000', '310000', '500000']);

/** Some source files call municipality districts "city"; keep the displayed chain truthful. */
export function navigationChildren(parent: Region, response: { items: Region[]; pointOnly: boolean }): Region[] {
  return response.items.filter((r) => /^\d{2,12}$/.test(r.adcode)).map((r) => ({
    ...r,
    parentAdcode: parent.adcode,
    level: response.pointOnly ? 'town' : MUNICIPALITIES.has(parent.adcode) ? 'district' : r.level,
  }));
}

export function normalizeRegionChain(chain: Region[]): Region[] {
  const regions = chain.filter((r) => r.level !== 'country' && r.adcode !== '100000');
  return [NATIONAL_REGION, ...regions.map((r, i) => ({
    ...r,
    level: i > 0 && MUNICIPALITIES.has(regions[i - 1].adcode) ? 'district' : r.level,
    parentAdcode: i === 0 ? '100000' : regions[i - 1].adcode,
  }))];
}

/** Keep a late click from an old layer from turning a sibling into a descendant. */
export function childRegionChain(chain: Region[], region: Region): Region[] | null {
  const current = chain.at(-1);
  if (current?.adcode === region.adcode) return null;
  const parentAdcode = region.parentAdcode || current?.adcode || '100000';
  const parentIndex = chain.findIndex((r) => r.adcode === parentAdcode);
  if (parentIndex < 0 && parentAdcode !== '100000') return null;
  const parents = parentIndex >= 0 ? chain.slice(0, parentIndex + 1) : [NATIONAL_REGION];
  return [...parents, { ...region, parentAdcode }];
}

/** Recover exact hierarchy when an older ancestors endpoint returns only a partial chain. */
async function resolveFromChildren(adcode: string, client: RegionNavigationClient): Promise<Region[]> {
  let choices = (await client.getProvinces()).items;
  const chain: Region[] = [];
  const prefixLength: Record<Region['level'], number> = {
    country: 0, province: 2, city: 4, district: 6, town: 8, village: 10,
  };
  for (let depth = 0; depth < 5; depth++) {
    const node = choices.find((r) => r.adcode === adcode) ?? choices.find((r) => {
      const length = prefixLength[r.level];
      return length > 0 && adcode.length > length && adcode.startsWith(r.adcode.slice(0, length));
    });
    if (!node) break;
    chain.push(node);
    if (node.adcode === adcode) return chain;
    choices = navigationChildren(node, await client.getChildren(node.adcode));
  }
  throw new Error('未找到完整地区，请重新选择省、市或区县');
}

export async function resolveRegionChain(adcode: string, client: RegionNavigationClient): Promise<Region[]> {
  if (adcode === '100000') return [NATIONAL_REGION];
  if (!/^\d{2,12}$/.test(adcode)) throw new Error('地区编码无效');
  try {
    const { chain } = await client.getAncestors(adcode);
    if (chain.at(-1)?.adcode === adcode) return normalizeRegionChain(chain);
  } catch {
    // The picker can still resolve its hierarchy from the ordinary children endpoints.
  }
  return normalizeRegionChain(await resolveFromChildren(adcode, client));
}

/** Latest intent wins, including navigation that changes the store outside this controller. */
export function createRegionNavigation(
  client: RegionNavigationClient,
  store: { readChain(): Region[]; commit(chain: Region[]): void },
) {
  let revision = 0;
  return {
    replace(chain: Region[]) {
      revision++;
      store.commit(normalizeRegionChain(chain));
    },
    capture() {
      const request = revision;
      const chain = store.readChain();
      return () => request === revision && store.readChain() === chain;
    },
    async navigate(adcode: string): Promise<boolean> {
      const request = ++revision;
      const previous = store.readChain();
      try {
        const chain = await resolveRegionChain(adcode, client);
        if (request !== revision || store.readChain() !== previous) return false;
        store.commit(chain);
        return true;
      } catch (error) {
        if (request !== revision || store.readChain() !== previous) return false;
        throw error;
      }
    },
  };
}
