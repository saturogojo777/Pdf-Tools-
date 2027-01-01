/**
 * Small LRU used for open pdf.js documents.
 *
 * Plain `Map` semantics (insertion order = recency) with a hard cap and an eviction callback,
 * so the owner decides what "release" means for its value type.
 */
export class LruCache<K, V> {
  private readonly map = new Map<K, V>();

  constructor(
    private readonly limit: number,
    private readonly onEvict?: (key: K, value: V) => void,
  ) {
    if (limit < 1) throw new Error('LruCache limit must be at least 1');
  }

  get size(): number {
    return this.map.size;
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  /** Reads and marks the entry as most-recently-used. */
  get(key: K): V | undefined {
    const value = this.map.get(key);
    if (value === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  /** Reads without changing recency (peek for inspection/tests). */
  peek(key: K): V | undefined {
    return this.map.get(key);
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.limit) {
      const oldest = this.map.keys().next();
      if (oldest.done) return;
      const evicted = this.map.get(oldest.value) as V;
      this.map.delete(oldest.value);
      this.onEvict?.(oldest.value, evicted);
    }
  }

  delete(key: K): boolean {
    return this.map.delete(key);
  }

  clear(): void {
    const entries = [...this.map.entries()];
    this.map.clear();
    for (const [key, value] of entries) this.onEvict?.(key, value);
  }

  keys(): K[] {
    return [...this.map.keys()];
  }
}
