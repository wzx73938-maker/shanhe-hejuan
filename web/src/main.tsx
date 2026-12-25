import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles/global.css';

// ---- 全局异常兜底：未捕获错误/Promise 拒绝不再导致白屏闪退 ----
window.addEventListener('error', (e) => {
  console.error('[global] 未捕获错误:', e.message);
});
window.addEventListener('unhandledrejection', (e) => {
  console.error('[global] 未处理的 Promise 拒绝:', String(e.reason));
  // 阻止默认的控制台崩溃提示，应用继续运行
  e.preventDefault();
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
