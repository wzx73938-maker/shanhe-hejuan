import { useEffect, useState, type ReactElement } from 'react';
import type { Attraction } from 'travel-map-shared';
import { api } from '../api/client';
import { withSharecode } from '../utils/sharecode';
import {
  pickCompareFields,
  type UnionComparePair,
  type UnionCompareSide,
} from '../data/unionNarrative';

/**
 * 「两岸暨港澳」并列对照卡。
 *
 * 全部文案均来自运行时现取的真实数据：
 *   - 景点名 / `detail.summary` / `sec-history.paragraphs[0]` / `images[0].url`
 *     / `references[0]` → `GET /api/attractions/:id`
 *   - 省份介绍 → `GET /api/provinces/:adcode` 的 `overview`
 * 本组件不生成任何史实叙述，只做并列呈现，并明确标注「不构成关联性论断」。
 *
 * 字段缺失（含接口返回异常、空对象、字段类型异常）由 `pickCompareFields` 统一
 * 降级为占位文案；省份介绍与图片也有独立兜底，因此不会抛错或白屏。
 */
interface SideState {
  attraction: Attraction | null;
  overview: string;
  failed: boolean;
}

const EMPTY_SIDE: SideState = { attraction: null, overview: '', failed: false };

export function UnionCompareCard({ pair }: { pair: UnionComparePair }): ReactElement {
  const [mainland, setMainland] = useState<SideState>(EMPTY_SIDE);
  const [hmt, setHmt] = useState<SideState>(EMPTY_SIDE);

  useEffect(() => {
    let cancelled = false;
    setMainland(EMPTY_SIDE);
    setHmt(EMPTY_SIDE);

    const loadSide = async (side: UnionCompareSide): Promise<SideState> => {
      let attraction: Attraction | null = null;
      let overview = '';
      let failed = false;
      try {
        attraction = await api.getAttraction(side.attractionId);
      } catch {
        // 景点取不到时保留 null，渲染层会输出完整占位视图
        failed = true;
      }
      try {
        const info = await api.getProvinceInfo(side.provinceAdcode);
        overview = typeof info?.overview === 'string' ? info.overview : '';
      } catch {
        // 省份介绍取不到时留空，渲染层降级为「暂无省份介绍」
      }
      return { attraction, overview, failed };
    };

    void Promise.all([loadSide(pair.mainland), loadSide(pair.hmt)]).then(([m, h]) => {
      if (cancelled) return;
      setMainland(m);
      setHmt(h);
    });
    return () => {
      cancelled = true;
    };
  }, [pair]);

  return (
    <section className="union-compare" data-pair={pair.id} aria-label={pair.title}>
      <h4 className="union-compare-title">{pair.title}</h4>
      <p className="union-compare-note">
        并列展示两地已收录景点；名称、简介、历史段落、图片与参考来源均取自该景点已有数据，
        未新增史实叙述，也不构成两地关联性论断。
      </p>
      <div className="union-compare-grid">
        <UnionCompareSideView side={pair.mainland} state={mainland} />
        <UnionCompareSideView side={pair.hmt} state={hmt} />
      </div>
    </section>
  );
}

function UnionCompareSideView({
  side,
  state,
}: {
  side: UnionCompareSide;
  state: SideState;
}): ReactElement {
  const view = pickCompareFields(state.attraction);
  /**
   * 外链协议白名单：references[0].url 会直接进 href，虽然数据来自本地 JSON、
   * 风险低，仍只放行 http/https。javascript: / data: / 相对路径等一律不生成
   * <a>，改为纯文本展示标题，避免可执行协议被拼进 DOM。
   */
  const safeReferenceUrl =
    typeof view.referenceUrl === 'string' && /^https?:\/\//i.test(view.referenceUrl)
      ? view.referenceUrl
      : null;
  return (
    <article className="union-compare-side" data-side={side.key}>
      <div className="union-side-head">
        <span className="union-side-badge">{side.sideLabel}</span>
        <span className="union-side-province">{side.provinceName}</span>
      </div>
      <h5 className="union-side-name">{view.name}</h5>
      {view.imageUrl ? (
        <img
          className="union-side-img"
          src={withSharecode(view.imageUrl)}
          alt={view.imageAlt || view.name}
          loading="lazy"
          onError={(event) => {
            event.currentTarget.style.display = 'none';
          }}
        />
      ) : (
        <div className="union-side-img union-side-img-empty">暂无图片</div>
      )}
      <p className="union-side-summary">{view.summary}</p>
      <div className="union-side-block">
        <span className="union-side-label">历史背景（摘自景点讲解）</span>
        <p>{view.history}</p>
      </div>
      <div className="union-side-block">
        <span className="union-side-label">省份介绍</span>
        <p>{state.overview || '暂无省份介绍'}</p>
      </div>
      {view.referenceTitle && (
        safeReferenceUrl ? (
          <a
            className="union-side-ref"
            href={safeReferenceUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={safeReferenceUrl}
          >
            参考来源：{view.referenceTitle}
          </a>
        ) : (
          <span className="union-side-ref union-side-ref-plain" title="参考来源链接不可用">
            参考来源：{view.referenceTitle}
          </span>
        )
      )}
      {state.failed && <p className="union-side-warn">景点数据加载失败，已按占位文案展示。</p>}
    </article>
  );
}
