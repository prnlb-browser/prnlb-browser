/** Deduplicates concurrent loads. Invalidation also discards work already in flight. */
export class AsyncCache<T> {
  private pending: Promise<T> | undefined;
  private revision = 0;

  invalidate(): void {
    ++this.revision;
    this.pending = undefined;
  }

  async get(load: () => Promise<T>): Promise<T> {
    for (;;) {
      const revision = this.revision;
      const pending = this.pending ??= Promise.resolve().then(load);
      let value: T;
      try {
        value = await pending;
      } catch (error) {
        if (this.revision !== revision) continue;
        if (this.pending === pending) this.pending = undefined;
        throw error;
      }
      if (this.pending === pending) return value;
      // A change arrived during this load: join/start the latest calculation.
    }
  }
}
