import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { dispatch, getState, useStore } from '../store/useStore';
import { UNION_DEFAULT_TAG } from '../data/unionNarrative';
import { CultureCover } from './CultureCover';
import { PanelResizer, usePanelResize } from './PanelResizer';
import { PanelDragHandle } from './PanelDrag';
import '../styles/culture-board.css';
import '../styles/fusion.css';

interface CultureTopic {
  seq: number;
  id: string;
  name: string;
  category: string;
  tagline: string;
  keyPlaces: string[];
  detailStatus: string;
  /** 同名文化路线的 id；总目 id（c001）与路线 id（mazu-strait）不是一套，跳转必须用它 */
  routeId?: string | null;
}

interface CultureNode {
  seq: number;
  spotName: string;
  spotId: string | null;
  place: string;
  lnglat: [number, number] | null;
  era: string;
  role: string;
  change: string;
  sourceUrls: string[];
  needsNewSpot?: boolean;
}

interface CultureRoute {
  id: string;
  name: string;
  category: string;
  subcategory: string;
  tagline: string;
  summary: string;
  timeline: { period: string; year: string; event: string; place: string }[];
  logic: string;
  nodes: CultureNode[];
  fusionPoints: string[];
  hmtLink: string | null;
  sourceUrls: string[];
  confidence: 'high' | 'medium';
  notes?: string;
  folklore?: Folklore | null;
  verifiedAnchor?: VerifiedAnchor | null;
  fusion?: Fusion | null;
}

interface Fusion {
  routeId: string;
  fusionBridge: string;
  fusionNarrative: string;
  fusionAtSpots: { spotName: string; text: string }[];
}

interface Folklore {
  routeId: string;
  routeName: string;
  category: string;
  status: 'written' | 'pending' | 'missing';
  text: string | null;
  title?: string;
  region?: string;
  relatedSpot?: string | null;
  nature?: string;
  caveat?: string;
  note?: string;
}

interface VerifiedAnchor {
  routeId: string;
  routeName: string;
  confidence: string;
  verifiedFacts: string[];
  caveats?: string[];
  legendLayer?: string[];
  sourceUrls: string[];
  sourceNotes?: string;
  verifiedAt?: string;
}

interface CultureRouteBrief {
  id: string;
  name: string;
  category: string;
  subcategory: string;
  tagline: string;
  confidence: 'high' | 'medium';
  nodeCount: number;
  timelineCount: number;
  needsNewSpot: boolean;
  hasFolklore?: boolean;
  verified?: boolean;
}

interface CultureSummary {
  topics: number;
  categories: string[];
  routes: number;
  nodes: number;
  verified: number;
  pendingTopics: number;
}

const routeCache = new Map<string, CultureRoute>();
let topicCache: CultureTopic[] | null = null;

async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return (await res.json()) as T;
}

/** 顶栏唯一的文化入口 */
export function CultureBoardEntry() {
  const open = useStore((s) => s.cultureOpen);
  return (
    <button
      className="btn-plain"
      onClick={() => dispatch({ type: 'SET_CULTURE_OPEN', open: !open })}
      aria-pressed={open}
      title="按文化脉络浏览景点：发展时间线、传播路径与在地变迁"
    >
      🌏 文化地图
    </button>
  );
}

