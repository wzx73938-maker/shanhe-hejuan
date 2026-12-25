import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * 项目根目录（travel-map/）——统一探测，兼容 src(tsx) / dist(node) 两种运行深度，
 * 以及部署时目录整体拷贝的情况。优先环境变量 TRAVEL_MAP_ROOT。
 */
export const PROJECT_ROOT: string = (() => {
  const cands = [
    process.env.TRAVEL_MAP_ROOT,
    join(__dirname, '..', '..', '..'),
    join(__dirname, '..', '..', '..', '..'),
  ].filter(Boolean) as string[];
  for (const c of cands) {
    if (existsSync(join(c, 'data', 'attractions', 'attractions.json'))) return c;
  }
  return cands[0];
})();
