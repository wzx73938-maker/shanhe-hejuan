/**
 * 启动图标构建：assets/travel-map.svg → 多尺寸 ICO + 预览 PNG。
 * ICO 用 PNG 压缩条目（Windows Vista 及以上支持），16~256 各一档，
 * 保证桌面快捷方式、任务栏、资源管理器大图标视图都清晰。
 * 运行：node scripts/build-icon.mjs
 */
import sharp from 'sharp';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SIZES = [256, 128, 64, 48, 32, 16];
const svg = readFileSync(join(ROOT, 'assets', 'travel-map.svg'));

const images = [];
for (const size of SIZES) {
  const png = await sharp(svg, { density: 96 })
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
  images.push({ size, png });
}

// 大图预览，方便写交接文档 / 做提交材料
await sharp(svg, { density: 96 }).resize(512, 512).png()
  .toFile(join(ROOT, 'assets', 'travel-map-512.png'));

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);              // reserved
header.writeUInt16LE(1, 2);              // type = icon
header.writeUInt16LE(images.length, 4);  // count

const directory = Buffer.alloc(16 * images.length);
let offset = 6 + 16 * images.length;
images.forEach(({ size, png }, i) => {
  const o = 16 * i;
  const dimension = size >= 256 ? 0 : size; // 256 在 ICO 里编码为 0
  directory.writeUInt8(dimension, o);
  directory.writeUInt8(dimension, o + 1);
  directory.writeUInt8(0, o + 2);          // palette colors
  directory.writeUInt8(0, o + 3);          // reserved
  directory.writeUInt16LE(1, o + 4);       // color planes
  directory.writeUInt16LE(32, o + 6);      // bits per pixel
  directory.writeUInt32LE(png.length, o + 8);
  directory.writeUInt32LE(offset, o + 12);
  offset += png.length;
});

const ico = Buffer.concat([header, directory, ...images.map((x) => x.png)]);
writeFileSync(join(ROOT, 'assets', 'travel-map.ico'), ico);
writeFileSync(join(ROOT, 'web', 'public', 'favicon.ico'), ico);
console.log(`图标生成完成：${SIZES.join('/')}px，${ico.length} 字节`);
