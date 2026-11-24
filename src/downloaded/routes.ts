import { deleteDownloadedPath } from "./deletion.js";
import { saveImageData } from "../core/images/local.js";
import * as fs from "node:fs";
import * as path from "node:path";
import type { ServerResponse } from "node:http";
import type { RouteHandler } from "../core/server/router.js";
import { json, readJson, startSse, type SseEmitter } from "../core/server/http.js";
import { fetchTopicDetails } from "../search/scraper.js";
import { downloadAndCacheImage } from "../core/images/downloader.js";
import { findNewVideoFolders, enrichItemsWithFileStats, formatFileSize, prepareImagesDirectory, validateDownloadedFile, validateDownloadedPack } from "./scanner.js";
import { addDownloadedPack, addDownloadedFile, fetchTopicTitle, refreshDownloadedItem, prepareDownloadedPack, scanDownloadedFolder } from "./service.js";
import type { DownloadedItem } from "../core/types.js";
import { getPackFiles, editPackScreenshot, parsePackDuration } from "./pack.js";
import { getKnownTags } from "../core/known-tags.js";
import { validateFolderPath } from "../core/fs-paths.js";

const IMAGE_MIME_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".bmp": "image/bmp",
};

const SORT_FIELDS = new Set(["fileName", "fileSizeBytes", "starring", "fileBirthtimeMs", "aiRating"]);

function matchesText(haystack: string | null | undefined, query: string): boolean {
  if (!haystack) return false;
  return haystack.toLowerCase().includes(query);
}

function applyDownloadedFilterSort(
  items: DownloadedItem[],
  query: string | null,
  sortBy: string | null,
  sortDir: string | null,
  tagsFilter: string[] | null,
): DownloadedItem[] {
  let filtered = items;
  if (query) {
    const q = query.toLowerCase();
    filtered = items.filter(
      (item) =>
        matchesText(item.fileName, q) ||
        matchesText(item.title, q) ||
        matchesText(item.starring, q) ||
        (item.tags ?? []).some((t) => t.name.toLowerCase().includes(q)),
    );
  }

  if (tagsFilter && tagsFilter.length > 0) {
    // All filter tags must be present on the item (case-insensitive).
    const required = tagsFilter.map((t) => t.toLowerCase());
    filtered = filtered.filter((item) => {
      const itemTags = (item.tags ?? []).map((t) => t.name.toLowerCase());
      return required.every((t) => itemTags.includes(t));
    });
  }

  const field = sortBy && SORT_FIELDS.has(sortBy) ? sortBy : "fileBirthtimeMs";
  const dir = sortDir === "asc" ? 1 : -1; // default to DESC
  const sorted = [...filtered].sort((a, b) => {
    const av = (a as unknown as Record<string, unknown>)[field] as string | number | null | undefined;
    const bv = (b as unknown as Record<string, unknown>)[field] as string | number | null | undefined;
    // Push nulls/undefined to the end regardless of direction.
    const aNull = av === null || av === undefined || av === "";
    const bNull = bv === null || bv === undefined || bv === "";
    if (aNull && bNull) return 0;
    if (aNull) return 1;
    if (bNull) return -1;
    if (typeof av === "number" && typeof bv === "number") {
      return (av - bv) * dir;
    }
    return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: "base" }) * dir;
  });
  return sorted;
}

async function streamDownloadedScan(
  res: ServerResponse, scan: (emit: SseEmitter, signal: AbortSignal) => Promise<void>,
): Promise<void> {
  const controller = new AbortController();
  const onClose = () => controller.abort();
  res.on("close", onClose);
  const emit = startSse(res);
  try {
    await scan(emit, controller.signal);
  } catch (error) {
    const cancelled = controller.signal.aborted || (error instanceof Error && error.name === "AbortError");
    emit({ phase: cancelled ? "cancelled" : "error",
      message: cancelled ? "Cancelled" : error instanceof Error ? error.message : "Scan failed" });
  } finally {
    res.off("close", onClose);
    res.end();
  }
}

