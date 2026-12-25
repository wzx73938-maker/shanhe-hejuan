import { withSharecode } from '../utils/sharecode';
import { useCallback, useEffect } from 'react';
import '../styles/media-provenance.css';

/** Lightbox 图片条目 */
export interface LightboxImage {
  url: string;
  alt: string;
  sourceTitle?: string;
  sourceUrl?: string;
  sourceAccessed?: string;
}

/** 使用素材记录中的来源和日期，缺失时明确标出，不推定其已通过核验。 */
export function ImageProvenance({
  title,
  url,
  accessed,
  className = '',
}: {
  title?: string;
  url?: string;
  accessed?: string;
  className?: string;
}) {
  return (
    <div className={`media-provenance ${className}`}>
      <span>
        来源：{url ? (
          <a href={url} target="_blank" rel="noopener noreferrer" title={url}>
            {title || '查看原始来源'}
          </a>
        ) : (title || '未记录')}
      </span>
      <span className="media-provenance-date" title="素材来源记录中的获取或核验日期">
        获取 / 核验日期：{accessed ? <time dateTime={accessed}>{accessed}</time> : '未记录'}
      </span>
    </div>
  );
}

/**
 * 全屏图片查看器（原地放大，不跳转外链）。
 * - ESC / 点击遮罩关闭；← → 或左右按钮切换；底部显示图片来源。
 * - 打开/关闭带淡入 + 缩放动画。
 */
export function Lightbox({
  images,
  index,
  onClose,
  onIndexChange,
}: {
  images: LightboxImage[];
  index: number;
  onClose: () => void;
  onIndexChange: (i: number) => void;
}) {
  const img = images[index];

  const prev = useCallback(() => {
    if (images.length > 1) onIndexChange((index - 1 + images.length) % images.length);
  }, [images.length, index, onIndexChange]);

  const next = useCallback(() => {
    if (images.length > 1) onIndexChange((index + 1) % images.length);
  }, [images.length, index, onIndexChange]);

  // 键盘：ESC 关闭、←→ 切换
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, prev, next]);

  // 打开时禁止背景滚动
  useEffect(() => {
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = old;
    };
  }, []);

  if (!img) return null;

  return (
    <div
      className="lightbox-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="景点图片"
    >
      {/* 阻止内容区点击冒泡关闭 */}
      <div className="lightbox-body" onClick={(e) => e.stopPropagation()}>
        <button className="lightbox-close" onClick={onClose} aria-label="关闭">
          ✕
        </button>

        {images.length > 1 && (
          <>
            <button className="lightbox-nav lightbox-prev" onClick={prev} aria-label="上一张">
              ‹
            </button>
            <button className="lightbox-nav lightbox-next" onClick={next} aria-label="下一张">
              ›
            </button>
            <div className="lightbox-counter">
              {index + 1} / {images.length}
            </div>
          </>
        )}

        <img key={img.url} className="lightbox-img" src={withSharecode(img.url)} alt={img.alt} draggable={false} />

        <div className="lightbox-caption">
          <div className="lightbox-alt">{img.alt}</div>
          <ImageProvenance
            title={img.sourceTitle}
            url={img.sourceUrl}
            accessed={img.sourceAccessed}
            className="lightbox-provenance"
          />
        </div>
      </div>
    </div>
  );
}
