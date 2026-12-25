import { useCallback, useLayoutEffect, useRef } from 'react';
import '../styles/panel-drag.css';

/**
 * 通用「把浮动面板拖到任意位置」把手。
 *
 * 设计要点：
 * 1. 位移用 CSS 独立属性 `translate`，不碰 `transform`。
 *    `.panel` / `.map-toolbox` 有 `animation: panel-in ... both`，其 forwards 会吞掉
 *    inline transform；而 `UnionNarrative` 等还靠 `translateX(-50%)` 居中，
 *    写 transform 会让面板瞬间右移半个屏幕。独立属性是叠加关系，两者都不受影响。
 * 2. 不碰 `top / bottom / height / minHeight / maxHeight`（这些已被
 *    `usePanelResize` 的 inline style 占用），所以缩放与位置拖动互不干扰。
 * 3. 位置存**相对默认位置的偏移**而非绝对坐标：窗口缩放、离线横幅、
 *    3D margin、断点切换都会改变默认基准，绝对坐标会立刻失效。
 * 4. 组件只渲染一个隐藏锚点 + 动态创建复位按钮，不参与面板布局，
 *    因此每个面板接入只需一行，不需要改 root 的 style 或 className。
 */

const KEY_PREFIX = 'travelmap:panel-pos:v1:';
const PANEL_SELECTOR =
  '.map-toolbox, .culture-board, .union-narrative, .detail-panel, .trip-panel, .checkin-panel, .province-panel, .measure-panel';
const INTERACTIVE = 'button, a, input, select, textarea, summary, [role="tab"]';
const MARGIN = 8;
// 与 usePanelResize 一致：上边沿最低到 header 下沿，否则面板会钻到顶栏底下，
// 标题栏（含复位按钮）会被 .app-header 拦截而点不到。
const TOP_MARGIN = 76;
const MIN_VISIBLE = 48;

interface Offset { dx: number; dy: number }
interface Base { left: number; top: number; right: number; bottom: number; height: number }

function keyOf(id: string) { return KEY_PREFIX + id; }

function readOffset(id: string): Offset | null {
  try {
    const raw = localStorage.getItem(keyOf(id));
    if (!raw) return null;
    const v = JSON.parse(raw) as { v?: number; id?: string; dx?: number; dy?: number };
    const valid = v.v === 1 && v.id === id
      && Number.isFinite(v.dx) && Number.isFinite(v.dy)
      && Math.abs(v.dx as number) <= 100000 && Math.abs(v.dy as number) <= 100000;
    if (!valid) { localStorage.removeItem(keyOf(id)); return null; }
    return { dx: v.dx as number, dy: v.dy as number };
  } catch {
    // localStorage 被禁用（隐私模式）或内容损坏：降级为本次会话内有效，不让页面崩。
    return null;
  }
}

function writeOffset(id: string, o: Offset): void {
  try { localStorage.setItem(keyOf(id), JSON.stringify({ v: 1, id, dx: o.dx, dy: o.dy })); }
  catch { /* 隐私模式：忽略持久化，当前会话内位置仍有效 */ }
}

function clearOffset(id: string): void {
  try { localStorage.removeItem(keyOf(id)); } catch { /* 同上 */ }
}

function smallScreen(): boolean {
  return window.matchMedia('(max-width: 768px)').matches;
}

/** 把偏移钳制到「面板始终留在视口内、至少露出 48px」的范围 */
function clampOffset(next: Offset, base: Base): Offset {
  const dx = Math.max(MARGIN - base.left, Math.min(next.dx, window.innerWidth - MARGIN - base.right));
  // 面板比视口还高时（详情面板是全高），只保证顶边可见且露出 MIN_VISIBLE，
  // 允许底边溢出；否则上下界矛盾会把面板锁死在一个不可能的位置。
  const maxDy = base.height > window.innerHeight - 2 * MARGIN
    ? window.innerHeight - MIN_VISIBLE - base.top
    : window.innerHeight - MARGIN - base.bottom;
  const dy = Math.max(TOP_MARGIN - base.top, Math.min(next.dy, maxDy));
  return { dx, dy };
}

