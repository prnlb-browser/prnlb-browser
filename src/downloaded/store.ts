import type { PackFile, PackFileSnapshot, PackFileUpdate } from "./pack-types.js";
import Database from "better-sqlite3";
import * as path from "node:path";
import type { DownloadedItem, DownloadedTag } from "../core/types.js";
import { normalizeTags, decodeTags, mergeTagLists, replaceTag, type Tag } from "../core/tags.js";

const CREATE_DOWNLOADED_TABLE = `
  CREATE TABLE IF NOT EXISTS downloaded (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    fileName        TEXT NOT NULL,
    filePath        TEXT NOT NULL UNIQUE,
    title           TEXT,
    topicUrl        TEXT,
    postImage       TEXT,
    cachedImage     TEXT,
    starring        TEXT,
    productionDate  TEXT,
    duration        TEXT,
    size            TEXT,
    tags            TEXT NOT NULL DEFAULT '[]',
    aiRating        REAL,
    comments        TEXT,
    createdAt       TEXT NOT NULL DEFAULT (datetime('now'))
  )
`;

export class DownloadedStore {
  private db: Database.Database;

  constructor(dbPath: string, private readonly onChange: () => void = () => {}) {
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.exec(CREATE_DOWNLOADED_TABLE);
    this.db.pragma("foreign_keys = ON");
    this.db.exec(`CREATE TABLE IF NOT EXISTS downloaded_pack_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      packId INTEGER NOT NULL REFERENCES downloaded(id) ON DELETE CASCADE,
      filePath TEXT NOT NULL, name TEXT NOT NULL, size TEXT NOT NULL,
      sizeBytes REAL NOT NULL, mtimeMs REAL NOT NULL,
      duration TEXT, durationSeconds REAL, width INTEGER, height INTEGER,
      cachedImage TEXT, screenshotUrl TEXT, imageOverride INTEGER NOT NULL DEFAULT 0,
      hidden INTEGER NOT NULL DEFAULT 0, tags TEXT NOT NULL DEFAULT '[]', preparedKey TEXT,
      UNIQUE(packId, filePath)
    )`);

    const packColumns = this.db.prepare("PRAGMA table_info(downloaded_pack_files)").all() as { name: string }[];
    if (!packColumns.some((column) => column.name === "durationOverride")) {
      this.db.exec("ALTER TABLE downloaded_pack_files ADD COLUMN durationOverride INTEGER NOT NULL DEFAULT 0");
    }

    const columns = this.db.prepare("PRAGMA table_info(downloaded)").all() as { name: string }[];
    if (!columns.some((column) => column.name === "kind")) {
      this.db.exec("ALTER TABLE downloaded ADD COLUMN kind TEXT NOT NULL DEFAULT 'file'");
    }

    // Preserve the existing rate column in databases created by older versions.
    try {
      this.db.exec("ALTER TABLE downloaded ADD COLUMN aiRating REAL");
    } catch {
      // Column already exists — safe to ignore.
    }

    try {
      this.db.exec("ALTER TABLE downloaded ADD COLUMN comments TEXT");
    } catch {
      // Column already exists — safe to ignore.
    }
  }

  clearAll(): number {
    return this.changed(this.db.prepare("DELETE FROM downloaded").run().changes);
  }

  clearStandaloneItems(): number {
    return this.changed(this.db.prepare("DELETE FROM downloaded WHERE kind != 'pack'").run().changes);
  }

  /** Minimal matching projection, grouped to avoid repeated matching. */
  getTitleCastCounts(): { title: string | null; starring: string | null; count: number }[] {
    return this.db.prepare("SELECT title, starring, COUNT(*) AS count FROM downloaded GROUP BY title, starring")
      .all() as { title: string | null; starring: string | null; count: number }[];
  }

