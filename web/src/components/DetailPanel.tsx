import { withSharecode } from '../utils/sharecode';
import { PanelResizer, usePanelResize } from './PanelResizer';
import { PanelDragHandle } from './PanelDrag';
import { useEffect, useRef, useState } from 'react';
import type { NearbyAttraction } from 'travel-map-shared';
import { dispatch, getState, useStore } from '../store/useStore';
import { CultureInPlace } from './CultureInPlace';
import { captureRegionNavigation } from '../store/regionNavigation';
import {
  addTripItem,
  toFavorite,
  toTripItem,
  toggleFavorite,
  usePersisted,
} from '../store/persist';
import { toast } from '../store/toast';
import { api } from '../api/client';
import {
  PLATFORMS,
  PLATFORM_ORDER,
  REFERENCE_KIND_LABELS,
  TYPE_META,
  urlKind,
} from './constants';
import { ImageProvenance, Lightbox, type LightboxImage } from './Lightbox';
import { LandmarkCheckin } from './LandmarkCheckin';

/**
 * 百科链接的诚实文案。
 *
 * 此前所有含 `baike.baidu.com` 的链接一律标为「📖 百度百科」，
 * 但实测 778/778 的 wikiUrl 全部是 `/search?word=xxx` 搜索页而非 `/item/xxx` 词条页 ——
 * 用户点进去只落到搜索结果页，却被告知是"百科"，属于误导。
 * 现在按实际 URL 形态区分「百科词条」与「百科搜索」。
 */
function wikiLinkLabel(u: string): string {
  if (u.includes('baike.baidu.com')) {
    return urlKind(u) === 'item' ? '📖 百度百科' : '🔍 百度百科搜索';
  }
  if (u.includes('wikipedia')) {
    return urlKind(u) === 'item' ? '📚 维基百科' : '🔍 维基百科搜索';
  }
  return '📖 百科';
}

/**
 * 过滤掉与已有链接重复的平台。
 * 若数据里 officialUrl/wikiUrl 已指向某平台，就不再重复给出该平台入口。
 */
function isSamePlatform(id: (typeof PLATFORM_ORDER)[number], detail: {
  officialUrl?: string;
  wikiUrl?: string;
}): boolean {
  const urls = `${detail.officialUrl ?? ''} ${detail.wikiUrl ?? ''}`;
  if (id === 'baidu') return urls.includes('baidu.com');
  if (id === 'wikipedia') return urls.includes('wikipedia');
  return false;
}

/**
 * 景点详情面板：讲解、图片及其来源记录、视频和相关网站。
 */
