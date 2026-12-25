import { useState } from 'react';

interface CultureCoverProps {
  routeId?: string | null;
  priority?: boolean;
}

/** 本地实景主题封面。尺寸先占位；加载失败时不显示浏览器破图图标。 */
export function CultureCover({ routeId, priority = false }: CultureCoverProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = routeId ? '/media/culture-covers/' + encodeURIComponent(routeId) + '.webp' : null;
  const available = Boolean(src && failedSrc !== src);

  return (
    <span className={available ? 'culture-cover' : 'culture-cover culture-cover-fallback'} aria-hidden="true">
      {available && src ? (
        <img
          src={src}
          alt=""
          width={1200}
          height={800}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <span className="culture-cover-unavailable">主题实景封面暂不可用</span>
      )}
    </span>
  );
}
