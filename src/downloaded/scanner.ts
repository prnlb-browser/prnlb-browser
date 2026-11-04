import * as fs from "node:fs";
import * as path from "node:path";
import { validateFolderPath, type FolderValidation } from "../core/fs-paths.js";

export const VIDEO_EXTENSIONS = new Set([
  ".mp4", ".avi", ".mkv", ".mov", ".wmv", ".flv", ".webm",
  ".m4v", ".ts", ".mpg", ".mpeg", ".rmvb", ".rm",
]);

export function validateDownloadedFile(raw: unknown, folderPath: unknown): FolderValidation {
  const folder = validateFolderPath(folderPath);
  if (!folder.ok) return { ok: false, reason: "Select an existing downloaded folder first" };
  if (typeof raw !== "string" || !path.isAbsolute(raw) || raw.split(/[\\/]+/).includes("..")) {
    return { ok: false, reason: "filePath must be an absolute file path without '..' segments" };
  }
  try {
    const absolutePath = path.resolve(raw);
    const relative = path.relative(fs.realpathSync(folder.absolutePath), fs.realpathSync(absolutePath));
    if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      return { ok: false, reason: "Select a video file inside the selected folder" };
    }
    if (!fs.statSync(absolutePath).isFile() || !VIDEO_EXTENSIONS.has(path.extname(absolutePath).toLowerCase())) {
      return { ok: false, reason: "Select a supported video file" };
    }
    return { ok: true, absolutePath };
  } catch {
    return { ok: false, reason: "File does not exist or is inaccessible" };
  }
}

export function findVideoFiles(rootDir: string, excludedFolders: readonly string[] = []): string[] {
  const videoFiles: string[] = [];
  const excluded = new Set(excludedFolders.map((folder) => path.resolve(folder)));

  function walk(dir: string): void {
    if (excluded.has(path.resolve(dir))) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(fullPath);
      else if (entry.isFile() && VIDEO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        videoFiles.push(fullPath);
      }
    }
  }

  walk(rootDir);
  return videoFiles;
}

export function filenameToSearchQuery(fileName: string): string {
  return path.parse(fileName).name.replace(/[._\-]+/g, " ").replace(/\s+/g, " ").trim();
}

export function prepareImagesDirectory(folderPath: string, clean = false): string {
  const imagesDir = path.join(folderPath, ".images");
  fs.mkdirSync(imagesDir, { recursive: true });
  if (clean) {
    for (const entry of fs.readdirSync(imagesDir, { withFileTypes: true })) {
      if (entry.isFile()) fs.unlinkSync(path.join(imagesDir, entry.name));
    }
  }
  return imagesDir;
}

// Read OS-level stats for a single downloaded item's file. Returns nulls when
// the file is missing or unreadable so callers can still surface the row.
export function readFileStats(filePath: string): {
  fileSizeBytes: number | null;
  fileMtimeMs: number | null;
  fileBirthtimeMs: number | null;
} {
  try {
    const stat = fs.statSync(filePath);
    return {
      fileSizeBytes: stat.isDirectory()
        ? findVideoFiles(filePath).reduce((sum, file) => sum + fs.statSync(file).size, 0) : stat.size,
      fileMtimeMs: stat.mtimeMs,
      // birthtime is not always reliable; fall back to mtime on platforms
      // (or filesystems) where it is unset.
      fileBirthtimeMs: stat.birthtimeMs && stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs,
    };
  } catch {
    return { fileSizeBytes: null, fileMtimeMs: null, fileBirthtimeMs: null };
  }
}

// Format a byte count as a human-readable string (e.g. "1.23 GB").
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  return `${value.toFixed(2)} ${units[unitIndex]}`;
}

// Enrich an array of items (mutates and returns them) with OS-level file
// stats. Missing files produce nulls rather than throwing.
export function enrichItemsWithFileStats<T extends { filePath: string }>(items: T[]): T[] {
  for (const item of items) {
    const stats = readFileStats(item.filePath);
    (item as T & { fileSizeBytes: number | null; fileMtimeMs: number | null; fileBirthtimeMs: number | null }).fileSizeBytes = stats.fileSizeBytes;
    (item as T & { fileSizeBytes: number | null; fileMtimeMs: number | null; fileBirthtimeMs: number | null }).fileMtimeMs = stats.fileMtimeMs;
    (item as T & { fileSizeBytes: number | null; fileMtimeMs: number | null; fileBirthtimeMs: number | null }).fileBirthtimeMs = stats.fileBirthtimeMs;
  }
  return items;
}

export function validateDownloadedPack(raw: unknown, folderPath: unknown): FolderValidation {
  const root = validateFolderPath(folderPath);
  const pack = validateFolderPath(raw);
  if (!root.ok) return { ok: false, reason: "Select an existing downloaded folder first" };
  if (!pack.ok) return pack;
  const relative = path.relative(fs.realpathSync(root.absolutePath), fs.realpathSync(pack.absolutePath));
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return { ok: false, reason: "Select a pack folder inside the selected downloaded folder" };
  }
  if (!findVideoFiles(pack.absolutePath).length) return { ok: false, reason: "Pack folder contains no supported videos" };
  return pack;
}

export function isInsidePack(filePath: string, packPath: string): boolean {
  const relative = path.relative(packPath, filePath);
  return !!relative && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

// Parents precede children so choosing a pack can suppress all nested prompts.
export function findNewVideoFolders(
  root: string, items: readonly { filePath: string; kind?: string }[],
): { folderPath: string; relativePath: string }[] {
  if (!fs.existsSync(root)) return [];
  const packs = items.filter((item) => item.kind === "pack").map((item) => item.filePath);
  const known = new Set(items.map((item) => item.filePath));
  const folders = new Set<string>();
  for (const file of findVideoFiles(root, packs)) {
    if (known.has(file)) continue;
    for (let dir = path.dirname(file); isInsidePack(dir, root); dir = path.dirname(dir)) {
      // Folders already represented by library items are not new folders.
      if (!items.some((item) => item.filePath === dir || isInsidePack(item.filePath, dir))) folders.add(dir);
    }
  }
  return [...folders].sort((a, b) => a.split(path.sep).length - b.split(path.sep).length || a.localeCompare(b))
    .map((folderPath) => ({ folderPath, relativePath: path.relative(root, folderPath) }));
}
