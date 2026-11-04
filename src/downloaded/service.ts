import { getPackFiles } from "./pack.js";
import * as fs from "node:fs";
import * as path from "node:path";
import type { CrawlProgress, DownloadedItem } from "../core/types.js";
import type { AppContext } from "../core/server/context.js";
import type { SseEmitter } from "../core/server/http.js";
import { isMissingPathError } from "../core/fs-paths.js";
import { launchChromium } from "../core/browser.js";
import { fetchTopicDetails, searchPornolab } from "../search/scraper.js";
import { downloadAndCacheImage } from "../core/images/downloader.js";
import { filenameToSearchQuery, findVideoFiles, formatFileSize, prepareImagesDirectory, readFileStats, validateDownloadedFile, validateDownloadedPack, isInsidePack } from "./scanner.js";

// size is derived from the file on disk, never from topic resolution or user input.
function diskSize(filePath: string): string | null {
  const stats = readFileStats(filePath);
  return stats.fileSizeBytes !== null ? formatFileSize(stats.fileSizeBytes) : null;
}

function captchaProgress(emit: SseEmitter): (progress: CrawlProgress) => void {
  return (progress) => {
    if (progress.phase === "captchaNeeded") emit(progress);
  };
}

async function discoverTopic(
  app: AppContext,
  filePath: string,
  imagesDir: string,
  emit: SseEmitter,
  signal?: AbortSignal,
): Promise<Omit<DownloadedItem, "id" | "createdAt">> {
  const fileName = path.basename(filePath);
  const size = diskSize(filePath);
  const result = await searchPornolab(
    app.loadConfig(),
    { query: filenameToSearchQuery(fileName) },
    captchaProgress(emit),
    signal,
  );
  const best = result.results[0];
  const empty = {
    fileName,
    filePath,
    title: null,
    topicUrl: null,
    postImage: null,
    cachedImage: null,
    starring: null,
    productionDate: null,
    duration: null,
    size,
  };
  if (!best) return empty;

  // Crawl the full topic page for details (cast, date, duration, size) and image.
  let details: Awaited<ReturnType<typeof fetchTopicDetails>> | null = null;
  try {
    details = await fetchTopicDetails(best.topicUrl, app.loadConfig(), emit, signal);
  } catch (err) {
    console.error(`discoverTopic: failed to fetch details for ${best.topicUrl}:`, (err as Error).message);
  }

  signal?.throwIfAborted();
  const postImage = details?.postImage ?? best.postImage ?? null;
  // Cache key is the file path, not the topic URL: two downloaded items can
  // legitimately share the same topic URL (multi-part releases, repacks),
  // and keying on topicUrl would make them collide on the same cached image
  // file on disk.
  const cachedImage = postImage
    ? await downloadAndCacheImage(postImage, filePath, imagesDir, signal)
    : null;

  return {
    fileName,
    filePath,
    title: best.title,
    topicUrl: best.topicUrl,
    postImage,
    cachedImage,
    starring: details?.starring ?? null,
    productionDate: details?.productionDate ?? null,
    duration: details?.duration ?? null,
    size,
  };
}

// Re-stat every already-tracked file: refresh its size from disk, or drop it
// from the DB (and its cached thumbnail) if the file no longer exists.
function refreshExistingFileSizes(app: AppContext, emit: SseEmitter): void {
  const store = app.getDownloadedStore();
  let refreshed = 0;
  let removed = 0;
  for (const item of store.getAll()) {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(item.filePath);
    } catch (error) {
      // An inaccessible file is not evidence that it was deleted.
      if (!isMissingPathError(error)) throw error;
      if (item.cachedImage) {
        const imagePath = path.join(path.dirname(item.filePath), ".images", item.cachedImage);
        try { if (fs.existsSync(imagePath)) fs.unlinkSync(imagePath); } catch {}
      }
      store.deleteById(item.id);
      removed++;
      continue;
    }
    const size = diskSize(item.filePath);
    if (size !== item.size) {
      store.updateItem(item.id, { size });
      refreshed++;
    }
  }
  if (refreshed || removed) {
    emit({
      phase: "sizeRefresh",
      message: `Refreshed size for ${refreshed} file(s)${removed ? `, removed ${removed} missing file(s)` : ""}`,
    });
  }
}

