/**
 * 图片压缩（部署体积优化）：data/media 下 JPEG → quality 82 + 宽 1600 上限。
 * PNG 保持原样（界面/小图标）。原地覆盖，压缩前将原图移至 data/media-raw-backup/（可删）。
 * 运行：node scripts/compress-media.mjs
 */
import { readdirSync, statSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const ROOT = new URL('../data/media', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const BACKUP = new URL('../data/media-raw-backup', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
mkdirSync(BACKUP, { recursive: true });

let done = 0, saved = 0, skipped = 0;
const walk = async (dir) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    const rel = p.slice(ROOT.length + 1);
    if (existsSync(join(BACKUP, rel))) skipped++;
    let isDir = false;
    try { statSync(p).isDirectory() && (isDir = true); } catch { continue; }
    if (isDir) { await walk(p); continue; }
    if (!/\.(jpe?g)$/i.test(f)) continue;
    const before = statSync(p).size;
    try {
      const buf = await sharp(p)
        .resize({ width: 1600, withoutEnlargement: true })
        .jpeg({ quality: 82, progressive: true, mozjpeg: true })
        .toBuffer();
      if (buf.length >= before) continue; // 压不动就保持原样
      // 备份原图（若未备份过）再覆盖
      const bk = join(BACKUP, rel);
      if (!existsSync(bk)) {
        mkdirSync(join(bk, '..'), { recursive: true });
        renameSync(p, bk);
      }
      const { writeFileSync } = await import('node:fs');
      writeFileSync(p, buf);
      saved += before - buf.length;
      done++;
    } catch {
      /* 跳过无法解码的文件 */
    }
  }
};
await walk(ROOT);
console.log(`压缩完成：${done} 张，省 ${(saved / 1024 / 1024).toFixed(0)}MB（原图备份在 data/media-raw-backup/，确认线上无误后可删）`);
