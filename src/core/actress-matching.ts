/** Shared by renderer filters and server counts. Keep name matching identical. */
export interface ActressMatchItem {
  title?: string | null;
  starring?: string | null;
}

interface ActressNames {
  name: string;
  otherNames?: string[];
}

export function stripCastAnnotation(text: string): string {
  return text.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
}

export function castHaystack(item: ActressMatchItem): string {
  return ((item.title || "") + " " + stripCastAnnotation(item.starring || "")).toLowerCase();
}

export function actressNamesFor(actress: ActressNames): string[] {
  return [actress.name, ...(actress.otherNames || [])].filter(Boolean);
}

export function matchesActressText(haystack: string, names: readonly string[]): boolean {
  return names.some((name) => haystack.includes(name.toLowerCase()));
}
