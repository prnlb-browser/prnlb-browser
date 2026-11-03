import type { Tag } from "../core/tags.js";

export interface PackFile {
  id: number;
  packId: number;
  name: string;
  filePath: string;
  size: string;
  sizeBytes: number;
  mtimeMs: number;
  duration: string | null;
  durationSeconds: number | null;
  durationOverride: number;
  width: number | null;
  height: number | null;
  cachedImage: string | null;
  screenshotUrl: string | null;
  imageOverride: number;
  hidden: number;
  tags: Tag[];
  preparedKey: string | null;
}

export type PackFileSnapshot = Pick<PackFile, "name" | "filePath" | "size" | "sizeBytes" | "mtimeMs">;
export type PackFileUpdate = Partial<Pick<PackFile, "duration" | "durationSeconds" | "durationOverride" | "width" | "height" |
  "cachedImage" | "screenshotUrl" | "imageOverride" | "hidden" | "preparedKey">> & { tags?: unknown };
