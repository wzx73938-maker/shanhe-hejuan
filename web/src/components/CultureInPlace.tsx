import { useEffect, useState } from 'react';
import { dispatch } from '../store/useStore';
import '../styles/culture-board.css';
import '../styles/fusion.css';

interface NodeBrief {
  spotName: string;
  place: string;
  era: string;
  role: string;
}

interface CultureNode {
  seq: number;
  spotName: string;
  era: string;
  role: string;
  change: string;
  sourceUrls: string[];
}

interface CultureHit {
  routeId: string;
  routeName: string;
  routeCategory: string;
  tagline: string;
  logic: string;
  confidence: 'high' | 'medium';
  timeline: { period: string; year: string; event: string; place: string }[];
  totalNodes: number;
  prev: NodeBrief | null;
  next: NodeBrief | null;
  node: CultureNode;
  folklore: {
    title: string;
    text: string | null;
    routeId: string;
    routeName: string;
    nature: string;
    caveat: string;
  } | null;
  verifiedAnchor: { verifiedFacts: string[]; sourceUrls: string[] } | null;
  fusion: { bridge: string; narrative: string; atThisSpot: string | null } | null;
}

/**
 * 景点详情里的「文化在此地」章节。
 * 只在被文化路线收录时渲染；正文分三层：变迁（直接展开）、时间线（可折叠）、路线逻辑与来源（可折叠）。
 * 与原有 detail.sections 并列，不改变原结构。
 */
export function CultureInPlace({ spotId }: { spotId: string }) {
  const [hits, setHits] = useState<CultureHit[]>([]);

  useEffect(() => {
    let alive = true;
    setHits([]);
    fetch('/api/culture/by-spot/' + encodeURIComponent(spotId))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: { items?: CultureHit[] }) => {
        if (alive) setHits(data.items ?? []);
      })
      .catch(() => {
        /* 文化数据缺失时静默降级，不影响原详情展示 */
      });
    return () => {
      alive = false;
    };
  }, [spotId]);

  if (hits.length === 0) return null;

  return (
    <div className="culture-inplace">
      {hits.map((hit, i) => (
        <details key={hit.routeId + hit.node.seq} open={i === 0}>
          <summary>
            <span className="cip-mark">🏮</span>
            <span className="cip-title">文化在此地</span>
            <span className="cip-route">{hit.routeName}</span>
            <span className="cip-pos">
              第 {hit.node.seq} / {hit.totalNodes} 站
            </span>
          </summary>

          <p className="cip-tagline">{hit.tagline}</p>

          <div className="cip-meta">
            <span>{hit.node.era}</span>
            <span className="cip-role">{hit.node.role}</span>
            {hit.confidence === 'medium' && <span className="cip-warn">来源待补</span>}
          </div>

          <p className="cip-change">{hit.node.change}</p>

          {hit.fusion && (
            <div className="cip-fusion">
              <span className="cip-fusion-label">融 · 合</span>
              <strong>{hit.fusion.bridge}</strong>
              {hit.fusion.atThisSpot && <p>{hit.fusion.atThisSpot}</p>}
            </div>
          )}

          {hit.verifiedAnchor && (
            <div className="cip-verified">
              ✓ 本路线有 {hit.verifiedAnchor.verifiedFacts.length} 条事实经权威来源核实
              （{hit.verifiedAnchor.sourceUrls.length} 个来源）
            </div>
          )}

          {hit.folklore?.text && (
            <details className="cip-folklore">
              <summary>◇ 民间传说 · {hit.folklore.title}（非史实）</summary>
              <p>{hit.folklore.text}</p>
              <p className="folklore-caveat">⚠ {hit.folklore.caveat}</p>
              <button
                className="cip-open"
                onClick={() => {
                  dispatch({ type: 'SET_CULTURE', id: hit.folklore!.routeId });
                  dispatch({ type: 'SET_CULTURE_OPEN', open: true });
                }}
              >
                查看「{hit.folklore.routeName}」完整路线 →
              </button>
            </details>
          )}

          {(hit.prev || hit.next) && (
            <p className="cip-adjacent">
              {hit.prev && <span>← 上一站：{hit.prev.spotName}（{hit.prev.role}）</span>}
              {hit.next && <span>下一站：{hit.next.spotName}（{hit.next.role}）→</span>}
            </p>
          )}

          <details className="cip-more">
            <summary>文化发展时间线（{hit.timeline.length} 个阶段）</summary>
            <ol className="cip-timeline">
              {hit.timeline.map((t, idx) => (
                <li key={idx}>
                  <span className="cip-period">
                    {t.period} · {t.year}
                  </span>
                  <span className="cip-event">{t.event}</span>
                  <span className="cip-place">{t.place}</span>
                </li>
              ))}
            </ol>
          </details>

          <details className="cip-more">
            <summary>为什么是这条路线</summary>
            <p className="cip-logic">{hit.logic}</p>
          </details>

          <button
            className="cip-open"
            onClick={() => {
              dispatch({ type: 'SET_CULTURE', id: hit.routeId });
              dispatch({ type: 'SET_CULTURE_OPEN', open: true });
            }}
          >
            查看完整文化路线 →
          </button>
        </details>
      ))}
    </div>
  );
}
