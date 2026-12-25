/**
 * 首屏骨架。
 *
 * 首屏要串行等三件事：健康检查 → 省级列表 / 深链祖先链 → 引擎初始化 + 边界。
 * 在此之前页面原本是纯白的一整屏，用户分不清"在加载"和"坏了"。
 * 骨架给出结构预期（顶栏 + 地图 + 右侧面板），加载完成后替换。
 *
 * 只用 CSS 动画，不引第三方组件：整个项目零运行时 UI 依赖是既定约束。
 */
export function BootSkeleton() {
  return (
    <div className="boot-skeleton" role="status" aria-live="polite">
      <span className="sr-only">正在加载地图数据…</span>
      <div className="boot-bar">
        <div className="skeleton-block short" />
        <div className="skeleton-block" />
      </div>
      <div className="boot-body">
        <div className="boot-map" />
        <div className="boot-panel">
          <div className="skeleton-line" style={{ width: '55%' }} />
          <div className="skeleton-line" style={{ width: '80%' }} />
          <div className="skeleton-block" style={{ height: 120 }} />
          <div className="skeleton-line" style={{ width: '40%' }} />
          <div className="skeleton-line" style={{ width: '70%' }} />
        </div>
      </div>
      <div className="boot-hint">正在加载行政区边界与景点数据，首次打开可能需要几秒…</div>
    </div>
  );
}