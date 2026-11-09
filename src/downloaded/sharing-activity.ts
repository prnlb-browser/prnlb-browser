// Browser presence expires even when a tab or network disappears without a goodbye.
export class SharingActivity {
  private readonly clients = new Map<string, number>();
  private readonly transfers = new Set<object>();
  private readonly listeners = new Set<(active: boolean) => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private active = false;

  subscribe(listener: (active: boolean) => void): () => void {
    this.listeners.add(listener);
    listener(this.active);
    return () => { this.listeners.delete(listener); };
  }

  heartbeat(client: string): void {
    this.clients.set(client, Date.now() + 90_000);
    this.update();
  }

  leave(client: string): void {
    this.clients.delete(client);
    this.update();
  }

  transfer(): () => void {
    const token = {};
    this.transfers.add(token);
    this.update();
    return () => { this.transfers.delete(token); this.update(); };
  }

  clear(): void {
    this.clients.clear();
    this.transfers.clear();
    this.update();
  }

  private update(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const now = Date.now();
    let nextExpiry = Infinity;
    for (const [client, expires] of this.clients) {
      if (expires <= now) this.clients.delete(client);
      else nextExpiry = Math.min(nextExpiry, expires);
    }
    if (nextExpiry !== Infinity) {
      this.timer = setTimeout(() => this.update(), nextExpiry - now);
      this.timer.unref();
    }
    const active = this.clients.size > 0 || this.transfers.size > 0;
    if (active === this.active) return;
    this.active = active;
    for (const listener of this.listeners) listener(active);
  }
}
