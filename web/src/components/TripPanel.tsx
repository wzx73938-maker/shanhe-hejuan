import { useEffect, useRef, useState } from 'react';
import { PanelResizer, usePanelResize } from './PanelResizer';
import { PanelDragHandle } from './PanelDrag';
import type { AttractionMarker, FavoriteItem, TripPlanItem } from 'travel-map-shared';
import { api } from '../api/client';
import { dispatch, getState } from '../store/useStore';
import { captureRegionNavigation } from '../store/regionNavigation';
import {
  addTripItem,
  clearFavorites,
  clearTrip,
  exportTripJson,
  exportTripText,
  getPersistError,
  getPersisted,
  importJson,
  moveTripItem,
  removeFavorite,
  removeTripItemAt,
  toTripItem,
  updateTripItem,
  usePersisted,
} from '../store/persist';
import { toast } from '../store/toast';
import { TYPE_META } from './constants';
import { TripRouteControls } from './TripRouteControls';

/**
 * 收藏夹 + 我的行程面板。
 *
 * ## 定位
 *
 * 地图是"看"，收藏与行程是"带走"。这个面板把用户看中的地点沉淀成
 * 可导出的清单 —— 没有它，用户离开页面就丢失了全部筛选与决策结果。
 *
 * ## 关键行为
 * - 收藏快照只存最小字段，展开时按 id 现取详情，避免展示过期文案。
 * - 行程是**有序**的：顺序即游览顺序，导出与距离统计都按它计算。
 * - 所有本地写操作都走 `store/persist`，写入失败（配额满）时给 toast，
 *   不用静默失败让用户以为存上了。
 */

type Tab = 'trip' | 'fav';

interface ExportPayload {
  title: string;
  body: string;
}

