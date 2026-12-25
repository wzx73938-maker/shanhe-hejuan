import { dismiss, useToasts } from '../store/toast';

/**
 * 全局提示条宿主。
 *
 * 之前所有反馈都靠面板里的内联红字或 console：用户点了"加入行程"却看不到
 * 任何反应，不知道到底存没存上。把提示抽到全局、并且不阻塞面板交互，
 * 是最小成本的"操作有回音"。
 *
 * 无障碍：`aria-live="polite"` 让读屏用户在操作后能听到结果而不被打断。
 */
export function ToastHost() {
  const toasts = useToasts();
  if (toasts.length === 0) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          <span>{t.text}</span>
          <button className="toast-close" onClick={() => dismiss(t.id)} aria-label="关闭提示">
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}