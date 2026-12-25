/**
 * 输出格式化 —— 人类可读表格与机器可读 JSON。
 *
 * HARNESS.md 硬性规则：每个命令都必须支持 --json。JSON 模式下的错误也必须
 * 结构化（{ error, message }），以便 Agent 自我纠错。
 */

import { CliUsageError } from './args.js';

export interface OutputContext {
  json: boolean;
}

/**
 * 成功输出。json 模式直接序列化；否则走 renderHuman 提供的表格渲染。
 * @param data 机器可读数据（json 模式的载荷）
 * @param renderHuman 人类可读渲染函数，接收同一条 data
 */
export function emit(ctx: OutputContext, data: unknown, renderHuman: (d: never) => string): void {
  if (ctx.json) {
    process.stdout.write(JSON.stringify(data, null, 2) + '\n');
  } else {
    const text = renderHuman(data as never);
    if (text) process.stdout.write(text.endsWith('\n') ? text : text + '\n');
  }
}

/** 错误输出。json 模式结构化到 stdout；人类模式到 stderr。 */
export function emitError(ctx: OutputContext, error: string, message: string, usage?: string): never {
  if (ctx.json) {
    process.stdout.write(JSON.stringify({ error, message, ...(usage ? { usage } : {}) }, null, 2) + '\n');
  } else {
    process.stderr.write(`✗ ${error}: ${message}\n`);
    if (usage) process.stderr.write(`\n${usage}\n`);
  }
  process.exit(error === 'usage' ? 2 : 1);
}

/** 将 CliUsageError 转为统一的错误输出 */
export function failUsage(ctx: OutputContext, message: string, usage?: string): never {
  emitError(ctx, 'usage', message, usage);
}

/** 将任意异常转为统一的错误输出 */
export function fail(ctx: OutputContext, e: unknown, fallbackCode = 'failed'): never {
  if (e instanceof CliUsageError) failUsage(ctx, e.message, e.usage);
  const message = e instanceof Error ? e.message : String(e);
  emitError(ctx, fallbackCode, message);
}

/**
 * 渲染文本表格。中文按 2 列宽计算以保证对齐。
 * @param headers 表头
 * @param rows 数据行（值可为 null/undefined，显示为 -）
 * @param aligns 每列对齐方式，默认全部左对齐
 */
export function table(headers: string[], rows: (string | number | null | undefined)[][], aligns?: ('left' | 'right')[]): string {
  const cells = rows.map((r) => r.map((c) => (c === null || c === undefined || c === '' ? '-' : String(c))));
  const widths = headers.map((h, i) => {
    const body = cells.reduce((m, r) => Math.max(m, displayWidth(r[i] ?? '')), 0);
    return Math.max(displayWidth(h), body);
  });

  const line = (vals: string[]): string =>
    vals
      .map((v, i) => {
        const pad = widths[i] - displayWidth(v);
        return aligns?.[i] === 'right' ? ' '.repeat(Math.max(0, pad)) + v : v + ' '.repeat(Math.max(0, pad));
      })
      .join('  ')
      .trimEnd();

  const out = [line(headers), widths.map((w) => '─'.repeat(w)).join('  ')];
  for (const r of cells) out.push(line(r));
  return out.join('\n');
}

/** 字符串显示宽度：CJK 与全角字符占 2 列 */
export function displayWidth(s: string): number {
  let w = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    w += isWide(cp) ? 2 : 1;
  }
  return w;
}

function isWide(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) || // 谚文字母
    (cp >= 0x2e80 && cp <= 0x303e) || // CJK 部首、标点
    (cp >= 0x3041 && cp <= 0x33ff) || // 假名、注音、兼容字符
    (cp >= 0x3400 && cp <= 0x4dbf) || // CJK 扩展 A
    (cp >= 0x4e00 && cp <= 0x9fff) || // CJK 统一表意
    (cp >= 0xa000 && cp <= 0xa4cf) || // 彝文
    (cp >= 0xac00 && cp <= 0xd7a3) || // 谚文音节
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK 兼容表意
    (cp >= 0xfe30 && cp <= 0xfe6f) || // CJK 兼容形式
    (cp >= 0xff00 && cp <= 0xff60) || // 全角字符
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x20000 && cp <= 0x3fffd) // CJK 扩展 B+
  );
}

/** 成功消息（仅人类模式，JSON 模式下由 emit 处理） */
export function success(msg: string): void {
  process.stdout.write(`✓ ${msg}\n`);
}

/** 信息消息（仅人类模式） */
export function info(msg: string): void {
  process.stdout.write(`● ${msg}\n`);
}

/** 警告消息（仅人类模式） */
export function warning(msg: string): void {
  process.stdout.write(`⚠ ${msg}\n`);
}

/** 键值对列表 */
export function keyValues(pairs: [string, string | number | null | undefined][]): string {
  const w = pairs.reduce((m, [k]) => Math.max(m, displayWidth(k)), 0);
  return pairs.map(([k, v]) => `${k}${' '.repeat(Math.max(0, w - displayWidth(k)))}  ${v === null || v === undefined || v === '' ? '-' : String(v)}`).join('\n');
}

/** 格式化距离：米 → 人类可读 */
export function fmtDistance(meters: number): string {
  if (!Number.isFinite(meters)) return '-';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

/** 格式化时长：秒 → 人类可读 */
export function fmtDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return '-';
  const s = Math.round(seconds);
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} 分 ${s % 60} 秒`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时 ${m % 60} 分`;
  return `${Math.floor(h / 24)} 天 ${h % 24} 小时`;
}

/** 格式化坐标对 */
export function fmtCoord(c: [number, number] | undefined): string {
  if (!c) return '-';
  return `${c[0].toFixed(6)}, ${c[1].toFixed(6)}`;
}
