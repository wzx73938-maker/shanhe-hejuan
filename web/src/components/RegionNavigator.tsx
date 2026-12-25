import { useEffect, useId, useRef, useState } from 'react';
import type { Region } from 'travel-map-shared';
import { api } from '../api/client';
import { useStore } from '../store/useStore';
import {
  goToNational, goToParentRegion, navigateToRegion, recenterCurrentRegion, replaceRegionChain,
} from '../store/regionNavigation';
import { navigationChildren } from '../store/regionNavigationCore';
import './region-navigation.css';

type RegionHit = Awaited<ReturnType<typeof api.search>>['items'][number];
const LEVEL_NAMES: Record<string, string> = {
  province: '省 / 自治区 / 直辖市', city: '城市', district: '区 / 县', town: '乡镇 / 街道',
};
const childrenCache = new Map<string, Promise<Region[]>>();
let provincesPromise: Promise<Region[]> | null = null;

function provinces(): Promise<Region[]> {
  if (!provincesPromise) {
    provincesPromise = api.getProvinces().then((r) => r.items.filter((p) => /^\d+$/.test(p.adcode)))
      .catch((error) => { provincesPromise = null; throw error; });
  }
  return provincesPromise;
}

function children(parent: Region): Promise<Region[]> {
  let pending = childrenCache.get(parent.adcode);
  if (!pending) {
    pending = api.getChildren(parent.adcode).then((r) => navigationChildren(parent, r))
      .catch((error) => { childrenCache.delete(parent.adcode); throw error; });
    childrenCache.set(parent.adcode, pending);
  }
  return pending;
}

