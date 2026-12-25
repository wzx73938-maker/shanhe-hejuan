/**
 * LRU 缓存 —— 为高德 API 结果、区域边界等提供内存缓存，降低配额消耗。
 */
export class LRUCache<K extends string, V> {
  private map = new Map<string, V>();
  private readonly max: number;

  constructor(max = 200) {
    this.max = max;
  }

  get(key: K): V | undefined {
    const hit = this.map.get(key);
    if (hit === undefined) return undefined;
    // LRU：命中的 key 移到末尾
    this.map.delete(key);
    this.map.set(key, hit);
    return hit;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}

/** 全局缓存单例 */
export const cache = {
  /** 高德路线/距离结果，key = `route:${mode}:${origin}|${dest}` */
  route: new LRUCache<string, unknown>(300),
  /** 行政区子级结果，key = adcode */
  regions: new LRUCache<string, unknown>(100),
  /** 景点筛选结果，key = 序列化 filter */
  attractions: new LRUCache<string, unknown>(200),
};
