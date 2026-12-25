/**
 * 轻量参数解析器 —— 无第三方依赖。
 *
 * 为什么不引入 commander/yargs：HARNESS.md 的原版 harness 用 Click，但本项目已有
 * Express/TS 依赖树，为一个无状态查询 CLI 引入额外依赖并不划算。这里实现解析器
 * 所需的最小子集，保持零依赖。
 *
 * 设计要点：不做"命令 vs 位置参数"的自动猜测。所有非选项 token 一律进 positional，
 * 由 index.ts 的分发器按已知命令表做最长前缀匹配。这样行为确定，不会误判。
 */

/** 解析结果 */
export interface ParsedArgs {
  /** 非选项 token（按出现顺序，含命令路径与命令参数） */
  positional: string[];
  /** 长选项 --key value 或 --key=value；未声明的选项记为 true */
  options: Record<string, string | boolean>;
}

/** 选项规格：声明每个选项接收值还是布尔开关 */
export interface OptionSpec {
  /** 接收值的选项名（不含 --） */
  value?: string[];
  /** 布尔开关选项名 */
  flag?: string[];
}

const LONG = /^--([a-zA-Z][\w-]*)(?:=(.*))?$/;
const SHORT = /^-([a-zA-Z])$/;

/** 解析 argv。遇到 `--` 后其后的 token 全部进 positional */
export function parseArgs(argv: string[], spec: OptionSpec = {}): ParsedArgs {
  const valueSet = new Set(spec.value ?? []);

  const positional: string[] = [];
  const options: Record<string, string | boolean> = {};

  let i = 0;
  let literal = false; // 是否已进入 "--" 之后

  while (i < argv.length) {
    const tok = argv[i];

    if (literal) {
      positional.push(tok);
      i += 1;
      continue;
    }
    if (tok === '--') {
      literal = true;
      i += 1;
      continue;
    }

    const long = LONG.exec(tok);
    if (long) {
      const [, key, inlineVal] = long;
      if (inlineVal !== undefined) {
        options[key] = inlineVal;
      } else if (valueSet.has(key)) {
        // 下一个非选项 token 作为值；缺失则记空串，由调用方校验
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) {
          options[key] = next;
          i += 1;
        } else {
          options[key] = '';
        }
      } else {
        // 未声明的选项当布尔开关（宽容处理，避免拼写差异直接崩溃）
        options[key] = true;
      }
      i += 1;
      continue;
    }

    const short = SHORT.exec(tok);
    if (short) {
      options[short[1]] = true;
      i += 1;
      continue;
    }

    positional.push(tok);
    i += 1;
  }

  return { positional, options };
}

/** 取字符串选项值，未提供返回 undefined */
export function optString(opts: Record<string, string | boolean>, key: string): string | undefined {
  const v = opts[key];
  if (typeof v !== 'string') return undefined;
  return v;
}

/** 取数值选项值，非法返回 undefined */
export function optNumber(opts: Record<string, string | boolean>, key: string): number | undefined {
  const s = optString(opts, key);
  if (s === undefined || s === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/** 取布尔选项值（`--flag`、`--flag=true`、`--flag=1` 均为真） */
export function optBool(opts: Record<string, string | boolean>, key: string): boolean {
  const v = opts[key];
  if (v === undefined) return false;
  if (v === true) return true;
  const s = String(v).toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === '';
}

/** 取逗号分隔的列表选项 */
export function optList(opts: Record<string, string | boolean>, key: string): string[] | undefined {
  const s = optString(opts, key);
  if (s === undefined || s === '') return undefined;
  const list = s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  return list.length > 0 ? list : undefined;
}

/** 取必填的位置参数，越界时抛出带用法提示的错误 */
export function requirePositional(positional: string[], index: number, name: string, usage: string): string {
  const v = positional[index];
  if (v === undefined || v === '') {
    throw new CliUsageError(`缺少参数 <${name}>`, usage);
  }
  return v;
}

/** 参数校验失败（用法错误，退出码 2） */
export class CliUsageError extends Error {
  readonly usage: string | undefined;
  constructor(message: string, usage?: string) {
    super(message);
    this.name = 'CliUsageError';
    this.usage = usage;
  }
}
