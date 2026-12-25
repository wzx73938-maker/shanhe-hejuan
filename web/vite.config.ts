import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * 入口资源分享码注入：构建产物 index.html 里的 JS/CSS 引用改为由内联 bootloader 动态创建，
 * 加载时把入口 URL 的 ?sharecode= 附加到资源 URL 上（平台 edge 会拦截不带 sharecode 的子资源）。
 * 本地开发无 sharecode 时行为不变。
 */
function sharecodeBoot() {
  return {
    name: 'sharecode-boot',
    transformIndexHtml: {
      order: 'post' as const,
      handler(html: string) {
        const js: string[] = [];
        const css: string[] = [];
        const out = html
          .replace(/<script[^>]*\btype="module"[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g, (_m, src: string) => {
            js.push(src);
            return '';
          })
          .replace(/<link[^>]*\brel="modulepreload"[^>]*>/g, '')
          .replace(/<link[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"[^>]*>/g, (_m, href: string) => {
            css.push(href);
            return '';
          });
        const boot =
          `<script>(function(){var m=location.search.match(/[?&]sharecode=([^&]+)/);` +
          `var sc=m?'?sharecode='+encodeURIComponent(m[1]):'';` +
          `[${css.map((h) => JSON.stringify(h)).join(',')}].forEach(function(h){var l=document.createElement('link');` +
          `l.rel='stylesheet';l.href=h+sc;document.head.appendChild(l);});` +
          `[${js.map((s) => JSON.stringify(s)).join(',')}].forEach(function(s){var e=document.createElement('script');` +
          `e.type='module';e.src=s+sc;document.head.appendChild(e);});})();</script>`;
        return out.replace('</head>', `${boot}</head>`);
      },
    },
  };
}

// 前端 dev server 代理到后端，且代理高德 /_AMapService 走服务端
export default defineConfig({
  plugins: [react(), sharecodeBoot()],
  server: {
    port: 5173,
    // 默认只监听 IPv6 ::1：在关闭 IPv6 或把 localhost 解析成 127.0.0.1 的电脑上
    // 网页会直接连不上。监听双栈，保证任何机器都能打开。
    host: true,
    // 端口被占用时立刻失败，而不是悄悄换到 5174 —— 启动器在等 5173，
    // 静默换端口会造成"服务明明起来了却一直显示未就绪"。
    strictPort: true,
    // 用明确的 IPv4 回环，避免 localhost 在 ::1 / 127.0.0.1 之间解析漂移。
    proxy: {
      '/api': 'http://127.0.0.1:5178',
      '/media': 'http://127.0.0.1:5178',
      '/_AMapService': 'http://127.0.0.1:5178',
    },
  },
  // 预声明：避免运行时重新优化触发批量删除临时目录
  optimizeDeps: { include: ["three", "three/examples/jsm/controls/OrbitControls.js"] },
  build: {
    outDir: 'dist',
    sourcemap: true,
    // 沙箱环境下 emptyDir 的删除操作会被回收站拦截导致构建失败，改为覆盖写
    emptyOutDir: false,
  },
});
