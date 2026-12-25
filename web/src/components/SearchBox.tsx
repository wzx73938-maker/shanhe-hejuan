import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { dispatch } from '../store/useStore';
import { captureRegionNavigation, navigateToRegion } from '../store/regionNavigation';

/** 全局搜索框：与地区导航共用导航流程，导航成功后再打开景点详情。 */

interface SearchItem {
  kind: 'province' | 'city' | 'district' | 'town' | 'attraction' | 'culture';
  name: string;
  target: string;
  center: [number, number];
  type?: string;
  parent?: string;
}

const KIND_LABEL: Record<SearchItem['kind'], string> = {
  province: '省份',
  city: '市',
  district: '区县',
  town: '乡镇',
  attraction: '景点',
  culture: '文化主题',
};

export function SearchBox() {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<SearchItem[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  /** 本轮搜索是否请求失败（与"无匹配"区分开） */
  const [failed, setFailed] = useState(false);
  const [selectionError, setSelectionError] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const searchRequestRef = useRef(0);
  const selectionRequestRef = useRef(0);
  const selectedQueryRef = useRef<string | null>(null);
  const allowDropdownRef = useRef(false);
  /** 即使文本没变（例如选中结果后又输入完全相同的关键词），也要能重新触发一次搜索 */
  const [searchNonce, setSearchNonce] = useState(0);

  const dismissDropdown = () => {
    allowDropdownRef.current = false;
    setOpen(false);
  };

  const updateQuery = (value: string) => {
    // 立即作废旧响应，不等下一次 effect 执行，清空和快速输入也适用。
    searchRequestRef.current++;
    selectionRequestRef.current++;
    selectedQueryRef.current = null;
    allowDropdownRef.current = true;
    setQ(value);
    // q 不变时 useEffect([q]) 不会重跑，下拉会一直停在 0 项；
    // 递增序号强制再搜一次，选中结果回填走的是 setQ(item.name)，不受影响。
    setSearchNonce((n) => n + 1);
    setItems([]);
    setActive(-1);
    setFailed(false);
    setSelectionError('');
    setOpen(false);
  };

  // 防抖搜索
  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const request = ++searchRequestRef.current;
    let cancelled = false;
    const query = q.trim();
    // 选择结果后回填名称只更新输入框，不启动第二轮搜索。
    if (!query || query === selectedQueryRef.current) {
      setItems([]);
      setFailed(false);
      setOpen(false);
      return;
    }
    timerRef.current = setTimeout(() => {
      // 地区/景点搜索与文化主题搜索并行：文化结果置顶，点击直接打开文化路线
      const cultureReq = fetch('/api/culture/topics?q=' + encodeURIComponent(query))
        .then((res) => (res.ok ? res.json() : { items: [] }))
        .catch(() => ({ items: [] as unknown[] }));
      Promise.all([api.search(query), cultureReq])
        .then(([r, c]) => {
          if (cancelled || request !== searchRequestRef.current) return;
          const culture: SearchItem[] = ((c.items ?? []) as {
            name: string;
            routeId?: string | null;
            category?: string;
          }[])
            .slice(0, 5)
            .map((t) => ({
              kind: 'culture' as const,
              name: t.name,
              target: t.routeId ?? '',
              center: [0, 0] as [number, number],
              parent: t.category,
            }));
          setItems([...culture, ...r.items]);
          setFailed(false);
          setOpen(allowDropdownRef.current);
          setActive(culture.length + r.items.length > 0 ? 0 : -1);
        })
        .catch(() => {
          if (cancelled || request !== searchRequestRef.current) return;
          // 失败时保持下拉打开并显示原因：静默关闭会让用户以为"没有结果"
          setItems([]);
          setFailed(true);
          setOpen(allowDropdownRef.current);
          setActive(-1);
        });
    }, 250);
    return () => {
      cancelled = true;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [q, searchNonce]);

  useEffect(() => () => {
    selectionRequestRef.current++;
  }, []);

  // 点击外部关闭
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        allowDropdownRef.current = false;
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const choose = async (item: SearchItem) => {
    const request = ++selectionRequestRef.current;
    const stillCurrent = captureRegionNavigation();
    let navigationStarted = false;
    searchRequestRef.current++;
    if (timerRef.current) clearTimeout(timerRef.current);
    selectedQueryRef.current = item.name.trim();
    dismissDropdown();
    setQ(item.name);
    setItems([]);
    setActive(-1);
    setFailed(false);
    setSelectionError('');
    try {
      if (item.kind === 'culture') {
        if (!item.target) {
          setSelectionError(`「${item.name}」的内容仍在核实中，暂未开放`);
          return;
        }
        dispatch({ type: 'SET_CULTURE_OPEN', open: true });
        dispatch({ type: 'SET_CULTURE', id: item.target });
        return;
      }
      if (item.kind === 'attraction') {
        const a = await api.getAttraction(item.target);
        if (request !== selectionRequestRef.current || !stillCurrent()) return;
        const path = a.regionPath ?? [];
        const leafAdcode =
          [...path].reverse().find((code) => /^\d{6}$/.test(code) && !/^\d{2}0000$/.test(code) && !/^\d{4}00$/.test(code)) ??
          a.regionAdcode;
        navigationStarted = true;
        if (!(await navigateToRegion(leafAdcode)) || request !== selectionRequestRef.current) return;
        if (window.matchMedia('(max-width: 768px)').matches) {
          window.dispatchEvent(new CustomEvent('travelmap:mobile-tool', { detail: 'detail' }));
          dispatch({ type: 'SET_MEASURE_MODE', on: false });
        }
        dispatch({ type: 'SELECT_ATTRACTION', attraction: a });
        dispatch({ type: 'MAP_FOCUS', center: a.location, zoom: 12 });
      } else {
        navigationStarted = true;
        await navigateToRegion(item.target);
      }
    } catch (error) {
      // navigateToRegion suppresses superseded failures itself. Its own new
      // revision deliberately invalidates the pre-detail capture.
      if (request !== selectionRequestRef.current || (!navigationStarted && !stillCurrent())) return;
      setSelectionError(error instanceof Error ? error.message : '地点加载失败，请重试');
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      dismissDropdown();
      setSelectionError('');
      return;
    }
    if (!open || items.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      void choose(items[active]);
    }
  };

  return (
    <div className="search-box" ref={boxRef}>
      <span className="search-icon">🔍</span>
      <input
        className="search-input"
        placeholder="搜索景点 / 城市 / 乡镇…"
        value={q}
        onChange={(e) => updateQuery(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={() => {
          allowDropdownRef.current = true;
          // 从下拉里选中过结果后，输入框保留地名但结果已清空。用户再次点进来时
          // 应能重新看到结果，而不是对着一个"死"输入框。choose() 不会主动聚焦
          // input，所以这里不会破坏"选中结果后收起下拉"的原有行为。
          if (items.length > 0 || failed) {
            setOpen(true);
          } else if (q.trim() && selectedQueryRef.current !== null) {
            selectedQueryRef.current = null;
            setSearchNonce((n) => n + 1);
          }
        }}
        aria-label="搜索景点 / 城市 / 乡镇"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-controls="search-results"
        role="combobox"
      />
      {q && (
        <button className="search-clear" onClick={() => updateQuery('')} aria-label="清除搜索">
          ✕
        </button>
      )}

      {open && (items.length > 0 || q.trim()) && (
        <div className="search-dropdown" id="search-results" role="listbox">
          {items.map((it, i) => (
            <div
              key={`${it.kind}:${it.target}`}
              className={`search-item${i === active ? ' active' : ''}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                void choose(it);
              }}
              onMouseEnter={() => setActive(i)}
            >
              <span className="search-item-name">{it.name}</span>
              <span className="search-item-meta">
                {KIND_LABEL[it.kind]}
                {it.parent ? ` · ${it.parent}` : ''}
              </span>
            </div>
          ))}
          {/* 无匹配也要给明确回执：空下拉会被用户当成"搜索没生效" */}
          {items.length === 0 && (
            <div className="search-item search-item-empty">
              {failed ? '搜索失败，请检查网络后重试' : `未找到与「${q.trim()}」匹配的地点`}
            </div>
          )}
        </div>
      )}
      {selectionError && (
        <div className="search-dropdown" role="alert">
          <div className="search-item search-item-empty">{selectionError}</div>
        </div>
      )}
    </div>
  );
}
