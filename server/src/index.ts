import { createApp } from './app.js';
import { config } from './config.js';

// ---- 进程级韧性：未捕获异常不退出（记录并继续），避免偶发异常导致整站"闪退" ----
process.on('uncaughtException', (err) => {
  console.error('[server] uncaughtException（已兜底，服务继续运行）:', err.message);
});
process.on('unhandledRejection', (reason) => {
  console.error('[server] unhandledRejection（已兜底，服务继续运行）:', String(reason));
});

const app = createApp();

// 部署环境（沙箱/云托管）通过 PORT 注入端口；绑定 0.0.0.0 以接受反向代理转发
const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`[travel-map] server listening on http://0.0.0.0:${config.port}`);
  console.log(`[travel-map] mode: ${config.isMock ? 'MOCK (无高德 Key)' : 'REAL (高德 API)'}`);
});

// 监听失败（如端口被占）必须退出进程——让 tsx watch / 桌面启动器可重试，
// 不能被全局 uncaughtException 兜底吞掉后变成"半死"僵尸服务
server.on('error', (err: NodeJS.ErrnoException) => {
  console.error(`[server] listen 失败: ${err.code ?? err.message}，进程退出以便重启`);
  process.exit(1);
});

// keep-alive 稳定性：Node 默认 5 秒就关空闲连接，客户端复用到"半死"连接会
// 偶发 ECONNRESET（表现为请求瞬间失败）。拉长到 65 秒并留出 header 解析余量。
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

// 优雅退出（Ctrl+C / 桌面端关闭）：先停接新请求，超时强退
function shutdown(signal: string) {
  console.log(`[server] 收到 ${signal}，正在关闭…`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