export function TripPanel({ onClose }: { onClose: () => void }) {
  const rz = usePanelResize({ selector: '.trip-panel', anchor: 'top' });
  const favorites = usePersisted((s) => s.favorites);
  const trip = usePersisted((s) => s.trip);
  const [tab, setTab] = useState<Tab>('trip');
  const [detailMap, setDetailMap] = useState<Record<string, { summary?: string; playMinutes?: number }>>({});
  const [exportBox, setExportBox] = useState<ExportPayload | null>(null);
  const busyRef = useRef(false);
  const detailRequestRef = useRef(0);

  useEffect(() => () => { detailRequestRef.current++; }, []);

  // 拉取当前 tab 需要的详情摘要（收藏按收藏时间倒序，行程按加入顺序）
  useEffect(() => {
    const targets =
      tab === 'trip'
        ? trip.map((t) => t.id)
        : favorites.slice(0, 40).map((f) => f.id);
    const missing = targets.filter((id) => detailMap[id] === undefined);
    if (missing.length === 0) return;
    let cancelled = false;
    // 逐个拉而不是 Promise.all：并发 40 个请求对服务端限流不友好
    (async () => {
      const acc: Record<string, { summary?: string; playMinutes?: number }> = {};
      for (const id of missing) {
        if (cancelled) return;
        try {
          const a = await api.getAttraction(id);
          acc[id] = {
            summary: a.detail?.summary,
            playMinutes: a.detail?.playDurationMinutes,
          };
        } catch {
          acc[id] = {};
        }
        if (cancelled) return;
        setDetailMap((prev) => ({ ...prev, ...acc }));
      }
    })();
    return () => {
      cancelled = true;
    };
    // detailMap 只作为"已取过哪些"的读集合，不作为重跑依据
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, trip, favorites]);

  const openDetail = async (id: string, location: [number, number]) => {
    const request = ++detailRequestRef.current;
    const stillCurrent = captureRegionNavigation();
    try {
      const a = await api.getAttraction(id);
      if (request !== detailRequestRef.current || !stillCurrent()) return;
      if (window.matchMedia('(max-width: 768px)').matches) {
        window.dispatchEvent(new CustomEvent('travelmap:mobile-tool', { detail: 'detail' }));
        if (getState().measureMode) dispatch({ type: 'SET_MEASURE_MODE', on: false });
      }
      dispatch({ type: 'SELECT_ATTRACTION', attraction: a });
      dispatch({ type: 'MAP_FOCUS', center: location, zoom: 12 });
      onClose();
    } catch {
      if (request === detailRequestRef.current && stillCurrent()) toast.err('景点详情加载失败');
    }
  };

  const copyText = async (text: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      toast.ok('已复制到剪贴板');
    } catch {
      // 非安全上下文（http）下 clipboard API 不可用：降级为选中文本让用户手动复制
      toast.info('当前环境不支持一键复制，请手动选中文本复制');
      if (exportBox) setExportBox({ ...exportBox, body: text });
    }
  };

  const doExportText = (): void => {
    const text = exportTripText();
    if (!text) {
      toast.err('行程为空，无法导出');
      return;
    }
    setExportBox({ title: '行程文本（可粘贴到备忘录）', body: text });
    void copyText(text);
  };

  const doExportJson = (): void => {
    const json = exportTripJson();
    setExportBox({ title: 'JSON 备份（可用于导入恢复）', body: json });
    void copyText(json);
  };

  const doImport = (raw: string, mode: 'merge' | 'replace'): void => {
    if (!raw.trim()) {
      toast.err('请先粘贴 JSON 内容');
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const n = importJson(raw, mode);
      toast.ok(`导入成功：新增 ${n} 条`);
      setExportBox(null);
    } catch (e) {
      toast.err(`导入失败：${(e as Error).message}`);
    } finally {
      busyRef.current = false;
    }
  };

  const persistErr = getPersistError();

  return (
    <div className="panel trip-panel" role="dialog" aria-label="收藏夹与我的行程" style={rz.style} data-panel-size={rz.size} data-panel-dragging={rz.dragging ? '1' : '0'}>
      <PanelResizer {...rz.resizerProps} />
      <PanelDragHandle id="trip" handle=".panel-title" label="我的旅行" />
      <div className="panel-title">
        🧳 我的旅行
        <button className="panel-collapse" onClick={onClose} title="关闭" aria-label="关闭我的旅行面板">
          ✕
        </button>
      </div>

      <div className="trip-tabs" role="tablist">
        <button
          role="tab"
          aria-selected={tab === 'trip'}
          className={`trip-tab ${tab === 'trip' ? 'on' : ''}`}
          onClick={() => setTab('trip')}
        >
          📋 我的行程
          <span className="count">{trip.length}</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === 'fav'}
          className={`trip-tab ${tab === 'fav' ? 'on' : ''}`}
          onClick={() => setTab('fav')}
        >
          ⭐ 收藏夹
          <span className="count">{favorites.length}</span>
        </button>
      </div>

      {persistErr && <div className="persist-warn">⚠ {persistErr}</div>}

      {exportBox && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="panel-sub" style={{ margin: 0 }}>
            {exportBox.title}
          </div>
          <textarea
            className="export-area"
            readOnly={exportBox.title.startsWith('行程文本')}
            value={exportBox.body}
            onChange={(e) => setExportBox({ ...exportBox, body: e.target.value })}
            aria-label={exportBox.title}
          />
          <div className="trip-actions">
            <button className="btn" onClick={() => copyText(exportBox.body)}>📋 复制</button>
            {!exportBox.title.startsWith('行程文本') && (
              <>
                <button className="btn" onClick={() => doImport(exportBox.body, 'merge')}>合并导入</button>
                <button className="btn btn-danger" onClick={() => doImport(exportBox.body, 'replace')}>
                  覆盖导入
                </button>
              </>
            )}
            <button className="btn" onClick={() => setExportBox(null)}>关闭</button>
          </div>
        </div>
      )}

      {tab === 'trip' ? (
        trip.length === 0 && !exportBox ? (
          <div className="trip-empty">
            <span className="big">🗺️</span>
            行程还是空的
            <br />
            在地图或景点详情里点「加入行程」，就会出现在这里。
          </div>
        ) : (
          <>
            <TripRouteControls trip={trip} />
            <div className="trip-list">
              {trip.map((t, i) => (
                <TripRow
                  key={`${t.id}-${i}`}
                  item={t}
                  index={i}
                  total={trip.length}
                  detail={detailMap[t.id]}
                  onOpen={() => openDetail(t.id, t.location)}
                  onRemove={() => {
                    removeTripItemAt(i);
                    toast.ok(`已从行程移除：${t.name}`);
                  }}
                  onMove={(dir) => moveTripItem(i, i + dir)}
                  onMinutes={(v) => updateTripItem(t.id, { visitMinutes: v })}
                  onNote={(v) => updateTripItem(t.id, { note: v })}
                />
              ))}
            </div>
            {trip.length > 0 && (
              <div className="trip-footer">
                <TripSummary trip={trip} />
                <div className="trip-actions">
                  <button className="btn" onClick={doExportText}>📄 导出文本</button>
                  <button className="btn" onClick={doExportJson}>💾 备份 JSON</button>
                  <button className="btn" onClick={() => setExportBox({ title: '粘贴 JSON 以导入', body: '' })}>
                    📥 导入
                  </button>
                  <button
                    className="btn btn-danger"
                    onClick={() => {
                      if (trip.length > 0 && window.confirm(`确认清空行程（${trip.length} 站）？此操作不可撤销。`)) {
                        clearTrip();
                        toast.ok('行程已清空');
                      }
                    }}
                  >
                    🗑 清空
                  </button>
                </div>
              </div>
            )}
          </>
        )
      ) : favorites.length === 0 && !exportBox ? (
        <div className="trip-empty">
          <span className="big">⭐</span>
          还没有收藏
          <br />
          打开任意景点详情，点右上角的 ☆ 即可收藏，刷新页面也不会丢。
        </div>
      ) : (
        <>
          <div className="trip-list">
            {favorites.map((f, i) => (
              <FavRow
                key={f.id}
                item={f}
                detail={detailMap[f.id]}
                onOpen={() => openDetail(f.id, f.location)}
                onRemove={() => {
                  removeFavorite(f.id);
                  toast.ok(`已取消收藏：${f.name}`);
                }}
                onAddTrip={() => {
                  const marker: AttractionMarker = {
                    id: f.id,
                    name: f.name,
                    type: f.type,
                    tags: [],
                    location: f.location,
                    regionAdcode: f.regionAdcode,
                    hasDetail: f.hasDetail,
                  };
                  addTripItem(toTripItem(marker, detailMap[f.id]?.playMinutes));
                  toast.ok(`已加入行程：${f.name}`);
                  setTab('trip');
                }}
                alreadyInTrip={trip.some((t) => t.id === f.id)}
                idx={i}
              />
            ))}
          </div>
          {favorites.length > 0 && (
            <div className="trip-footer">
              <div className="trip-actions">
                <button
                  className="btn btn-danger"
                  onClick={() => {
                    if (window.confirm(`确认清空 ${favorites.length} 条收藏？此操作不可撤销。`)) {
                      clearFavorites();
                      toast.ok('收藏已清空');
                    }
                  }}
                >
                  🗑 清空收藏
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <span className="sr-only" aria-live="polite">
        行程共 {trip.length} 站，收藏 {favorites.length} 条
      </span>
    </div>
  );
}

/* ============ 行组件 ============ */

function TripRow({
  item,
  index,
  total,
  detail,
  onOpen,
  onRemove,
  onMove,
  onMinutes,
  onNote,
}: {
  item: TripPlanItem;
  index: number;
  total: number;
  detail?: { summary?: string; playMinutes?: number };
  onOpen: () => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
  onMinutes: (v: number) => void;
  onNote: (v: string) => void;
}) {
  const meta = TYPE_META[item.type] ?? TYPE_META['4A'];
  return (
    <div className="trip-item">
      <div className="trip-item-head">
        <span className="trip-item-idx" style={{ background: meta.color }}>
          {index + 1}
        </span>
        <span className="trip-item-name" onClick={onOpen} title="点击在地图上定位并查看详情">
          {meta.icon} {item.name}
        </span>
        <span className="trip-item-actions">
          <button
            className="trip-mini-btn"
            onClick={() => onMove(-1)}
            disabled={index === 0}
            title="上移"
            aria-label={`上移 ${item.name}`}
          >
            ↑
          </button>
          <button
            className="trip-mini-btn"
            onClick={() => onMove(1)}
            disabled={index === total - 1}
            title="下移"
            aria-label={`下移 ${item.name}`}
          >
            ↓
          </button>
          <button
            className="trip-mini-btn danger"
            onClick={onRemove}
            title="移除"
            aria-label={`从行程移除 ${item.name}`}
          >
            ✕
          </button>
        </span>
      </div>
      <div className="trip-item-meta">
        <span>{meta.label}</span>
        <label>
          停留
          <input
            className="edit-minutes"
            type="number"
            min={15}
            max={600}
            step={15}
            value={item.visitMinutes}
            onChange={(e) => onMinutes(Number(e.target.value))}
            aria-label={`${item.name} 计划停留分钟`}
          />
          分钟
        </label>
        {detail?.playMinutes && detail.playMinutes !== item.visitMinutes && (
          <span title="按官方建议游玩时长自动填充">建议 {detail.playMinutes} 分钟</span>
        )}
      </div>
      <input
        className="trip-note-input"
        placeholder="备注（可选，如「需提前预约」）"
        defaultValue={item.note ?? ''}
        onBlur={(e) => {
          if ((item.note ?? '') !== e.target.value) onNote(e.target.value);
        }}
        aria-label={`${item.name} 备注`}
      />
    </div>
  );
}

function FavRow({
  item,
  detail,
  onOpen,
  onRemove,
  onAddTrip,
  alreadyInTrip,
  idx,
}: {
  item: FavoriteItem;
  detail?: { summary?: string };
  onOpen: () => void;
  onRemove: () => void;
  onAddTrip: () => void;
  alreadyInTrip: boolean;
  idx: number;
}) {
  const meta = TYPE_META[item.type] ?? TYPE_META['4A'];
  return (
    <div className="trip-item">
      <div className="trip-item-head">
        <span className="trip-item-idx" style={{ background: meta.color }}>
          {idx + 1}
        </span>
        <span className="trip-item-name" onClick={onOpen} title="点击在地图上定位并查看详情">
          {meta.icon} {item.name}
        </span>
        <span className="trip-item-actions">
          <button
            className="trip-mini-btn"
            onClick={onAddTrip}
            disabled={alreadyInTrip}
            title={alreadyInTrip ? '已在行程中' : '加入我的行程'}
            aria-label={`将 ${item.name} 加入行程`}
          >
            {alreadyInTrip ? '✓' : '📋'}
          </button>
          <button
            className="trip-mini-btn danger"
            onClick={onRemove}
            title="取消收藏"
            aria-label={`取消收藏 ${item.name}`}
          >
            ✕
          </button>
        </span>
      </div>
      <div className="trip-item-meta">
        <span>{meta.label}</span>
        <span>{new Date(item.savedAt).toLocaleDateString('zh-CN')}</span>
        <span title={detail?.summary ?? ''}>
          {detail?.summary ? detail.summary.slice(0, 28) + (detail.summary.length > 28 ? '…' : '') : '详情加载中…'}
        </span>
      </div>
    </div>
  );
}

function TripSummary({ trip }: { trip: TripPlanItem[] }) {
  let totalMeters = 0;
  for (let i = 1; i < trip.length; i += 1) {
    totalMeters += haversineMeters(trip[i - 1].location, trip[i].location);
  }
  const totalMinutes = trip.reduce((s, t) => s + t.visitMinutes, 0);
  const days = Math.max(1, Math.ceil(totalMinutes / (8 * 60)));
  return (
    <div className="trip-summary">
      {trip.length} 站 · 游览 {fmtHours(totalMinutes)} · 直线 {(totalMeters / 1000).toFixed(0)} km
      <br />
      按每天 8 小时计，约需 {days} 天（直线距离，非路径距离）
    </div>
  );
}

function fmtHours(minutes: number): string {
  const h = Math.round((minutes / 60) * 10) / 10;
  return `${h} 小时`;
}

function haversineMeters(a: [number, number], b: [number, number]): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * 供外部（详情面板）判断"加入行程"按钮是否该显示为已加入。
 * 非响应式读取 —— 详情面板自身用 usePersisted 订阅，这里只给事件处理器用。
 */
export function isInTrip(id: string): boolean {
  return getPersisted().trip.some((t) => t.id === id);
}
