/**
 * 点击置顶（click-to-front）：点哪个浮动面板，哪个面板就整体提到最上层。
 *
 * 起点选 2000：高于文化抽屉(900)、搜索框(880)、工具箱(810)、量测(800)与各侧栏面板
 * (40–45)，低于各模态（≥2100）、toast(5000)、离线横幅(6000)、骨架屏(7000)——
 * 模态与系统级提示永远压在用户手动置顶的面板之上。
 *
 * 边界（刻意不做的部分）：`.map-wrap` 自带 z-index:1，是「面板永远在地图之上」的
 * 根本保障，绝不能临时抬升——实测抬升后 Leaflet 画布会跟着升到同一层，反过来盖住
 * 侧栏面板（点击被 canvas 拦截）。因此工具箱/量测面板只在其内部相对置顶；
 * 它们与侧栏面板之间的重叠由既有的让位规则（right:452/428/408px）错开，不会真叠。
 * 若用户手动把工具箱拖到侧栏面板上，跨上下文仍以侧栏面板为高——这是刻意取舍。
 */
let topSeq = 2000;

const PANEL_SELECTOR = [
  '.map-toolbox',
  '.culture-board',
  '.union-narrative',
  '.detail-panel',
  '.trip-panel',
  '.checkin-panel',
  '.province-panel',
  '.measure-panel',
].join(', ');

function bringToFront(el: HTMLElement): void {
  topSeq += 1;
  el.style.zIndex = String(topSeq);
}

export function installPanelStack(): void {
  const w = window as unknown as { __panelStackInstalled?: boolean };
  if (w.__panelStackInstalled) return;
  w.__panelStackInstalled = true;
  // 捕获阶段监听：面板内部任何交互（点 tab、拖把手、按按钮）都先走这里，
  // 与 resize/drag 的 pointer 逻辑互不干扰，也不 preventDefault。
  document.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target as HTMLElement | null;
      if (!target || typeof target.closest !== 'function') return;
      const root = target.closest<HTMLElement>(PANEL_SELECTOR);
      if (root) bringToFront(root);
    },
    true,
  );
}
