/** Domain notifications contain no UI or cache knowledge. Scoped to one AppContext. */
export type DataFeature = "results" | "downloaded" | "actresses";
export interface DataChange { type: "data-changed"; feature: DataFeature }

export class DataEvents {
  private readonly listeners = new Set<(event: DataChange) => void>();

  subscribe(listener: (event: DataChange) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  changed(feature: DataFeature): void {
    for (const listener of this.listeners) listener({ type: "data-changed", feature });
  }
}