export function PanelDragHandle({
  id, handle, label = '面板',
}: { id: string; handle: string; label?: string }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const offset = useRef<Offset>({ dx: 0, dy: 0 });
  const drag = useRef<(Offset & Base & { x: number; y: number }) | null>(null);

  const apply = useCallback((root: HTMLElement, o: Offset) => {
    offset.current = o;
    root.style.translate = `${o.dx}px ${o.dy}px`;
    root.dataset.dragged = '1';
  }, []);

  const reset = useCallback(() => {
    const root = anchor.current?.closest<HTMLElement>(PANEL_SELECTOR);
    if (!root) return;
    clearOffset(id);
    root.style.translate = '';
    delete root.dataset.dragged;
    offset.current = { dx: 0, dy: 0 };
  }, [id]);

  useLayoutEffect(() => {
    const el = anchor.current;
    if (!el) return;
    const root = el.closest<HTMLElement>(PANEL_SELECTOR);
    const header = root?.querySelector<HTMLElement>(handle);
    if (!root || !header) return;

    header.classList.add('panel-drag-handle');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'panel-drag-reset';
    // 常显的极小图标：用户随时能找回默认位置，又不让 9 个标题栏显得杂乱。
    btn.textContent = '⟲';
    btn.title = `把${label}恢复到默认位置（也可双击标题栏）`;
    btn.setAttribute('aria-label', btn.title);
    const onBtnClick = (e: MouseEvent) => { e.stopPropagation(); reset(); };
    btn.addEventListener('click', onBtnClick);
    header.appendChild(btn);

    // 挂载时同步恢复，避免首帧闪回默认位置。
    const stored = readOffset(id);
    if (stored && !smallScreen()) apply(root, stored);

    const onDown = (e: PointerEvent) => {
      if (smallScreen()) return;
      if ((e.target as HTMLElement).closest(INTERACTIVE)) return;
      const rect = root.getBoundingClientRect();
      const cur = offset.current;
      drag.current = {
        x: e.clientX, y: e.clientY, dx: cur.dx, dy: cur.dy,
        left: rect.left - cur.dx, top: rect.top - cur.dy,
        right: rect.right - cur.dx, bottom: rect.bottom - cur.dy,
        height: rect.height,
      };
      header.classList.add('panel-drag-active');
      try { header.setPointerCapture(e.pointerId); } catch { /* 浏览器不支持时仍可拖 */ }
      // 阻止冒泡到 Leaflet 地图，否则会连带拖动画布。
      e.stopPropagation();
      e.preventDefault();
    };

    const onMove = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const next = clampOffset({ dx: d.dx + e.clientX - d.x, dy: d.dy + e.clientY - d.y }, d);
      apply(root, next);
    };

    const onUp = (e: PointerEvent) => {
      if (!drag.current) return;
      drag.current = null;
      header.classList.remove('panel-drag-active');
      try { header.releasePointerCapture(e.pointerId); } catch { /* 已释放 */ }
      writeOffset(id, offset.current);
    };

    const onDblClick = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest(INTERACTIVE)) return;
      e.stopPropagation();
      reset();
    };

    const onResize = () => {
      const cur = offset.current;
      if (!cur.dx && !cur.dy) return;
      const rect = root.getBoundingClientRect();
      const base: Base = {
        left: rect.left - cur.dx, top: rect.top - cur.dy,
        right: rect.right - cur.dx, bottom: rect.bottom - cur.dy,
        height: rect.height,
      };
      const next = clampOffset(cur, base);
      apply(root, next);
      writeOffset(id, next);
    };

    header.addEventListener('pointerdown', onDown);
    header.addEventListener('pointermove', onMove);
    header.addEventListener('pointerup', onUp);
    header.addEventListener('pointercancel', onUp);
    header.addEventListener('dblclick', onDblClick);
    window.addEventListener('resize', onResize);

    return () => {
      header.removeEventListener('pointerdown', onDown);
      header.removeEventListener('pointermove', onMove);
      header.removeEventListener('pointerup', onUp);
      header.removeEventListener('pointercancel', onUp);
      header.removeEventListener('dblclick', onDblClick);
      window.removeEventListener('resize', onResize);
      header.classList.remove('panel-drag-handle', 'panel-drag-active');
      btn.removeEventListener('click', onBtnClick);
      btn.remove();
      // translate 是我们直接写在 DOM 上的，React 卸载/条件渲染时不会替我们清。
      // 不清的话「收起态」那条 54px 标题栏会停在拖走的位置上。
      root.style.translate = '';
      delete root.dataset.dragged;
    };
  }, [id, handle, label, apply, reset]);

  // 隐藏锚点：不参与布局，只用来定位所属面板根元素。
  return <span ref={anchor} hidden aria-hidden="true" />;
}
