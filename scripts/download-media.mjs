/**
 * 图片下载工具 —— 把远端真实图片下载到 data/media/attractions/<id>/ 本地。
 * 用法：node scripts/download-media.mjs <景点id> <图片URL...>
 *
 * 合规：只下载"采集子代理核实过的官方/权威公开来源"图片。
 * 下载成功后返回本地路径，供 build-attraction-data.mjs 写入。
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const MEDIA_DIR = join(ROOT, 'data', 'media', 'attractions');

const [, , id, ...urls] = process.argv;
if (!id || urls.length === 0) {
  console.error('用法: node scripts/download-media.mjs <景点id> <URL...>');
  process.exit(1);
}

const targetDir = join(MEDIA_DIR, id);
mkdirSync(targetDir, { recursive: true });

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

let ok = 0;
for (let i = 0; i < urls.length; i++) {
  const url = urls[i];
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(20000),
      headers: { 'User-Agent': UA, Referer: 'https://www.google.com/' },
      redirect: 'follow',
    });
    if (!res.ok) {
      console.log(`  ✗ #${i + 1} HTTP ${res.status}: ${url.slice(0, 70)}`);
      continue;
    }
    const ct = res.headers.get('content-type') || '';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 5000) {
      console.log(`  ✗ #${i + 1} 太小(${buf.length}B)，疑似非图片: ${url.slice(0, 70)}`);
      continue;
    }
    const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : extname(url).split('?')[0] || 'jpg';
    const safeExt = ['.jpg', '.png', '.webp', '.jpeg'].includes(ext) ? ext : '.jpg';
    const file = `${id}-${i + 1}${safeExt}`;
    writeFileSync(join(targetDir, file), buf);
    console.log(`  ✓ #${i + 1} ${file} (${(buf.length / 1024).toFixed(0)}KB) ← ${url.slice(0, 70)}`);
    ok++;
  } catch (e) {
    console.log(`  ✗ #${i + 1} 下载失败: ${e.message.slice(0, 60)} ← ${url.slice(0, 60)}`);
  }
}

console.log(`\n完成：${ok}/${urls.length} 张已本地化到 data/media/attractions/${id}/`);
process.exit(ok > 0 ? 0 : 1);
