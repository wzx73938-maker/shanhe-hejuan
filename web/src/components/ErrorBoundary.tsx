import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}
interface State {
  hasError: boolean;
  message: string;
}

/**
 * 全局错误边界 —— 捕获渲染期异常，显示友好恢复界面而非白屏"闪退"。
 * 用户点击"重新加载"即可恢复（hash 路由状态保留）。
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(err: Error): State {
    return { hasError: true, message: err.message };
  }

  componentDidCatch(err: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary] 渲染异常:', err.message, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 16,
          background: '#10151d',
          color: '#e6e8eb',
          zIndex: 9999,
          textAlign: 'center',
          padding: 24,
        }}
      >
        <div style={{ fontSize: 40 }}>🗺️</div>
        <h2 style={{ margin: 0 }}>页面遇到了一个小问题</h2>
        <p style={{ color: '#9aa4b2', maxWidth: 420, lineHeight: 1.6 }}>
          您的地图数据完好，点击下方按钮即可恢复使用。
        </p>
        <button
          className="btn"
          style={{ padding: '10px 28px', fontSize: 15 }}
          onClick={() => window.location.reload()}
        >
          重新加载
        </button>
        <details style={{ color: '#5c6875', fontSize: 12, maxWidth: 480 }}>
          <summary style={{ cursor: 'pointer' }}>技术详情</summary>
          <pre style={{ whiteSpace: 'pre-wrap', textAlign: 'left' }}>{this.state.message}</pre>
        </details>
      </div>
    );
  }
}