export function DetailPanel() {
  const rz = usePanelResize({ selector: '.detail-panel', anchor: 'top' });
  const attraction = useStore((s) => s.selectedAttraction);
  const favorites = usePersisted((s) => s.favorites);
  const trip = usePersisted((s) => s.trip);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  /** Lightbox 当前打开的图片索引（-1 = 关闭） */
  const [lightboxIndex, setLightboxIndex] = useState(-1);

  if (!attraction) return null;

  const meta = TYPE_META[attraction.type] ?? TYPE_META['4A'];
  const detail = attraction.detail;
  const hero = detail?.images.find((i) => i.isHero) ?? detail?.images[0];
  const faved = favorites.some((f) => f.id === attraction.id);
  const inTrip = trip.some((t) => t.id === attraction.id);

  const toggleSection = (id: string) => setClosed((p) => ({ ...p, [id]: !p[id] }));
  const close = () => dispatch({ type: 'SELECT_ATTRACTION', attraction: null });

  // 全部可查看图片（主图 + 画廊），供 Lightbox 左右切换
  const allImages: LightboxImage[] =
    detail?.images.map((i) => ({
      url: i.url,
      alt: i.alt,
      sourceTitle: i.source.title,
      sourceUrl: i.source.url,
      sourceAccessed: i.source.accessed,
    })) ?? [];

  return (
    <div className="panel detail-panel" style={rz.style} data-panel-size={rz.size} data-panel-dragging={rz.dragging ? '1' : '0'}>
      <PanelResizer {...rz.resizerProps} />
      <PanelDragHandle id="detail" handle=".detail-title" label="景点详情" />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <h2 className="detail-title">{attraction.name}</h2>
        <button className="btn" onClick={close} aria-label="关闭景点详情">✕</button>
      </div>

      {/* 收藏 / 加入行程 —— 用户决策的落点，不看地图也带得走 */}
      <div className="detail-actions">
        <button
          className={`btn-plain btn-star ${faved ? 'on' : ''}`}
          onClick={() => {
            // toggleFavorite 返回操作后的收藏状态，据此选提示文案
            const nowFaved = toggleFavorite(toFavorite(attraction));
            toast[nowFaved ? 'ok' : 'info'](
              `${nowFaved ? '已收藏' : '已取消收藏'}：${attraction.name}`,
            );
          }}
          aria-pressed={faved}
        >
          {faved ? '★' : '☆'} 收藏
        </button>
        <button
          className="btn-plain"
          disabled={inTrip}
          onClick={() => {
            addTripItem(toTripItem(attraction, detail?.playDurationMinutes));
            toast.ok(`已加入行程：${attraction.name}`);
          }}
          title={inTrip ? '该景点已在行程中' : '加入我的行程'}
        >
          {inTrip ? '✓ 已在行程' : '📋 加入行程'}
        </button>
        <NearbyList key={attraction.id} center={attraction.location} excludeId={attraction.id} />
      </div>

      <LandmarkCheckin key={attraction.id} landmark={attraction} />

      <div className="detail-meta">
        <span style={{ color: meta.color, fontWeight: 600 }}>{meta.label}</span>
        {detail?.playDurationMinutes ? (
          <span>⏱ 平均游玩约 {formatDuration(detail.playDurationMinutes)}</span>
        ) : (
          attraction.tags.length > 0 && (
            <span>{attraction.tags.map((t) => t).join(' · ')}</span>
          )
        )}
      </div>

      {detail ? (
        <>
          {hero && (
            <div className="detail-hero">
              <img
                src={withSharecode(hero.url)}
                alt={hero.alt}
                loading="lazy"
                style={{ cursor: 'zoom-in' }}
                onClick={() => setLightboxIndex(detail.images.findIndex((i) => i.url === hero.url))}
              />
              <ImageProvenance title={hero.source.title} url={hero.source.url} accessed={hero.source.accessed} />
            </div>
          )}

          <p className="detail-summary">{detail.summary}</p>

          {/* 文化路线收录本景点时，追加「文化在此地」章节；无收录则不渲染 */}
          <CultureInPlace spotId={attraction.id} />

          <div className="panel-sub" style={{ marginTop: 4 }}>实用信息</div>
          {detail.practical && detail.practical.length > 0 ? (
            <dl className="detail-practical">
              {detail.practical.map((p) => (
                <div className="practical-row" key={p.label}>
                  <dt>{p.label}</dt>
                  <dd>{p.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            // 232 条景点暂无结构化实用信息：如实留白，不硬编、不补造数据
            <p className="detail-summary" style={{ color: 'var(--text-dim)' }}>暂无实用信息</p>
          )}

          {detail.sections.length > 0 && (
            <>
              <div className="panel-sub" style={{ marginTop: 4 }}>详情讲解</div>
              {detail.sections
                // 结构化实用信息已在上方以键值卡片呈现，避免与「实用信息」段落重复
                .filter((sec) => !(detail.practical?.length && sec.id === 'sec-practical'))
                .map((sec) => {
                const isClosed = closed[sec.id];
                return (
                  <div key={sec.id} className="detail-section">
                    <div
                      className="detail-section-header"
                      onClick={() => toggleSection(sec.id)}
                    >
                      <span>{sec.title}</span>
                      <span>{isClosed ? '▸' : '▾'}</span>
                    </div>
                    {!isClosed && (
                      <div className="detail-section-body">
                        {sec.paragraphs.map((p, i) => (
                          <p key={i}>{p}</p>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}

          {detail.images.length > 1 && (
            <>
              <div className="panel-sub">景点图片</div>
              <div className="detail-gallery">
                {detail.images
                  .filter((i) => i.url !== hero?.url)
                  .slice(0, 6)
                  .map((img) => (
                    <div key={img.url}>
                      <img
                        src={withSharecode(img.url)}
                        alt={img.alt}
                        loading="lazy"
                        style={{ cursor: 'zoom-in' }}
                        onClick={() => setLightboxIndex(detail.images.findIndex((i) => i.url === img.url))}
                      />
                      <ImageProvenance title={img.source.title} url={img.source.url} accessed={img.source.accessed} />
                    </div>
                  ))}
              </div>
            </>
          )}

          {detail.videos.length > 0 && (
            <>
              <div className="panel-sub">官方视频</div>
              {detail.videos.map((v) => (
                <div key={v.url} style={{ marginBottom: 6 }}>
                  <a
                    className="detail-link"
                    href={v.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    ▶ {v.title}
                  </a>
                  <div className="detail-source">{v.source.title}</div>
                </div>
              ))}
            </>
          )}

          {/* 「去看看」—— 权威来源直达 + 热门平台搜索入口 */}
          <div className="panel-sub">去看看</div>
          <div className="detail-links">
            {detail.officialUrl && (
              <a
                className="detail-link"
                href={detail.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={detail.officialUrl}
              >
                🔗 官方网站
              </a>
            )}
            {detail.wikiUrl && (
              <a
                className="detail-link"
                href={detail.wikiUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={detail.wikiUrl}
              >
                {wikiLinkLabel(detail.wikiUrl)}
              </a>
            )}
            {/* 热门平台入口：给出可点击的站内搜索，避免"有链接但跳不动" */}
            {PLATFORM_ORDER.filter((id) => !isSamePlatform(id, detail)).map((id) => {
              const p = PLATFORMS[id];
              // search = 直达站内搜索结果；home = 只能到首页（实测搜索页不可用）
              const hint =
                p.kind === 'search'
                  ? `去${p.label}搜索「${attraction.name}」（站内搜索页）`
                  : `${p.label}搜索页实测不可用，点击前往官网后搜索「${attraction.name}」`;
              return (
                <a
                  key={id}
                  className="detail-link"
                  href={p.buildUrl(attraction.name)}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ borderLeftColor: p.color }}
                  title={hint}
                >
                  {p.icon} {p.label}
                  {p.kind === 'home' && <span className="ref-note"> 去网站搜</span>}
                </a>
              );
            })}
          </div>

          {detail.references.length > 0 && (
            <>
              <div className="panel-sub">参考来源</div>
              {detail.references.map((r, i) => {
                const k = urlKind(r.url);
                return (
                  <div key={i} className="detail-source" style={{ marginBottom: 4 }}>
                    <span className={`ref-kind ref-${k}`}>{REFERENCE_KIND_LABELS[r.kind] ?? r.kind}</span>{' '}
                    <a
                      href={r.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={r.url}
                      style={{ color: 'var(--primary)' }}
                    >
                      {/* 用标题而非完整 URL —— 完整 URL 含中文百分号编码串，不可读 */}
                      {r.title}
                    </a>
                    {k === 'search' && <span className="ref-note">（站内搜索页）</span>}
                    {k === 'insecure' && <span className="ref-note ref-warn">（http 明文，部分浏览器可能拦截）</span>}
                  </div>
                );
              })}
            </>
          )}
        </>
      ) : (
        <div className="detail-summary" style={{ color: 'var(--text-dim)' }}>
          该景点素材待采集（详情后续补齐）。
        </div>
      )}
      {lightboxIndex >= 0 && allImages.length > 0 && (
        <Lightbox
          images={allImages}
          index={Math.min(lightboxIndex, allImages.length - 1)}
          onClose={() => setLightboxIndex(-1)}
          onIndexChange={setLightboxIndex}
        />
      )}
    </div>
  );
}

/**
 * 「附近景点」折叠区。
 *
 * 价值：一个景点常常是行程中的一站，用户真正想问的是「周围还有什么」。
 * 之前的详情面板只讲自己，用户必须关掉面板回地图自己找 —— 这是断点。
 *
 * 距离是**直线距离**（服务端 haversine），所以标题里如实标注，不写成「步行 X 分钟」。
 * 折叠默认关闭：它是补充信息，不该抢详情正文的注意力，也避免每次开详情都发请求。
 */
function NearbyList({ center, excludeId }: { center: [number, number]; excludeId: string }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NearbyAttraction[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const detailRequestRef = useRef(0);
  useEffect(() => () => { detailRequestRef.current++; }, [excludeId]);

  useEffect(() => {
    if (!open || items !== null) return;
    let cancelled = false;
    api
      .getNearby(center, { radiusKm: 30, limit: 6, exclude: excludeId })
      .then((r) => {
        if (!cancelled) setItems(r.items);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [open, items, center, excludeId]);

  if (!open) {
    return (
      <button className="btn-plain" onClick={() => setOpen(true)} title="查看该景点周边已收录的其他景点">
        🧭 附近景点
      </button>
    );
  }

  return (
    <div className="nearby-box">
      <div className="nearby-head">
        <span className="panel-sub" style={{ margin: 0 }}>🧭 附近景点（直线 30km 内）</span>
        <button className="btn" onClick={() => setOpen(false)} aria-label="收起附近景点">✕</button>
      </div>
      {error && <div className="ref-note ref-warn">加载失败：{error}</div>}
      {!error && items === null && <div className="ref-note">加载中…</div>}
      {items !== null && items.length === 0 && (
        <div className="ref-note">周边 30km 内暂无其他已收录景点。</div>
      )}
      {items?.map((m) => {
        const mMeta = TYPE_META[m.type] ?? TYPE_META['4A'];
        return (
          <button
            key={m.id}
            className="nearby-item"
            onClick={() => {
              const request = ++detailRequestRef.current;
              const stillCurrent = captureRegionNavigation();
              const canCommit = () => request === detailRequestRef.current && stillCurrent()
                && getState().selectedAttraction?.id === excludeId;
              api
                .getAttraction(m.id)
                .then((a) => { if (canCommit()) dispatch({ type: 'SELECT_ATTRACTION', attraction: a }); })
                .catch(() => { if (canCommit()) toast.err('景点详情加载失败'); });
            }}
            title={`${mMeta.label} · ${(m.distanceMeters / 1000).toFixed(1)} km`}
          >
            <span style={{ color: mMeta.color }}>{mMeta.icon}</span>
            <span className="nearby-item-name">{m.name}</span>
            <span className="nearby-item-dist">{(m.distanceMeters / 1000).toFixed(1)} km</span>
          </button>
        );
      })}
    </div>
  );
}

/** 分钟 → "x 小时 y 分钟" / "y 分钟" */
function formatDuration(min: number): string {
  if (min < 60) return `${min} 分钟`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m > 0 ? `${h} 小时 ${m} 分钟` : `${h} 小时`;
}
