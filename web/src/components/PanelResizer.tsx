import { useCallback, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import '../styles/panel-resize.css';

export type PanelSize = 'compact' | 'normal' | 'roomy';

interface Options {
  /** 面板根元素的 CSS 选择器，用于按下时读取当前几何；同一时刻只应匹配到一个元素 */
  selector: string;
  /** 兼容保留（当前统一使用「底边锚定 + 高度」模型，位置不跳、上边沿真正跟手） */
  anchor?: 'top' | 'bottom';
  /** 最小高度（px） */
  minHeight?: number;
  /** 低于该高度进入紧凑排版 */
  compactAt?: number;
  /** 高于该高度进入宽松排版 */
  roomyAt?: number;
}

interface ResizerProps {
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onDoubleClick: () => void;
}

/**
 * 统一的「拖上边沿调整面板高度」逻辑。返回 inline style、尺寸分档与把手 props。
 * 只有用户拖动后才写 inline 样式，未拖动时完全沿用各面板既有 CSS，避免改变原布局。
 */
export function usePanelResize({
  selector,
  minHeight = 170,
  compactAt = 320,
  roomyAt = 620,
}: Options) {
  const [custom, setCustom] = useState<{ h: number; top: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ y: number; h: number; maxH: number; topViewport: number; parentTop: number } | null>(null);

  const clamp = useCallback(
    (h: number, max: number) => Math.round(Math.max(minHeight, Math.min(max, h))),
    [minHeight],
  );

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const el = document.querySelector(selector) as HTMLElement | null;
      if (!el) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const fixed = getComputedStyle(el).position === 'fixed';
      const parentTop = fixed ? 0 : (el.offsetParent as HTMLElement | null)?.getBoundingClientRect().top ?? 0;
      // 上边沿最低到 header 下沿（76px），避免把手被顶栏按钮挡住
      const maxH = Math.max(minHeight, r.height, window.innerHeight - 76 - 16);
      drag.current = { y: e.clientY, h: r.height, maxH, topViewport: r.top, parentTop };
      setDragging(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* 浏览器不支持指针捕获时仍可拖动 */
      }
    },
    [selector, minHeight],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      if (!d) return;
      const dy = e.clientY - d.y;
      // 上边沿跟手（到 76px 为止）；继续向上拖则内容区向下扩展，仍能看到更多
      const h = clamp(d.h - dy, d.maxH);
      // 往下拖时高度会先收到 minHeight，但上边沿仍随指针下移——若不钳制，
      // 面板会整块滑出视口：因为样式里 bottom 已置 auto，滑出去之后既看不到内容，
      // 也抓不到把手，用户只能刷新页面。这里保证底边始终留在视口内 16px 以上。
      const maxTop = Math.max(76, window.innerHeight - 16 - h);
      const topViewport = Math.min(Math.max(76, d.topViewport + dy), maxTop);
      setCustom({ h, top: Math.round(topViewport - d.parentTop) });
    },
    [clamp],
  );

  const end = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* 已释放 */
    }
  }, []);

  const reset = useCallback(() => setCustom(null), []);

  const style: CSSProperties | undefined = custom
    ? {
        height: custom.h,
        minHeight: 0,
        maxHeight: 'none',
        top: custom.top,
        bottom: 'auto',
      }
    : undefined;

  const height = custom?.h ?? null;
  const size: PanelSize =
    height === null ? 'normal' : height < compactAt ? 'compact' : height > roomyAt ? 'roomy' : 'normal';

  const resizerProps: ResizerProps = {
    onPointerDown,
    onPointerMove,
    onPointerUp: end,
    onPointerCancel: end,
    onDoubleClick: reset,
  };

  return { style, size, dragging, height, resizerProps, reset };
}

/** 通用把手：细横条，hover 变金色加长；双击复位 */
export function PanelResizer(props: ResizerProps) {
  return (
    <div
      className="panel-resizer"
      role="separator"
      aria-orientation="horizontal"
      aria-label="拖动调整面板高度，双击复位"
      title="拖动调整高度 · 双击复位"
      {...props}
    >
      <span className="panel-resizer-bar" />
    </div>
  );
}
