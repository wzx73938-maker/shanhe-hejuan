/**
 * CLI 共享类型定义。
 */

import type { OutputContext } from './output.js';

/**
 * 命令执行上下文。
 * 传入命令体而非直接写 stdout，便于测试时捕获输出。
 */
export interface CommandContext extends OutputContext {
  /**
   * 输出数据。
   * @param data 机器可读载荷（--json 模式直接序列化）
   * @param renderHuman 人类可读渲染
   */
  emit(data: unknown, renderHuman: (d: never) => string): void;
  /** 退出（默认码 0） */
  exit(code?: number): never;
}

/** 命令处理函数签名 */
export type CommandHandler = (ctx: CommandContext, args: string[], opts: Record<string, string | boolean>) => void | Promise<void>;

/** 命令表条目 */
export interface CommandSpec {
  /** 完整命令路径，如 ['region', 'children'] */
  path: string[];
  /** 一行说明 */
  summary: string;
  /** 参数说明（用于生成 usage） */
  usage?: string;
  /** 该命令接收值的选项名 */
  valueOptions?: string[];
  /** 该命令的布尔开关选项名 */
  flagOptions?: string[];
  /** 处理函数 */
  handler: CommandHandler;
  /** 该命令可用的子命令（用于 help 提示） */
  subcommands?: string[];
}