export function CultureBoard() {
  const open = useStore((s) => s.cultureOpen);
  const selectedId = useStore((s) => s.selectedCultureId);
  const selectedAttraction = useStore((s) => s.selectedAttraction);
  /** 外部入口（顶栏搜索 / 景点详情）每请求一次就自增，用来把抽屉从收起态拉到展开态 */
  const requestSeq = useStore((s) => s.cultureRequestSeq);
  const [panelOpen, setPanelOpen] = useState(false);
  const [topics, setTopics] = useState<CultureTopic[]>(topicCache ?? []);
  const [summary, setSummary] = useState<CultureSummary | null>(null);
  const [routes, setRoutes] = useState<CultureRouteBrief[]>([]);
  const [route, setRoute] = useState<CultureRoute | null>(null);
  const [tab, setTab] = useState<'routes' | 'all'>('routes');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('全部');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [jumping, setJumping] = useState('');

  useEffect(() => {
    if (!open) {
      setPanelOpen(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setError('');
    Promise.all([
      topicCache && topicCache.every((t) => 'routeId' in t)
        ? Promise.resolve({ items: topicCache })
        : fetchJson<{ items: CultureTopic[] }>('/api/culture/topics'),
      fetchJson<CultureSummary>('/api/culture/summary'),
      fetchJson<{ items: CultureRouteBrief[] }>('/api/culture/routes?brief=1'),
    ])
      .then(([t, s, r]) => {
        if (!alive) return;
        topicCache = t.items;
        setTopics(t.items);
        setSummary(s);
        setRoutes(r.items);
      })
      .catch((e: unknown) => {
        if (alive) setError('文化数据加载失败：' + String(e));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    if (!selectedId) {
      setRoute(null);
      return;
    }
    const cached = routeCache.get(selectedId);
    if (cached) {
      setRoute(cached);
      return;
    }
    let alive = true;
    fetchJson<CultureRoute>('/api/culture/routes/' + encodeURIComponent(selectedId))
      .then((r) => {
        routeCache.set(r.id, r);
        if (alive) setRoute(r);
      })
      .catch(() => {
        // 旧 id（例如数据重新合并过）自动清理，避免一直卡在错误态
        routeCache.delete(selectedId);
        if (alive) {
          dispatch({ type: 'SET_CULTURE', id: null });
          setError('该路线内容已更新，已为你返回列表');
        }
      });
    return () => {
      alive = false;
    };
  }, [selectedId]);

  /**
   * 展开态自愈：
   * 1) 抽屉刚被打开时，直接展开到可读高度（点「🌏 文化地图」不该只看到一条标题栏）；
   * 2) 顶栏搜索、景点详情点「查看完整路线」等外部入口，会把 requestSeq 加一，
   *    即使原来被手动收起过，也要重新展开到目标路线。
   * 用户自己点「收起」不会触发本 effect（open 与 requestSeq 都没变），收起状态得以保留。
   */
  useEffect(() => {
    if (open) setPanelOpen(true);
  }, [open, requestSeq]);

  // 列表就绪后校验当前 selectedId 是否仍存在，不存在则清空（自愈）
  useEffect(() => {
    if (!open || !selectedId || routes.length === 0) return;
    if (!routes.some((r) => r.id === selectedId)) {
      dispatch({ type: 'SET_CULTURE', id: null });
    }
  }, [open, selectedId, routes]);

  const categories = useMemo(() => ['全部', ...(summary?.categories ?? [])], [summary]);

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return topics.filter((t) => {
      if (category !== '全部' && t.category !== category) return false;
      if (!kw) return true;
      return (
        t.name.toLowerCase().includes(kw) ||
        t.tagline.toLowerCase().includes(kw) ||
        t.keyPlaces.some((p) => p.toLowerCase().includes(kw))
      );
    });
  }, [topics, q, category]);

  /**
   * 点路线节点：先按景点所属行政区切换区域链（跨省也能跳），等区域渲染完成再定位。
   * 只 focus 不切区，新省的 marker 根本没渲染，看起来就会"位置不对"。
   */
  const goNode = useCallback(async (n: CultureNode) => {
    if (!n.spotId) return;
    let detail;
    try {
      detail = await api.getAttraction(n.spotId);
    } catch {
      if (n.lnglat) dispatch({ type: 'MAP_FOCUS', center: n.lnglat, zoom: 11 });
      return;
    }
    // 只定位到「市」：regionPath 形如 [省, 市, 区县]，取第二级；直辖市退化为省/区
    const path = detail.regionPath ?? [];
    const target = (path.length >= 2 ? path[1] : path[0]) ?? detail.regionAdcode;
    const chain = getState().regionChain;
    const currentTop = chain[chain.length - 1]?.adcode;
    if (target && target !== currentTop) {
      setJumping(detail.name);
      window.location.hash = '#/region/' + target;
      const started = Date.now();
      while (Date.now() - started < 6000) {
        const next = getState().regionChain;
        if (next[next.length - 1]?.adcode === target) break;
        await new Promise((r) => setTimeout(r, 120));
      }
      await new Promise((r) => setTimeout(r, 420));
      setJumping('');
    }
    const loc = n.lnglat ?? detail.location ?? null;
    if (loc) dispatch({ type: 'MAP_FOCUS', center: loc, zoom: 10 });
    dispatch({ type: 'SELECT_ATTRACTION', attraction: detail });
  }, []);

  const rz = usePanelResize({ selector: '.culture-board' });

  if (!open) return null;

  const collapsed = !panelOpen;
  const tall = rz.height !== null && rz.height > window.innerHeight * 0.62;

  return (
    <aside
      className="culture-board"
      data-collapsed={collapsed ? '1' : '0'}
      data-detail={selectedAttraction ? '1' : '0'}
      data-view={route ? 'route' : tab}
      data-tall={tall && !collapsed ? '1' : '0'}
      data-panel-size={rz.size}
      data-panel-dragging={rz.dragging ? '1' : '0'}
      style={!collapsed ? rz.style : undefined}
      aria-label="文化地图"
    >
      {!collapsed && <PanelResizer {...rz.resizerProps} />}
            {!collapsed && <PanelDragHandle id="culture-board" handle=".culture-head" label="文化地图" />}
      <header className="culture-head">
        <div className="culture-title">
          <strong>文化地图</strong>
          {summary && (
            <span className="culture-meta">
              {summary.topics} 主题 · {summary.routes} 条路线 · {summary.nodes} 个节点
            </span>
          )}
          {jumping && <span className="culture-jump">前往「{jumping}」所在地区…</span>}
        </div>
        <div className="culture-head-actions">
          <button
            className="culture-ghost union-entry"
            onClick={() => {
              dispatch({ type: 'CLEAR_TAGS' });
              dispatch({ type: 'TOGGLE_TAG', tag: UNION_DEFAULT_TAG });
              window.dispatchEvent(new CustomEvent('travelmap:union-toggle'));
            }}
            title="两岸暨港澳同源文化对照"
          >
            同源对照
          </button>
          <button className="culture-ghost" onClick={() => setPanelOpen((v) => !v)} aria-expanded={!collapsed}>
            {collapsed ? '展开 ▲' : '收起 ▼'}
          </button>
          <button
            className="culture-close"
            onClick={() => dispatch({ type: 'SET_CULTURE_OPEN', open: false })}
            aria-label="关闭文化地图"
          >
            ×
          </button>
        </div>
      </header>

      {!collapsed && (
        <>
          {error && <p className="culture-error">{error}</p>}
          {loading && <p className="culture-hint">正在加载文化主题…</p>}

          {route ? (
            <RouteView route={route} onBack={() => dispatch({ type: 'SET_CULTURE', id: null })} onNode={goNode} />
          ) : (
            <>
              <div className="culture-tabs" role="tablist">
                <button
                  role="tab"
                  aria-selected={tab === 'routes'}
                  className={tab === 'routes' ? 'on' : ''}
                  onClick={() => setTab('routes')}
                >
                  经典路线 {routes.length}
                </button>
                <button
                  role="tab"
                  aria-selected={tab === 'all'}
                  className={tab === 'all' ? 'on' : ''}
                  onClick={() => setTab('all')}
                >
                  全部主题 {topics.length}
                </button>
              </div>

              {tab === 'routes' ? (
                <div className="culture-list">
                  {routes.map((r, index) => (
                    <button
                      key={r.id}
                      className="culture-card"
                      onClick={() => dispatch({ type: 'SET_CULTURE', id: r.id })}
                    >
                      <CultureCover routeId={r.id} priority={index < 4} />
                      <span className="culture-card-body">
                        <span className="culture-card-top">
                          <em>{r.category}</em>
                          {/* 这里不再逐条标「来源待补」：136/140 张卡片同时挂橙色告警，
                              整列会刷成一片警告色，把「几站、几个阶段、讲什么」这些
                              用户真正要读的信息压下去；核验口径放在详情页的
                              「史实核验」区块里完整交代，列表只标已经核过的那几条。 */}
                          {r.verified && <i className="ok">来源已核</i>}
                        </span>
                        <strong>{r.name}</strong>
                        <span className="culture-card-sub">{r.tagline}</span>
                        <span className="culture-card-foot">
                          {r.nodeCount} 个景点 · {r.timelineCount} 个时间阶段
                          {r.verified && <em className="badge-verified">✓ 史实已核</em>}
                          {r.hasFolklore && <em className="badge-folklore">◇ 民间传说</em>}
                        </span>
                      </span>
                    </button>
                  ))}
                  <p className="culture-hint">
                    点开路线按文化发展顺序浏览；点景点会先跳到它所在的省/市，再定位并打开详情。
                    「✓ 史实已核」表示该路线已逐条比对权威来源；时间线中的「约」「相传」
                    表示学界或民间存在异文，未作为已核史实引用。
                  </p>
                </div>
              ) : (
                <div className="culture-list">
                  <input
                    className="culture-search"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="搜索文化：妈祖、客家、大运河、书院…"
                    aria-label="搜索文化主题"
                  />
                  <div className="culture-cats">
                    {categories.map((c) => (
                      <button key={c} className={c === category ? 'chip on' : 'chip'} onClick={() => setCategory(c)}>
                        {c}
                      </button>
                    ))}
                  </div>
                  {filtered.length === 0 && <p className="culture-hint">没有匹配的文化主题。</p>}
                  <div className="culture-all-grid">
                    {filtered.map((t) => {
                      // 有同名路线才可点；跳转必须用 routeId，不能用总目 id
                      const ready = Boolean(t.routeId);
                      return (
                        <button
                          key={t.id}
                          className={ready ? 'culture-row ready' : 'culture-row'}
                          disabled={!ready}
                          onClick={() => {
                            if (t.routeId) dispatch({ type: 'SET_CULTURE', id: t.routeId });
                          }}
                          title={ready ? '查看完整文化路线' : '该主题的内容仍在核实中'}
                        >
                          <CultureCover routeId={t.routeId} />
                          <span className="culture-row-body">
                            <span className="culture-row-category">{t.category}</span>
                            <span className="culture-row-name">{t.name}</span>
                            <span className="culture-row-tag">{t.tagline}</span>
                            {!ready && <span className="culture-row-state">筹备中</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}
    </aside>
  );
}

function RouteView({
  route,
  onBack,
  onNode,
}: {
  route: CultureRoute;
  onBack: () => void;
  onNode: (n: CultureNode) => void;
}) {
  return (
    <div className="culture-route">
      <div className="culture-route-bar">
        <button className="culture-back" onClick={onBack}>
          ← 路线列表
        </button>
        <div className="culture-route-head">
          <em>{route.category}</em>
          <h3>{route.name}</h3>
          <p>{route.tagline}</p>
        </div>
        <span className={route.confidence === 'high' ? 'cip-ok' : 'cip-warn'}>
          {route.confidence === 'high' ? '来源已核' : '来源待补'}
        </span>
        <a
          className="culture-save-poster"
          href={'/media/culture-covers/posters/' + encodeURIComponent(route.id) + '.webp'}
          download={route.name + '-文化地图宣传图.webp'}
        >
          保存宣传图
        </a>
      </div>

      <div className="culture-scroll">
        <figure className="culture-route-visual">
          <CultureCover routeId={route.id} priority />
          <figcaption>主题宣传封面 · 沿线景点实景拼图</figcaption>
        </figure>
        <details className="culture-block" open>
          <summary>这条路线的来龙去脉</summary>
          <p>{route.summary}</p>
          <p className="culture-logic">{route.logic}</p>
        </details>

        {/* 「融·合」主题锚点：整行独立成块，与左侧封面形成节奏转折。
            数据尚未合并时 fusion 为 null，整块自动隐藏，不影响原布局。 */}
        {route.fusion && (
          <section className="fusion-block" aria-label="融合解读">
            <div className="fusion-eyebrow">融 · 合 / FUSION</div>
            <div className="fusion-main">
              <p className="fusion-bridge">{route.fusion.fusionBridge}</p>
              <p className="fusion-text">{route.fusion.fusionNarrative}</p>
            </div>
            {route.fusion.fusionAtSpots.length > 0 && (
              <div className="fusion-spots">
                {route.fusion.fusionAtSpots.map((s) => (
                  <div className="fusion-spot" key={s.spotName}>
                    <strong>{s.spotName}</strong>
                    <p>{s.text}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        <details className="culture-block folklore-block" open={Boolean(route.folklore?.text)}>
          <summary>民间故事与传说（非史实记载）</summary>
          {route.folklore?.text ? (
            <div className="folklore-body">
              <div className="folklore-head">
                <strong>{route.folklore.title}</strong>
                <span className="folklore-tag">{route.folklore.nature ?? '民间传说'}</span>
              </div>
              {route.folklore.region && <div className="folklore-region">流传地域：{route.folklore.region}</div>}
              <p className="folklore-text">{route.folklore.text}</p>
              {route.folklore.relatedSpot && (
                <div className="folklore-spot">关联景点：{route.folklore.relatedSpot}</div>
              )}
              <p className="folklore-caveat">⚠ {route.folklore.caveat}</p>
            </div>
          ) : (
            <div className="folklore-empty">
              {route.folklore?.title && <strong>{route.folklore.title}</strong>}
              <p className="culture-hint">
                {route.folklore?.note ?? '该主题暂无可确信的民间叙事。为避免编造，此栏留空。'}
              </p>
            </div>
          )}
        </details>

        <details className="culture-block verify-block">
          <summary>{route.verifiedAnchor ? `史实核验（${route.verifiedAnchor.verifiedFacts.length} 条已核事实）` : '史实核验 · 来源待补'}</summary>
          {route.verifiedAnchor ? (
            <div className="verify-body">
              <p className="verify-note">
                以下事实经权威来源逐条比对核实（{route.verifiedAnchor.verifiedAt}）；
                民间故事与时间线中的传说层已与之分开呈现。
              </p>
              <ul className="verify-facts">
                {route.verifiedAnchor.verifiedFacts.map((f, i) => <li key={i}>{f}</li>)}
              </ul>
              {(route.verifiedAnchor.caveats?.length ?? 0) > 0 && (
                <div className="verify-caveats">
                  <b>需要说明：</b>
                  {route.verifiedAnchor.caveats!.map((c, i) => <p key={i}>{c}</p>)}
                </div>
              )}
              <div className="verify-sources">
                来源：{route.verifiedAnchor.sourceUrls.map((u, i) => (
                  <a key={i} href={u} target="_blank" rel="noopener noreferrer">[{i + 1}]</a>
                ))}
              </div>
            </div>
          ) : (
            <p className="culture-hint">
              该路线的来源尚在核实中（界面标「来源待补」）。时间线中的「约」「相传」表示学界或民间存在异文，暂不作为已核史实引用。
            </p>
          )}
        </details>

        <details className="culture-block" open>
          <summary>文化发展时间线（{route.timeline.length} 个阶段）</summary>
          <ol className="culture-timeline">
            {route.timeline.map((t, i) => (
              <li key={i}>
                <span className="tl-dot">{i + 1}</span>
                <div className="tl-body">
                  <div className="tl-head">
                    <span className="tl-period">{t.period}</span>
                    <span className="tl-year">{t.year}</span>
                    <span className="tl-place">{t.place}</span>
                  </div>
                  <p>{t.event}</p>
                </div>
              </li>
            ))}
          </ol>
        </details>

        <details className="culture-block" open>
          <summary>沿线景点（{route.nodes.length} 站 · 按文化发展顺序）</summary>
          <ol className="culture-nodes">
            {route.nodes.map((n, i) => (
              <li key={n.seq}>
                <div className="node-head">
                  <span className="node-seq">{n.seq}</span>
                  <div className="node-main">
                    <strong>{n.spotName}</strong>
                    <em>
                      {n.place} · {n.era} · {n.role}
                    </em>
                  </div>
                  <button className="node-go" onClick={() => onNode(n)} disabled={!n.spotId}>
                    {n.spotId ? '定位 →' : '待收录'}
                  </button>
                </div>
                <details className="node-detail" open={i === 0}>
                  <summary>文化在此地发生了什么</summary>
                  <p className="node-change">{n.change}</p>
                </details>
                {!n.spotId && <span className="node-missing">该点位尚未收录景点数据</span>}
              </li>
            ))}
          </ol>
        </details>

        <details className="culture-block">
          <summary>融合点、两岸关联与来源</summary>
          <ul className="culture-fusion">
            {route.fusionPoints.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
          {route.hmtLink && <p className="culture-hmt">{route.hmtLink}</p>}
          {route.sourceUrls.length > 0 && (
            <ul className="culture-src">
              {route.sourceUrls.map((u, i) => (
                <li key={i}>
                  <a href={u} target="_blank" rel="noopener noreferrer">
                    {u}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </details>
      </div>
    </div>
  );
}
