/**
 * geo 命令组 —— 世界视角地理要素。
 *
 * 数据源 data/geo/*.json。服务端 app.ts:64-89 直接读这些文件（无 lib 封装），
 * CLI 同样直接读盘，行为一致。
 *
 * 注意：rivers.json 有 2.8MB，默认只输出统计摘要；需要完整数据请用 --json
 * 或 --full（会输出完整 GeoJSON，体积较大）。
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { optBool, optString } from '../args.js';
import { table, warning } from '../output.js';
import type { CommandContext } from '../types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..', '..', '..', '..');

interface GeoFeature {
  type?: string;
  /** GeoJSON Feature */
  properties?: Record<string, unknown>;
  features?: GeoFeature[];
  geometry?: { type?: string; coordinates?: unknown };
}

function loadGeo(file: string): unknown | null {
  const abs = join(PROJECT_ROOT, 'data', 'geo', file);
  if (!existsSync(abs)) return null;
  try {
    return JSON.parse(readFileSync(abs, 'utf-8'));
  } catch {
    return null;
  }
}

function fileSizeKb(file: string): number {
  try {
    return Math.round(statSync(join(PROJECT_ROOT, 'data', 'geo', file)).size / 1024);
  } catch {
    return 0;
  }
}

/** 统计 GeoJSON 的要素数与名称（兼容 FeatureCollection / Feature / 裸数组） */
function summarize(data: unknown): { count: number; names: string[]; type: string } {
  if (!data) return { count: 0, names: [], type: 'missing' };
  if (Array.isArray(data)) {
    const names = data
      .map((f) => (f as GeoFeature)?.properties?.name ?? (f as GeoFeature)?.properties?.NAME ?? (f as GeoFeature)?.properties?.['名称'])
      .filter((n): n is string => typeof n === 'string');
    return { count: data.length, names, type: 'array' };
  }
  const obj = data as GeoFeature;
  if (Array.isArray(obj.features)) {
    const names = obj.features
      .map((f) => f?.properties?.name ?? f?.properties?.NAME ?? f?.properties?.['名称'])
      .filter((n): n is string => typeof n === 'string');
    return { count: obj.features.length, names, type: obj.type ?? 'FeatureCollection' };
  }
  if (obj.type === 'Feature') {
    const n = obj.properties?.name;
    return { count: 1, names: typeof n === 'string' ? [n] : [], type: 'Feature' };
  }
  return { count: 0, names: [], type: obj.type ?? 'unknown' };
}

/** tm geo water —— 河流与湖泊 */
export function geoWater(ctx: CommandContext, _args: string[], opts: Record<string, string | boolean>): void {
  const full = optBool(opts, 'full');
  const rivers = loadGeo('rivers.json');
  const lakes = loadGeo('lakes.json');
  const rs = summarize(rivers);
  const ls = summarize(lakes);

  if (full) {
    ctx.emit({ rivers, lakes, count: { rivers: rs.count, lakes: ls.count } }, () => {
      warning('已输出完整 GeoJSON，体积较大');
      return `河流 ${rs.count} 条，湖泊 ${ls.count} 条（完整数据已输出到 stdout）`;
    });
    return;
  }

  const data = {
    rivers: { count: rs.count, names: rs.names.slice(0, 50), fileKb: fileSizeKb('rivers.json') },
    lakes: { count: ls.count, names: ls.names.slice(0, 50), fileKb: fileSizeKb('lakes.json') },
  };
  ctx.emit(data, () => {
    const lines: string[] = [];
    lines.push(`河流：${rs.count} 条（${data.rivers.fileKb} KB）`);
    if (rs.names.length > 0) {
      lines.push(`  ${rs.names.slice(0, 20).join('、')}${rs.count > 20 ? ' …' : ''}`);
    }
    lines.push('', `湖泊：${ls.count} 条（${data.lakes.fileKb} KB）`);
    if (ls.names.length > 0) {
      lines.push(`  ${ls.names.slice(0, 20).join('、')}${ls.count > 20 ? ' …' : ''}`);
    }
    lines.push('', '（完整 GeoJSON 用 --full 或 --json）');
    return lines.join('\n');
  });
}

/** tm geo terrain —— 地形与海域 */
export function geoTerrain(ctx: CommandContext): void {
  const terrain = loadGeo('terrain.json');
  const marine = loadGeo('marine.json');
  const ts = summarize(terrain);
  const ms = summarize(marine);

  const data = {
    terrain: { count: ts.count, names: ts.names.slice(0, 50), fileKb: fileSizeKb('terrain.json') },
    marine: { count: ms.count, names: ms.names.slice(0, 50), fileKb: fileSizeKb('marine.json') },
  };
  ctx.emit(data, () => {
    const lines: string[] = [];
    lines.push(`地形要素：${ts.count} 条（${data.terrain.fileKb} KB）`);
    if (ts.names.length > 0) lines.push(`  ${ts.names.slice(0, 20).join('、')}${ts.count > 20 ? ' …' : ''}`);
    lines.push('', `海域标注：${ms.count} 条（${data.marine.fileKb} KB）`);
    if (ms.names.length > 0) lines.push(`  ${ms.names.slice(0, 20).join('、')}${ms.count > 20 ? ' …' : ''}`);
    lines.push('', '（完整 GeoJSON 用 --json）');
    return lines.join('\n');
  });
}

/** tm geo list —— 列出所有地理数据文件 */
export function geoList(ctx: CommandContext): void {
  const files = ['rivers.json', 'lakes.json', 'terrain.json', 'marine.json'];
  const rows = files.map((f) => {
    const abs = join(PROJECT_ROOT, 'data', 'geo', f);
    const exists = existsSync(abs);
    return [f, exists ? `${fileSizeKb(f)} KB` : '-', exists ? summarize(loadGeo(f)).count : 0];
  });
  const data = { files: rows.map(([f, s, c]) => ({ file: f, size: s, features: c })) };
  ctx.emit(data, () =>
    [
      '地理数据文件：',
      '',
      table(['文件', '大小', '要素数'], rows, ['left', 'right', 'right']),
    ].join('\n'),
  );
}