// Serialize manual and automatic scans so they cannot overwrite the same library.
export async function scanDownloadedFolder(
  app: AppContext, folderPath: string, clean: boolean, emit: SseEmitter, signal?: AbortSignal, packFolders: readonly string[] = [],
): Promise<void> {
  await queueDownloadedScan(app, (scanSignal) => scanDownloadedFolderNow(app, folderPath, clean, emit, scanSignal, packFolders), signal);
}

async function queueDownloadedScan(
  app: AppContext, run: (signal: AbortSignal) => Promise<void>, externalSignal?: AbortSignal,
): Promise<void> {
  const controller = new AbortController();
  const signal = externalSignal ? AbortSignal.any([controller.signal, externalSignal]) : controller.signal;
  app.downloadedScanControllers.add(controller);
  const scan = app.downloadedScanQueue.then(() => {
    signal.throwIfAborted();
    return run(signal);
  });
  app.downloadedScanQueue = scan.catch(() => {});
  let abort: () => void = () => {};
  const cancelled = new Promise<never>((_resolve, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
  try { await Promise.race([scan, cancelled]); }
  finally {
    signal.removeEventListener("abort", abort);
    app.downloadedScanControllers.delete(controller);
  }
}

async function scanDownloadedFolderNow(
  app: AppContext,
  folderPath: string,
  clean: boolean,
  emit: SseEmitter,
  signal?: AbortSignal,
  packFolders: readonly string[] = [],
): Promise<void> {
  signal?.throwIfAborted();
  let folderMissing = false;
  try {
    if (!fs.statSync(folderPath).isDirectory()) throw new Error("folderPath is not a directory");
  } catch (error) {
    if (clean || !isMissingPathError(error)) throw error;
    folderMissing = true;
  }
  const store = app.getDownloadedStore();
  if (clean) {
    store.clearStandaloneItems();
    emit({ phase: "purge", message: "Purged old standalone downloaded data; preserved packs" });
  } else {
    refreshExistingFileSizes(app, emit);
  }

  if (folderMissing) {
    emit({ phase: "done", message: "Folder no longer exists — removed missing files", items: store.getAll() });
    return;
  }

  if (!clean) {
    for (const packFolder of packFolders) {
      signal?.throwIfAborted();
      await addDownloadedPackNow(app, packFolder, (event) => {
        if (typeof event !== "object" || event === null || !("phase" in event) || event.phase !== "done") emit(event);
      }, signal);
    }
  }
  const packs = store.getAll().filter((item) => item.kind === "pack");
  // Pack previews and topic mappings can share this cache with standalone files.
  const imagesDir = prepareImagesDirectory(folderPath, clean && packs.length === 0);
  if (clean) emit({ phase: "imagesFolder", message: "Created .images folder" });

  const allFiles = findVideoFiles(folderPath, packs.map((pack) => pack.filePath));
  const files = clean ? allFiles : allFiles.filter((filePath) => !store.exists(filePath));
  emit({ phase: "scan", message: `Found ${files.length} ${clean ? "video" : "new video"} file(s)` });

  if (files.length === 0) {
    emit({ phase: "done", message: clean ? "Scan complete — 0 video file(s) processed" : packFolders.length ? "Refresh complete — packs added" : "No new files found", items: store.getAll() });
    return;
  }

  await processDownloadedFiles(app, files, imagesDir, emit, signal);

  emit({
    phase: "done",
    message: clean ? `Scan complete — ${files.length} video file(s) processed` : `Refresh complete — ${files.length} new file(s) added`,
    items: store.getAll(),
  });
}

// Use the same matching and fallback behavior for folder scans and single files.
async function processDownloadedFiles(
  app: AppContext, files: string[], imagesDir: string, emit: SseEmitter, signal?: AbortSignal, searchTopic = true,
): Promise<void> {
  const store = app.getDownloadedStore();
  for (let index = 0; index < files.length; index++) {
    signal?.throwIfAborted();
    const filePath = files[index]!;
    const fileName = path.basename(filePath);
    emit({ phase: "processing", message: searchTopic ? `Searching for "${fileName}"...` : `Adding "${fileName}"...`, current: index + 1, total: files.length });

    let item: Omit<DownloadedItem, "id" | "createdAt"> = {
        fileName,
        filePath,
        title: null,
        topicUrl: null,
        postImage: null,
        cachedImage: null,
        starring: null,
        productionDate: null,
        duration: null,
        size: diskSize(filePath),
    };
    if (searchTopic) {
      try { item = await discoverTopic(app, filePath, imagesDir, emit, signal); }
      catch (error) {
        signal?.throwIfAborted();
        console.error(`Error processing ${fileName}:`, error);
      }
    }
    signal?.throwIfAborted();
    store.insert(item);
    emit({
      phase: "itemDone",
      message: item.title ? `Found: ${item.title}` : searchTopic ? `No match found for "${fileName}"` : `Added "${fileName}"`,
      current: index + 1,
      total: files.length,
      ...item,
    });
  }
}

export async function addDownloadedFile(app: AppContext, filePath: string, emit: SseEmitter, signal?: AbortSignal, searchTopic = true): Promise<void> {
  await queueDownloadedScan(app, async (scanSignal) => {
    const validation = validateDownloadedFile(filePath, app.loadConfig().downloadedFolder);
    if (!validation.ok) throw new Error(validation.reason);
    const store = app.getDownloadedStore();
    if (store.exists(filePath) || store.getAll().some((item) => item.kind === "pack" && isInsidePack(filePath, item.filePath))) {
      emit({ phase: "done", message: "File is already in the library", items: store.getAll() });
      return;
    }
    const imagesDir = prepareImagesDirectory(path.dirname(filePath));
    await processDownloadedFiles(app, [filePath], imagesDir, emit, scanSignal, searchTopic);
    emit({ phase: "done", message: "File added", items: store.getAll() });
  }, signal);
}

export async function addDownloadedPack(
  app: AppContext, folderPath: string, emit: SseEmitter, signal?: AbortSignal, searchTopic = true,
): Promise<void> {
  await queueDownloadedScan(app, async (scanSignal) => {
    await addDownloadedPackNow(app, folderPath, emit, scanSignal, searchTopic);
  }, signal);
}

async function addDownloadedPackNow(
  app: AppContext, folderPath: string, emit: SseEmitter, signal?: AbortSignal, searchTopic = true,
): Promise<void> {
  const validation = validateDownloadedPack(folderPath, app.loadConfig().downloadedFolder);
  if (!validation.ok) throw new Error(validation.reason);
  const store = app.getDownloadedStore();
  if (store.exists(folderPath)) {
    emit({ phase: "done", message: "Pack is already in the library", items: store.getAll() });
    return;
  }
  if (store.getAll().some((item) => item.kind === "pack" &&
    (isInsidePack(folderPath, item.filePath) || isInsidePack(item.filePath, folderPath)))) {
    throw new Error("Pack overlaps an existing pack");
  }
  const imagesDir = prepareImagesDirectory(path.dirname(folderPath));
  let item: Omit<DownloadedItem, "id" | "createdAt"> = {
    filePath: folderPath, fileName: path.basename(folderPath), kind: "pack", title: null,
    topicUrl: null, postImage: null, cachedImage: null, starring: null,
    productionDate: null, duration: null, size: diskSize(folderPath),
  };
  if (searchTopic) {
    emit({ phase: "processing", message: `Searching for "${item.fileName}"...` });
    try { item = { ...await discoverTopic(app, folderPath, imagesDir, emit, signal), kind: "pack" }; }
    catch { signal?.throwIfAborted(); }
  }
  signal?.throwIfAborted();
  store.insert(item);
  for (const child of store.getAll()) {
    if (isInsidePack(child.filePath, folderPath)) store.deleteById(child.id);
  }
  const saved = store.getAll().find((entry) => entry.filePath === folderPath)!;
  await prepareDownloadedPack(app, saved, emit, signal);
  emit({ phase: "done", message: "Pack added", items: store.getAll() });
}

export async function prepareDownloadedPack(
  app: AppContext, item: DownloadedItem, emit: SseEmitter, signal?: AbortSignal,
): Promise<void> {
  if (item.kind !== "pack") return;
  let prepared = 0;
  emit({ phase: "processing", message: "Resolving and saving pack file previews…" });
  await getPackFiles(app.getDownloadedStore(), item, (file) => {
    if (!file.preparedKey) return;
    emit({ phase: "processing", message: `Prepared: ${file.name}`, current: ++prepared });
  }, signal, undefined, app.loadConfig().packScreenshotMatching, true);
}

export async function fetchTopicTitle(topicUrl: string): Promise<string | null> {
  const browser = await launchChromium({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(topicUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.waitForTimeout(2000);
    const title = await page.locator("h1.maintitle a, h1.topic-title, h1 a").first().textContent().catch(() => null);
    return title?.trim() || null;
  } finally {
    await browser.close();
  }
}

export async function refreshDownloadedItem(
  app: AppContext,
  item: DownloadedItem,
  emit: SseEmitter,
): Promise<void> {
  const store = app.getDownloadedStore();

  if (diskSize(item.filePath) === null) {
    if (item.cachedImage) {
      const imagePath = path.join(path.dirname(item.filePath), ".images", item.cachedImage);
      try { if (fs.existsSync(imagePath)) fs.unlinkSync(imagePath); } catch {}
    }
    store.deleteById(item.id);
    emit({ phase: "done", message: "File no longer exists on disk — removed from library", removed: true });
    return;
  }

  const imagesDir = prepareImagesDirectory(path.dirname(item.filePath));

  if (item.topicUrl) {
    const details = await fetchTopicDetails(item.topicUrl, app.loadConfig(), emit);

    // Only override manually-edited detail fields when the crawler actually
    // recognized them. Missing values (null) keep whatever was previously set.
    const update: {
      title: string | null;
      topicUrl: string;
      postImage: string | null;
      cachedImage: string | null;
      starring: string | null;
      productionDate: string | null;
      duration: string | null;
      size: string | null;
    } = {
      title: item.title,
      topicUrl: item.topicUrl,
      postImage: item.postImage,
      cachedImage: item.cachedImage,
      starring: details.starring ?? item.starring,
      productionDate: details.productionDate ?? item.productionDate,
      duration: details.duration ?? item.duration,
      size: diskSize(item.filePath) ?? item.size,
    };

    // Post image: re-download only when a fresh URL was parsed and it differs
    // from what we already have cached.
    if (details.postImage && details.postImage !== item.postImage) {
      update.postImage = details.postImage;
      const refreshed = await downloadAndCacheImage(details.postImage, item.filePath, imagesDir);
      if (refreshed) update.cachedImage = refreshed;
    }

    store.updateItem(item.id, update);
    await prepareDownloadedPack(app, store.getById(item.id)!, emit);
    emit({
      phase: "done",
      message: "Details refreshed",
      postImage: update.postImage,
      cachedImage: update.cachedImage,
      starring: update.starring,
      productionDate: update.productionDate,
      duration: update.duration,
      size: update.size,
    });
    return;
  }

  const discovered = await discoverTopic(app, item.filePath, imagesDir, emit);
  if (!discovered.topicUrl) {
    emit({ phase: "done", message: "No match found on pornolab" });
    return;
  }
  store.updateTopicInfo(
    item.id,
    discovered.title,
    discovered.topicUrl,
    discovered.postImage,
    discovered.cachedImage,
    discovered.starring,
    discovered.productionDate,
    discovered.duration,
    discovered.size,
  );
  await prepareDownloadedPack(app, store.getById(item.id)!, emit);
  emit({ phase: "done", message: `Found: ${discovered.title}`, ...discovered });
}