  getAll(): DownloadedItem[] {
    const rows = this.db
      .prepare("SELECT * FROM downloaded ORDER BY createdAt DESC")
      .all() as Array<Omit<DownloadedItem, "tags"> & { tags: string | null }>;
    return rows.map((row) => ({ ...row, tags: decodeTags(row.tags) }));
  }

  insert(item: Omit<DownloadedItem, "id" | "createdAt">): boolean {
    const tagsJson = JSON.stringify(normalizeTags(item.tags));
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO downloaded
        (fileName, filePath, title, topicUrl, postImage, cachedImage, starring, productionDate, duration, size, tags, comments, kind)
      VALUES
        (@fileName, @filePath, @title, @topicUrl, @postImage, @cachedImage, @starring, @productionDate, @duration, @size, @tags, @comments, @kind)
    `);
    return this.changed(stmt.run({ ...item, kind: item.kind ?? "file", tags: tagsJson, comments: item.comments ?? null }).changes) > 0;
  }

  exists(filePath: string): boolean {
    return this.db.prepare("SELECT 1 FROM downloaded WHERE filePath = ? LIMIT 1").get(filePath) !== undefined;
  }

  updateTopicInfo(
    id: number,
    title: string | null,
    topicUrl: string | null,
    postImage: string | null,
    cachedImage: string | null,
    starring: string | null,
    productionDate: string | null,
    duration: string | null,
    size: string | null,
  ): boolean {
    return this.changed(this.db.prepare(
      `UPDATE downloaded
       SET title = ?, topicUrl = ?, postImage = ?, cachedImage = ?,
           starring = ?, productionDate = ?, duration = ?, size = ?
       WHERE id = ?`,
    ).run(title, topicUrl, postImage, cachedImage, starring, productionDate, duration, size, id).changes) > 0;
  }

  updateItem(
    id: number,
    fields: {
      title?: string | null;
      topicUrl?: string | null;
      postImage?: string | null;
      cachedImage?: string | null;
      starring?: string | null;
      productionDate?: string | null;
      duration?: string | null;
      size?: string | null;
      comments?: string | null;
      tags?: unknown;
    },
  ): boolean {
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const key of ["title", "topicUrl", "postImage", "cachedImage", "starring", "productionDate", "duration", "size", "comments"] as const) {
      if (key in fields) {
        sets.push(`${key} = ?`);
        values.push((fields as Record<string, unknown>)[key] ?? null);
      }
    }
    if ("tags" in fields) {
      sets.push("tags = ?");
      values.push(JSON.stringify(normalizeTags(fields.tags ?? null)));
    }
    if (sets.length === 0) return false;
    values.push(id);
    return this.changed(this.db.prepare(`UPDATE downloaded SET ${sets.join(", ")} WHERE id = ?`).run(...values).changes) > 0;
  }

  updateTags(id: number, tags: unknown): boolean {
    return this.db
      .prepare("UPDATE downloaded SET tags = ? WHERE id = ?")
      .run(JSON.stringify(normalizeTags(tags)), id).changes > 0;
  }

  updateTagEverywhere(name: string, replacement: Tag | null): number {
    return this.db.transaction(() => {
      const rows = this.db.prepare("SELECT id, tags FROM downloaded").all() as { id: number; tags: string }[];
      const update = this.db.prepare("UPDATE downloaded SET tags = ? WHERE id = ?");
      let changed = 0;
      for (const row of rows) {
        const tags = decodeTags(row.tags);
        if (!tags.some((tag) => tag.name.toLowerCase() === name.trim().toLowerCase())) continue;
        changed += update.run(JSON.stringify(replaceTag(tags, name, replacement)), row.id).changes;
      }
      const packRows = this.db.prepare("SELECT id, tags FROM downloaded_pack_files").all() as { id: number; tags: string }[];
      const updatePack = this.db.prepare("UPDATE downloaded_pack_files SET tags = ? WHERE id = ?");
      for (const row of packRows) {
        const tags = decodeTags(row.tags);
        if (tags.some((tag) => tag.name.toLowerCase() === name.trim().toLowerCase())) {
          changed += updatePack.run(JSON.stringify(replaceTag(tags, name, replacement)), row.id).changes;
        }
      }
      return changed;
    })();
  }

  setRating(id: number, rating: number | null): boolean {
    return this.db.prepare("UPDATE downloaded SET aiRating = ? WHERE id = ?").run(rating, id).changes > 0;
  }

  getAllTags(): DownloadedTag[] {
    const rows = this.db.prepare("SELECT tags FROM downloaded WHERE tags IS NOT NULL AND tags != ''").all() as { tags: string }[];
    const packRows = this.db.prepare("SELECT tags FROM downloaded_pack_files").all() as { tags: string }[];
    return mergeTagLists(...rows.concat(packRows).map((row) => decodeTags(row.tags)));
  }

  getById(id: number): DownloadedItem | undefined {
    const row = this.db
      .prepare("SELECT * FROM downloaded WHERE id = ?")
      .get(id) as Array<Omit<DownloadedItem, "tags"> & { tags: string | null }>[number] | undefined;
    if (!row) return undefined;
    return { ...row, tags: decodeTags(row.tags) };
  }

  deleteById(id: number): boolean {
    return this.changed(this.db.prepare("DELETE FROM downloaded WHERE id = ?").run(id).changes) > 0;
  }

  getPackFiles(packId: number): PackFile[] {
    const rows = this.db.prepare("SELECT * FROM downloaded_pack_files WHERE packId = ? ORDER BY name").all(packId) as (Omit<PackFile, "tags"> & { tags: string })[];
    return rows.map((row) => ({ ...row, tags: decodeTags(row.tags) }));
  }

  getPackFile(id: number): PackFile | undefined {
    const row = this.db.prepare("SELECT * FROM downloaded_pack_files WHERE id = ?").get(id) as (Omit<PackFile, "tags"> & { tags: string }) | undefined;
    return row ? { ...row, tags: decodeTags(row.tags) } : undefined;
  }

  upsertPackFile(packId: number, file: PackFileSnapshot): PackFile {
    this.db.prepare(`INSERT INTO downloaded_pack_files (packId, filePath, name, size, sizeBytes, mtimeMs)
      VALUES (@packId, @filePath, @name, @size, @sizeBytes, @mtimeMs)
      ON CONFLICT(packId, filePath) DO UPDATE SET name=excluded.name, size=excluded.size,
        sizeBytes=excluded.sizeBytes, mtimeMs=excluded.mtimeMs`).run({ ...file, packId });
    const row = this.db.prepare("SELECT id FROM downloaded_pack_files WHERE packId = ? AND filePath = ?").get(packId, file.filePath) as { id: number };
    return this.getPackFile(row.id)!;
  }

  updatePackFile(id: number, fields: PackFileUpdate): PackFile | undefined {
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const key of ["duration", "durationSeconds", "durationOverride", "width", "height", "cachedImage", "screenshotUrl", "imageOverride", "hidden", "preparedKey"] as const) {
      if (key in fields) { sets.push(`${key} = ?`); values.push(fields[key] ?? null); }
    }
    if ("tags" in fields) { sets.push("tags = ?"); values.push(JSON.stringify(normalizeTags(fields.tags))); }
    if (sets.length) this.db.prepare(`UPDATE downloaded_pack_files SET ${sets.join(", ")} WHERE id = ?`).run(...values, id);
    return this.getPackFile(id);
  }

  deletePackFile(id: number): void {
    this.db.prepare("DELETE FROM downloaded_pack_files WHERE id = ?").run(id);
  }

  private changed(changes: number): number {
    if (changes > 0) this.onChange();
    return changes;
  }

  close(): void {
    this.db.close();
  }
}

export function createDownloadedStore(dbPath?: string, onChange?: () => void): DownloadedStore {
  return new DownloadedStore(dbPath ?? path.resolve(process.cwd(), "data.db"), onChange);
}
