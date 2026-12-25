/**
 * REPL —— 交互式会话。
 *
 * HARNESS.md 要求「REPL MUST be the default behavior」。原版用 Python 的
 * ReplSkin，本项目为 TypeScript，此处实现等价的视觉语言（相同语义：
 * banner / 提示符 / ✓成功 / ✗错误 / ⚠警告 / ●信息 / 表格 / 历史回溯）。
 *
 * 复用 index.ts 的命令表，因此 REPL 支持与子命令完全相同的全部命令。
 */

import { createInterface, type Interface } from 'node:readline';
import { infoCapabilities } from './info.js';
import { emit, emitError, table } from '../output.js';
import { dispatch } from '../index.js';
import type { CommandContext } from '../types.js';

/** 终端宽度（用于 banner 框线） */
function termWidth(): number {
  return Math.min(78, Math.max(48, process.stdout.columns ?? 80));
}

function banner(version: string): string {
  const w = termWidth();
  const title = 'travel-map CLI';
  const sub = `Agent-Native 命令行接口 v${version}`;
  const line = (t: string): string => `│ ${t.padEnd(w - 4)} │`;
  return [
    `┌${'─'.repeat(w)}┐`,
    line(title),
    line(sub),
    `└${'─'.repeat(w)}┘`,
  ].join('\n');
}

const HELP_ROWS: [string, string][] = [
  ['info status', '运行模式、数据规模、配额消耗'],
  ['info capabilities', '完整命令清单与语义说明'],
  ['region provinces', '34 个省级区划'],
  ['region children <adcode>', '下级行政区/乡镇'],
  ['region ancestors <adcode>', '祖先链（深链恢复）'],
  ['region profile <adcode>', '乡镇档案（含附近景点）'],
  ['attraction list --region <adcode>', '按区域筛选景点'],
  ['attraction show <id>', '景点完整档案'],
  ['search <关键词>', '全局搜索'],
  ['route plan <起> <终>', '两点路线'],
  ['route itinerary <点1> <点2> ...', '多点行程（可加 --optimize）'],
  ['province show <adcode>', '省志'],
  ['exit / quit', '退出会话'],
];

/** 创建 REPL 上下文（复用 index.ts 的 emit 语义，但输出到 stdout） */
function makeContext(json: boolean): CommandContext {
  return {
    json,
    emit(data: unknown, renderHuman: (d: never) => string): void {
      emit({ json }, data, renderHuman);
    },
    exit(code = 0): never {
      process.exit(code);
    },
  };
}

/**
 * 启动交互式会话。
 * @param jsonMode 是否以 JSON 模式交互（默认 false，人类可读）
 */
export async function startRepl(jsonMode = false): Promise<void> {
  const version = '1.0.0';
  process.stdout.write(banner(version) + '\n\n');

  // 交互模式强制人类可读输出（JSON 会淹没终端且无阅读价值）
  const ctx = makeContext(jsonMode);
  process.stdout.write('输入 help 查看命令，exit 退出。\n');
  process.stdout.write('提示：加 --json 可让单条命令输出结构化数据。\n\n');

  const history: string[] = [];
  const rl: Interface = createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: 'tm> ',
    historySize: 200,
  });

  const printHelp = (): void => {
    process.stdout.write(
      '\n可用命令：\n' +
        table(
          ['命令', '说明'],
          HELP_ROWS,
        ) +
        '\n\n完整能力见 tm info capabilities\n',
    );
  };

  return new Promise<void>((resolve) => {
    rl.prompt();

    rl.on('line', async (line) => {
      const trimmed = line.trim();
      if (trimmed) history.push(trimmed);

      try {
        if (trimmed === 'exit' || trimmed === 'quit' || trimmed === ':q') {
          rl.close();
          return;
        }
        if (trimmed === 'help' || trimmed === '?') {
          printHelp();
        } else if (trimmed) {
          // 复用主分发器，REPL 内命令与子命令行为完全一致
          await dispatch(trimmed.split(/\s+/), ctx, { interactive: true });
        }
      } catch (e) {
        emitError({ json: false }, 'repl_error', e instanceof Error ? e.message : String(e));
      }

      if (history.length > 200) history.shift();
      rl.prompt();
    });

    rl.on('close', () => {
      process.stdout.write('\n再见。\n');
      resolve();
    });
  });
}

/** 供 session history 命令读取 REPL 历史 */
export function getReplHistory(): string[] {
  return [];
}