export const handleDownloadedRoutes: RouteHandler = async ({ req, res, url, method, app }) => {
  if (url.pathname === "/api/downloaded/sharing" && method === "GET") {
    json(res, app.sharing.status());
    return true;
  }
  if (url.pathname === "/api/downloaded/sharing" && method === "PUT") {
    try {
      await app.sharing.configure(await readJson<unknown>(req));
      const { enabled, port, username, accessKey } = app.sharing.status();
      app.saveConfig({ ...app.loadConfig(), lanSharing: { enabled, port, username, accessKey } });
      json(res, app.sharing.status());
    } catch (error) {
      json(res, { error: error instanceof Error ? error.message : "Unable to update sharing" }, 400);
    }
    return true;
  }
  const store = app.getDownloadedStore();

  if (url.pathname === "/api/downloaded" && method === "GET") {
    const q = url.searchParams.get("q");
    const sortBy = url.searchParams.get("sortBy");
    const sortDir = url.searchParams.get("sortDir");
    const tagsRaw = url.searchParams.get("tags");
    const tagsFilter = tagsRaw
      ? tagsRaw.split(",").map((t) => t.trim()).filter((t) => t.length > 0)
      : null;
    const items = store.getAll();
    const enriched = enrichItemsWithFileStats(items);
    json(res, applyDownloadedFilterSort(enriched, q, sortBy, sortDir, tagsFilter));
    return true;
  }

  if (url.pathname === "/api/downloaded/tags" && method === "GET") {
    // Merge in tags from the Results/topics store too so both tabs share one
    // tag vocabulary. Falls back to just this store's tags if the app stub
    // doesn't expose a topic store (e.g. in isolated route tests).
    json(res, { tags: getKnownTags(app) });
    return true;
  }

  if (url.pathname === "/api/downloaded/rating" && method === "PATCH") {
    const body = await readJson<{ id?: unknown; rate?: unknown }>(req);
    const { id, rate } = body;
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) {
      json(res, { error: "id is required" }, 400);
      return true;
    }
    if (rate !== null && (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0 || rate > 100)) {
      json(res, { error: "Rating must be a number from 0 to 100 or null" }, 400);
      return true;
    }
    if (!store.setRating(id, rate)) {
      json(res, { error: "Item not found" }, 404);
      return true;
    }
    json(res, { rate });
    return true;
  }

  if (url.pathname === "/api/downloaded/tags" && method === "PATCH") {
    const body = await readJson<{
      id: number;
      // Accept either bare strings (legacy/curated) or {name, color} objects.
      tags: unknown;
    }>(req);
    const { id } = body;
    if (!id) {
      json(res, { error: "id is required" }, 400);
      return true;
    }
    const item = store.getById(id);
    if (!item) {
      json(res, { error: "Item not found" }, 404);
      return true;
    }
    store.updateTags(id, body.tags ?? []);
    const updated = store.getById(id);
    json(res, { tags: updated?.tags ?? [] });
    return true;
  }

  if (url.pathname === "/api/downloaded/folder" && method === "GET") {
    json(res, { folderPath: app.loadConfig().downloadedFolder ?? "" });
    return true;
  }

  if (url.pathname === "/api/downloaded/folder" && method === "PUT") {
    const { folderPath } = await readJson<{ folderPath: string }>(req);
    const validation = validateFolderPath(folderPath);
    if (!validation.ok) {
      json(res, { error: validation.reason }, 400);
      return true;
    }
    const config = app.loadConfig();
    config.downloadedFolder = validation.absolutePath;
    app.saveConfig(config);
    json(res, { folderPath: validation.absolutePath });
    return true;
  }

  if (url.pathname === "/api/downloaded/cancel-scan" && method === "POST") {
    for (const task of app.torrentActions.list()) {
      if (task.stage === "refreshing") app.torrentActions.cancel(task.id);
    }
    for (const controller of app.downloadedScanControllers) controller.abort();
    json(res, { cancelled: true });
    return true;
  }

  if (url.pathname === "/api/downloaded/add-file" && method === "POST") {
    const { filePath, searchTopic } = await readJson<{ filePath?: unknown; searchTopic?: boolean }>(req);
    const validation = validateDownloadedFile(filePath, app.loadConfig().downloadedFolder);
    if (!validation.ok) {
      json(res, { error: validation.reason }, 400);
      return true;
    }
    await streamDownloadedScan(res, (emit, signal) => addDownloadedFile(app, validation.absolutePath, emit, signal, searchTopic !== false));
    return true;
  }

  if (url.pathname === "/api/downloaded/add-pack" && method === "POST") {
    const { folderPath, searchTopic } = await readJson<{ folderPath?: unknown; searchTopic?: boolean }>(req);
    const validation = validateDownloadedPack(folderPath, app.loadConfig().downloadedFolder);
    if (!validation.ok) { json(res, { error: validation.reason }, 400); return true; }
    await streamDownloadedScan(res, (emit, signal) => addDownloadedPack(app, validation.absolutePath, emit, signal, searchTopic !== false));
    return true;
  }

  if (url.pathname === "/api/downloaded/pack-files" && method === "GET") {
    const item = store.getById(Number(url.searchParams.get("id")));
    if (!item || item.kind !== "pack") { json(res, { error: "Pack not found" }, 404); return true; }
    const refresh = url.searchParams.get("refresh") === "1";
    if (url.searchParams.get("stream") === "1") {
      await streamDownloadedScan(res, async (emit, signal) => {
        if (refresh) await getPackFiles(store, item, (file) => emit({ phase: "file", file }), signal, undefined, app.loadConfig().packScreenshotMatching, true);
        else for (const file of store.getPackFiles(item.id)) emit({ phase: "file", file });
        emit({ phase: "done" });
      });
    } else {
      try { json(res, { files: refresh ? await getPackFiles(store, item, undefined, undefined, undefined, app.loadConfig().packScreenshotMatching, true) : store.getPackFiles(item.id) }); }
      catch (error) { json(res, { error: error instanceof Error ? error.message : "Unable to read pack" }, 400); }
    }
    return true;
  }

  if (url.pathname === "/api/downloaded/pack-file" && (method === "PATCH" || method === "DELETE")) {
    const body = await readJson<{ packId?: number; fileId?: number; hidden?: unknown; tags?: unknown;
      screenshotUrl?: unknown; imageData?: unknown; resetScreenshot?: unknown; removeScreenshot?: unknown; duration?: unknown }>(req);
    const pack = store.getById(Number(body.packId));
    const file = store.getPackFile(Number(body.fileId));
    if (!pack || pack.kind !== "pack" || !file || file.packId !== pack.id) {
      json(res, { error: "Pack file not found" }, 404); return true;
    }
    try {
      // Resolve through the tracked parent, and reject symlinks escaping the pack.
      const relative = path.relative(fs.realpathSync(pack.filePath), fs.realpathSync(file.filePath));
      if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        json(res, { error: "File is outside its pack folder" }, 400); return true;
      }
      if (method === "DELETE") {
        await deleteDownloadedPath(app, file.filePath);
        store.deletePackFile(file.id);
        if (file.cachedImage) {
          try { fs.unlinkSync(path.join(path.dirname(pack.filePath), ".images", file.cachedImage)); } catch {}
        }
        const bytes = store.getPackFiles(pack.id).reduce((sum, entry) => sum + entry.sizeBytes, 0);
        store.updateItem(pack.id, { size: formatFileSize(bytes) });
        json(res, { deleted: true, fileId: file.id }); return true;
      }
      if ("hidden" in body && typeof body.hidden !== "boolean") throw new Error("hidden must be a boolean");
      if ("tags" in body && !Array.isArray(body.tags)) throw new Error("tags must be an array");
      const duration = "duration" in body ? parsePackDuration(body.duration) : {};
      let screenshot = {};
      if ("imageData" in body || "screenshotUrl" in body) screenshot = await editPackScreenshot(pack, file, body);
      store.updatePackFile(file.id, { ...screenshot, ...duration,
        ...("hidden" in body ? { hidden: body.hidden ? 1 : 0 } : {}),
        ...("tags" in body ? { tags: body.tags } : {}),
        ...(body.removeScreenshot === true ? { imageOverride: 1, cachedImage: null, screenshotUrl: null } : {}),
        ...(body.resetScreenshot === true ? { imageOverride: 0, cachedImage: null, preparedKey: null, screenshotUrl: null } : {}),
      });
      if (body.resetScreenshot === true) await getPackFiles(store, pack, undefined, undefined, file.filePath, app.loadConfig().packScreenshotMatching, true);
      json(res, { file: store.getPackFile(file.id) });
    } catch (error) { json(res, { error: error instanceof Error ? error.message : "Unable to update pack file" }, 400); }
    return true;
  }

  // POST /api/downloaded/scan-folder — full scan (purges existing rows)
  if (url.pathname === "/api/downloaded/scan-folder" && method === "POST") {
    const { folderPath } = await readJson<{ folderPath: string }>(req);
    const validation = validateFolderPath(folderPath);
    if (!validation.ok) {
      json(res, { error: validation.reason }, 400);
      return true;
    }
    await streamDownloadedScan(res, (emit, signal) => scanDownloadedFolder(app, validation.absolutePath, true, emit, signal));
    return true;
  }

  if (url.pathname === "/api/downloaded/refresh-folders" && method === "POST") {
    const { folderPath } = await readJson<{ folderPath: string }>(req);
    const validation = validateFolderPath(folderPath, { allowMissing: true });
    if (!validation.ok) { json(res, { error: validation.reason }, 400); return true; }
    json(res, { folders: findNewVideoFolders(validation.absolutePath, store.getAll()) });
    return true;
  }

  // POST /api/downloaded/scan-incremental — remove missing files and scan new files
  if (url.pathname === "/api/downloaded/scan-incremental" && method === "POST") {
    const { folderPath, packFolders = [] } = await readJson<{ folderPath: string; packFolders?: unknown }>(req);
    const validation = validateFolderPath(folderPath, { allowMissing: true });
    if (!validation.ok) {
      json(res, { error: validation.reason }, 400);
      return true;
    }
    if (!Array.isArray(packFolders) || packFolders.some((folder) => typeof folder !== "string" ||
      !validateDownloadedPack(folder, validation.absolutePath).ok)) {
      json(res, { error: "Invalid pack folders" }, 400); return true;
    }
    await streamDownloadedScan(res, (emit, signal) => scanDownloadedFolder(app, validation.absolutePath, false, emit, signal, packFolders));
    return true;
  }

  // DELETE /api/downloaded/item?id=… — delete a single downloaded item (DB row + file)
  // DELETE /api/downloaded/record?id=… — delete only the DB row, keeping files for rediscovery
  if ((url.pathname === "/api/downloaded/item" || url.pathname === "/api/downloaded/record") && method === "DELETE") {
    const deleteFile = url.pathname === "/api/downloaded/item";
    const id = Number.parseInt(url.searchParams.get("id") ?? "", 10);
    if (Number.isNaN(id)) {
      json(res, { error: "id query parameter is required" }, 400);
      return true;
    }
    const item = store.getById(id);
    if (!item) {
      json(res, { error: "Item not found" }, 404);
      return true;
    }
    if (deleteFile && item.filePath && fs.existsSync(item.filePath)) {
      try {
        await deleteDownloadedPath(app, item.filePath, item.kind === "pack");
      } catch (error) {
        json(res, { error: error instanceof Error ? error.message : "Unable to delete item" }, 400);
        return true;
      }
    }
    if (deleteFile && item.cachedImage) {
      const imagePath = path.join(path.dirname(item.filePath), ".images", item.cachedImage);
      if (fs.existsSync(imagePath)) {
        try { fs.unlinkSync(imagePath); } catch {}
      }
    }
    store.deleteById(id);
    json(res, { deleted: true, id });
    return true;
  }

  // PATCH /api/downloaded/topic-url — manually set (or clear) topic URL, fetch details and image
  if (url.pathname === "/api/downloaded/topic-url" && method === "PATCH") {
    const { id, topicUrl: rawTopicUrl } = await readJson<{ id: number; topicUrl: string }>(req);
    const topicUrl = rawTopicUrl?.trim() ? rawTopicUrl.trim() : null;
    if (!id) {
      json(res, { error: "id is required" }, 400);
      return true;
    }
    const item = store.getById(id);
    if (!item) {
      json(res, { error: "Item not found" }, 404);
      return true;
    }

    const emit = startSse(res);
    if (!topicUrl) {
      // Clearing the topic URL wipes topic-derived details, but size is
      // disk-derived and independent of the topic, so it is left untouched.
      const clearedFields = {
        topicUrl: null,
        title: null,
        postImage: null,
        cachedImage: null,
        starring: null,
        productionDate: null,
        duration: null,
      };
      store.updateItem(id, clearedFields);
      emit({ phase: "done", message: "Topic URL and details cleared", data: clearedFields });
      res.end();
      return true;
    }
    try {
      const details = await fetchTopicDetails(topicUrl, app.loadConfig(), emit);
      const imagesDir = prepareImagesDirectory(path.dirname(item.filePath));
      const cachedImage = details.postImage
        ? await downloadAndCacheImage(details.postImage, item.filePath, imagesDir)
        : null;
      const title = await fetchTopicTitle(topicUrl).catch(() => null);
      // size is disk-derived and intentionally left unchanged here.
      store.updateTopicInfo(
        id,
        title,
        topicUrl,
        details.postImage,
        cachedImage,
        details.starring,
        details.productionDate,
        details.duration,
        item.size,
      );
      await prepareDownloadedPack(app, store.getById(id)!, emit);
      emit({
        phase: "done",
        message: "Topic URL set",
        data: {
          title,
          topicUrl,
          postImage: details.postImage,
          cachedImage,
          starring: details.starring,
          productionDate: details.productionDate,
          duration: details.duration,
        },
      });
    } catch (error) {
      emit({ phase: "error", message: (error as Error).message });
    }
    res.end();
    return true;
  }

  // PATCH /api/downloaded/item — update editable fields for a downloaded item
  if (url.pathname === "/api/downloaded/item" && method === "PATCH") {
    const body = await readJson<{
      id: number;
      title?: string | null;
      topicUrl?: string | null;
      postImageUrl?: string | null;
      imageData?: unknown;
      starring?: string | null;
      productionDate?: string | null;
      duration?: string | null;
      comments?: string | null;
    }>(req);
    const { id } = body;
    if (!id) {
      json(res, { error: "id is required" }, 400);
      return true;
    }
    const item = store.getById(id);
    if (!item) {
      json(res, { error: "Item not found" }, 404);
      return true;
    }

    const emit = startSse(res);
    try {
      const fields: Record<string, string | null> = {};
      if ("title" in body) fields.title = body.title?.trim() ? body.title.trim() : null;
      if ("starring" in body) fields.starring = body.starring?.trim() ? body.starring.trim() : null;
      if ("productionDate" in body) fields.productionDate = body.productionDate?.trim() ? body.productionDate.trim() : null;
      if ("duration" in body) fields.duration = body.duration?.trim() ? body.duration.trim() : null;
      if ("comments" in body) fields.comments = body.comments?.trim() ? body.comments.trim() : null;
      // size is intentionally not user-editable — it's derived from disk via Refresh.

      if ("topicUrl" in body) {
        const newUrl = body.topicUrl?.trim() ? body.topicUrl.trim() : null;
        // Only change topicUrl if it's actually different to avoid pointless re-fetches.
        if (newUrl !== item.topicUrl) {
          fields.topicUrl = newUrl;
          if (newUrl) {
            emit({ phase: "processing", message: `Crawling new topic URL...` });
            const details = await fetchTopicDetails(newUrl, app.loadConfig(), emit);
            // Crawl results override user-provided values for these derived fields,
            // unless the user explicitly set them. size is disk-derived and never
            // overridden here.
            if (!("starring" in body) && details.starring) fields.starring = details.starring;
            if (!("productionDate" in body) && details.productionDate) fields.productionDate = details.productionDate;
            if (!("duration" in body) && details.duration) fields.duration = details.duration;
            if (!("title" in body)) {
              const crawledTitle = await fetchTopicTitle(newUrl).catch(() => null);
              if (crawledTitle) fields.title = crawledTitle;
            }
          } else {
            // Clearing the topic URL wipes topic-derived details, unlike changing
            // it (where a missing crawled field just keeps the old value). size is
            // disk-derived and independent of the topic, so it's left untouched.
            fields.title = null;
            fields.postImage = null;
            fields.cachedImage = null;
            fields.starring = null;
            fields.productionDate = null;
            fields.duration = null;
          }
        }
      }

      if ("imageData" in body) {
        const imagesDir = prepareImagesDirectory(path.dirname(item.filePath));
        fields.cachedImage = saveImageData(body.imageData, imagesDir, `downloaded:${id}:${Date.now()}:${Math.random()}`);
        fields.postImage = null;
      } else if ("postImageUrl" in body) {
        const rawUrl = body.postImageUrl?.trim() ? body.postImageUrl.trim() : null;
        if (rawUrl) {
          const imagesDir = prepareImagesDirectory(path.dirname(item.filePath));
          emit({ phase: "processing", message: `Resolving post image...` });
          const cached = await downloadAndCacheImage(rawUrl, item.filePath, imagesDir);
          if (cached) {
            fields.cachedImage = cached;
            fields.postImage = rawUrl;
            emit({ phase: "processing", message: `Post image saved.` });
          } else if (!item.cachedImage) {
            fields.postImage = rawUrl;
            emit({ phase: "processing", message: `Couldn't resolve/download — saved URL only.` });
          } else {
            emit({ phase: "processing", message: `Failed to download post image — keeping existing.` });
          }
        } else {
          fields.cachedImage = null;
          fields.postImage = null;
        }
      }

      store.updateItem(id, fields);
      const updated = store.getById(id);
      if (updated && "topicUrl" in fields) await prepareDownloadedPack(app, updated, emit);
      emit({ phase: "done", message: "Item updated", item: updated });
    } catch (error) {
      emit({ phase: "error", message: (error as Error).message });
    }
    res.end();
    return true;
  }

  // POST /api/downloaded/refresh-item — reload details/image from pornolab for a single item
  if (url.pathname === "/api/downloaded/refresh-item" && method === "POST") {
    const { id } = await readJson<{ id: number }>(req);
    if (!id) {
      json(res, { error: "id is required" }, 400);
      return true;
    }
    const item = store.getById(id);
    if (!item) {
      json(res, { error: "Item not found" }, 404);
      return true;
    }
    const emit = startSse(res);
    try {
      await refreshDownloadedItem(app, item, emit);
    } catch (error) {
      emit({ phase: "error", message: (error as Error).message });
    }
    res.end();
    return true;
  }

  // GET /api/downloaded/images/:filename — serve a cached post image
  if (url.pathname.startsWith("/api/downloaded/images/") && method === "GET") {
    const filename = decodeURIComponent(url.pathname.slice("/api/downloaded/images/".length));
    if (!filename || filename.includes("..") || filename.includes("/")) {
      json(res, { error: "Invalid filename" }, 400);
      return true;
    }
    // Resolve the filename against any known .images directory. Prefer the
    // currently-configured downloaded folder; fall back to scanning items.
    const candidates: string[] = [];
    const cfgFolder = app.loadConfig().downloadedFolder;
    const cfgValidation = validateFolderPath(cfgFolder);
    if (cfgValidation.ok) candidates.push(path.join(cfgValidation.absolutePath, ".images", filename));
    for (const item of store.getAll()) {
      if (item.cachedImage === filename || item.kind === "pack" && store.getPackFiles(item.id).some((file) => file.cachedImage === filename)) {
        candidates.push(path.join(path.dirname(item.filePath), ".images", filename));
      }
    }
    const filePath = candidates.find((p) => fs.existsSync(p));
    if (!filePath) {
      json(res, { error: "Image not found" }, 404);
      return true;
    }
    res.writeHead(200, {
      "Content-Type": IMAGE_MIME_TYPES[path.extname(filePath).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": "max-age=86400",
    });
    res.end(fs.readFileSync(filePath));
    return true;
  }

  return false;
};