/** A draft location picker: changing a province never forces a trip back through the map. */
export function RegionNavigator() {
  const regionChain = useStore((s) => s.regionChain);
  const current = regionChain.at(-1);
  const isNational = !current || current.level === 'country';
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Region[]>([]);
  const [columns, setColumns] = useState<Region[][]>([]);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<RegionHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const [error, setError] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const dialogId = useId();

  const close = () => { setOpen(false); triggerRef.current?.focus(); };

  useEffect(() => {
    if (!open) return;
    window.dispatchEvent(new CustomEvent('travelmap:mobile-tool', { detail: 'region' }));
    const dismiss = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', keyboard);
    searchRef.current?.focus();
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', keyboard);
    };
  }, [open]);

  useEffect(() => {
    const otherTool = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== 'region') setOpen(false);
    };
    window.addEventListener('travelmap:mobile-tool', otherTool);
    return () => window.removeEventListener('travelmap:mobile-tool', otherTool);
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    // Show cached columns immediately; every awaited result belongs to this exact draft.
    const run = async () => {
      const next: Region[][] = [await provinces()];
      for (const region of draft) {
        if (region.level === 'town' || region.level === 'village') break;
        const items = await children(region);
        if (items.length === 0) break;
        next.push(items);
      }
      if (!cancelled) setColumns(next);
    };
    run().catch((e: Error) => { if (!cancelled) setError(e.message || '地区列表加载失败，请重试'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, draft]);

  useEffect(() => {
    if (!open || !query.trim()) { setHits([]); setSearching(false); return; }
    let cancelled = false;
    setSearching(true);
    setHits([]);
    const timer = setTimeout(() => {
      api.search(query.trim()).then((r) => {
        if (!cancelled) setHits(r.items.filter((h) => h.kind !== 'attraction'));
      }).catch((e: Error) => { if (!cancelled) setError(e.message || '地区搜索失败'); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [open, query]);

  const toggle = () => {
    if (open) { close(); return; }
    setDraft(regionChain.filter((r) => r.level !== 'country'));
    setColumns([]);
    setQuery('');
    setHits([]);
    setError('');
    setOpen(true);
  };

  const selectResult = async (hit: RegionHit) => {
    setNavigating(true);
    setError('');
    try {
      if (await navigateToRegion(hit.target)) close();
    } catch (e) {
      setError(e instanceof Error ? e.message : '切换地区失败，请重试');
    } finally { setNavigating(false); }
  };

  return (
    <div className="region-navigation" ref={rootRef} data-open={open ? 'true' : 'false'}>
      <div className="region-nav-bar" role="group" aria-label="地区导航">
        <button ref={triggerRef} type="button" className="region-nav-trigger" onClick={toggle}
          aria-expanded={open} aria-controls={dialogId}>
          <span aria-hidden="true">⌖</span><span>切换地区</span>
          <span className="region-nav-current">{isNational ? '全国' : current.name}</span>
          <span aria-hidden="true">{open ? '▴' : '▾'}</span>
        </button>
        <button type="button" onClick={() => { goToParentRegion(); setOpen(false); }} disabled={isNational} title="返回上级地区" aria-label="返回上级地区">上级</button>
        <button type="button" onClick={() => { goToNational(); setOpen(false); }} disabled={isNational} title="查看全国">全国</button>
        <button type="button" onClick={() => { recenterCurrentRegion(); setOpen(false); }} title="重新居中当前地区" aria-label="重新居中当前地区">居中</button>
      </div>
      {open && (
        <section className="region-nav-popover" id={dialogId} role="dialog" aria-label="切换地区" aria-busy={navigating}>
          <div className="region-nav-heading"><strong>前往另一地区</strong><button type="button" onClick={close} aria-label="关闭地区选择">✕</button></div>
          <p className="region-nav-caption">直接搜索地区，或按省、市、区县和乡镇选择。</p>
          <label className="region-nav-search-label" htmlFor={`${dialogId}-search`}>搜索地区</label>
          <input ref={searchRef} id={`${dialogId}-search`} className="region-nav-search" value={query}
            placeholder="省 / 城市 / 区县 / 乡镇名称" onChange={(e) => { setQuery(e.target.value); setError(''); }} />
          {query.trim() ? (
            <div className="region-nav-results" aria-live="polite">
              {searching && <p className="region-nav-caption">正在搜索…</p>}
              {!searching && hits.length === 0 && <p className="region-nav-caption">未找到地区，可使用下方逐级选择。</p>}
              {hits.map((h) => <button type="button" key={`${h.kind}:${h.target}`} disabled={navigating}
                onClick={() => void selectResult(h)}><span>{h.name}</span><small>{h.parent || LEVEL_NAMES[h.kind]}</small></button>)}
            </div>
          ) : null}
          <div className="region-nav-selectors">
            {columns.map((items, index) => (
              <label key={`${index}:${draft[index - 1]?.adcode ?? 'national'}`}>
                <span>{index === 0 ? LEVEL_NAMES.province : LEVEL_NAMES[items[0]?.level] ?? '下级地区'}</span>
                <select value={draft[index]?.adcode ?? ''} disabled={navigating}
                  onChange={(e) => {
                    const selected = items.find((r) => r.adcode === e.target.value);
                    setColumns((previous) => previous.slice(0, index + 1));
                    setDraft([...draft.slice(0, index), ...(selected ? [selected] : [])]);
                  }}>
                  <option value="">{index === 0 ? '全国' : '不限 / 停留在上一级'}</option>
                  {items.map((r) => <option key={r.adcode} value={r.adcode}>{r.name}</option>)}
                </select>
              </label>
            ))}
          </div>
          {loading && <p className="region-nav-caption" role="status">正在加载下级地区…</p>}
          {error && <p className="region-nav-error" role="alert">{error}</p>}
          <div className="region-nav-selection">已选：{draft.length ? draft.map((r) => r.name).join(' › ') : '全国'}</div>
          <button type="button" className="region-nav-confirm" disabled={loading || navigating || columns.length === 0}
            onClick={() => { replaceRegionChain(draft); close(); }}>前往所选地区</button>
        </section>
      )}
    </div>
  );
}
