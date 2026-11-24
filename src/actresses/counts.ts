import { castHaystack, actressNamesFor, matchesActressText, type ActressMatchItem } from "../core/actress-matching.js";
import { setImmediate } from "node:timers/promises";
import { AsyncCache } from "../core/async-cache.js";
import type { AppContext } from "../core/server/context.js";
import type { Actress } from "../core/types.js";

export interface ActressCounts { id: number; downloaded: number; results: number }
interface MatchCount extends ActressMatchItem { count: number }

/** Same title/normalized-Cast matching as the destination tabs.
 * An entry counts once even when several aliases match. Counts cover the entire
 * library excluding hidden Results, independently of temporary tab filters.
 */
export async function countActressEntries(
  actresses: Pick<Actress, "id" | "name" | "otherNames">[],
  downloaded: MatchCount[], results: MatchCount[],
): Promise<ActressCounts[]> {
  const normalize = (rows: MatchCount[]) => rows.map((row) => ({ haystack: castHaystack(row), count: row.count }));
  const sources = [normalize(downloaded), normalize(results)];
  const counts: ActressCounts[] = [];
  let comparisons = 0;
  for (const actress of actresses) {
    const names = actressNamesFor(actress);
    const totals: number[] = [];
    for (const rows of sources) {
      let total = 0;
      for (const row of rows) {
        if (matchesActressText(row.haystack, names)) total += row.count;
        // Yield even for a single actress with a very large library.
        if (++comparisons % 5000 === 0) await setImmediate();
      }
      totals.push(total);
    }
    counts.push({ id: actress.id, downloaded: totals[0]!, results: totals[1]! });
  }
  return counts;
}

/** Feature owns its derived cache; source stores only publish domain changes. */
export class ActressCountService {
  private readonly cache = new AsyncCache<ActressCounts[]>();

  constructor(private readonly app: AppContext) {
    app.dataEvents.subscribe(() => this.cache.invalidate());
  }

  get(): Promise<ActressCounts[]> {
    return this.cache.get(() => countActressEntries(
      this.app.getActressStore().getAll(),
      this.app.getDownloadedStore().getTitleCastCounts(),
      this.app.getTopicStore().getTitleCastCounts(),
    ));
  }
}
