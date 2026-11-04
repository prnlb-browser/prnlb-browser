import { saveDownloadedImageData, validatedDownloadedImage } from "./images.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { DownloadedStore } from "./store.js";
import type { PackFile } from "./pack-types.js";
import { extractPackOcrFiles } from "./pack-ocr.js";
import type { Config, DownloadedItem } from "../core/types.js";
import type { Page } from "playwright-core";
import { launchChromium } from "../core/browser.js";
import { downloadAndCacheImage } from "../core/images/downloader.js";
import { findVideoFiles, formatFileSize, prepareImagesDirectory } from "./scanner.js";

const run = promisify(execFile);
const PACK_PREVIEW_VERSION = "screenshot-source-cache-v5";
export interface PackTopicFile { name: string; image: string | null; duration: string | null; nameKind?: "filename" | "title" }
export type PackToken = { text: string } | { heading: string } | { image: string } | { scope: "start" | "end" };

// Keep each screenshot within the filename section it belongs to, including spoilers.
export function parsePackTokens(tokens: PackToken[]): PackTopicFile[] {
  const files: PackTopicFile[] = [];
  let current: PackTopicFile | undefined;
  let pending: PackTopicFile[] = [];
  let inheritedAmbiguity = false;
  const scopes: { current: PackTopicFile | undefined; pending: PackTopicFile[]; inheritedAmbiguity: boolean }[] = [];
  const pendingAmbiguous = () => new Set(pending.map((file) => normalizePackName(file.name))).size > 1;
  const addFile = (file: PackTopicFile) => {
    if (current?.image) pending = [];
    if (!pending.length) inheritedAmbiguity = false;
    pending.push(file); current = file; files.push(file);
  };
  for (const token of tokens) {
    if ("scope" in token) {
      if (token.scope === "start") {
        scopes.push({ current, pending, inheritedAmbiguity });
        inheritedAmbiguity = inheritedAmbiguity || pendingAmbiguous();
        pending = [];
      } else {
        const parent = scopes.pop();
        current = parent?.current; pending = parent?.pending || []; inheritedAmbiguity = parent?.inheritedAmbiguity || false;
      }
      continue;
    }
    if ("image" in token) {
      if (current && !current.image && !inheritedAmbiguity && !pendingAmbiguous()) {
        current.image = token.image; pending = [];
      }
      continue;
    }
    const text = "heading" in token ? token.heading : token.text;
    const names = [...text.matchAll(/([^\n<>]*?\.(?:mp4|avi|mkv|mov|wmv|flv|webm|m4v|ts|mpg|mpeg|rmvb|rm))(?=\s|$|[;,])/gi)];
    for (const match of names) {
      const name = match[1]!.replace(/^.*(?:Имя файла|Название файла|File name|Filename)\s*:\s*/i, "").trim();
      addFile({ name, image: null, duration: null, nameKind: "filename" });
    }
    if (!names.length && "heading" in token && text.trim()
      && !/^(?:screenshots?|скриншоты|scenes?|сцены|информация|описание|media\s*info|mediainfo)$/i.test(text.trim())) {
      addFile({ name: text.trim(), image: null, duration: null, nameKind: "title" });
    }
    const duration = text.match(/(?:Продолжительность|Duration|Length|•)\s*:?\s*(\d{1,3}:\d{2}(?::\d{2})?)/i);
    if (current && duration) current.duration = duration[1]!;
    const minutes = text.match(/(\d+)\s*min\s*(?:(\d+)\s*s)?/i);
    if (current && !current.duration && minutes) {
      const total = Number(minutes[1]) * 60 + Number(minutes[2] || 0);
      current.duration = `${String(Math.floor(total / 3600)).padStart(2, "0")}:${String(Math.floor(total / 60) % 60).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
    }
  }
  return files;
}

// Preserve punctuation, whitespace and extensions: IMG_1 and IMG1 are different files.
function normalizePackName(name: string): string {
  return name.replace(/\\/g, "/").normalize("NFC").toLowerCase();
}

function selectUnambiguousPackMatch(files: PackTopicFile[]): PackTopicFile | undefined {
  const images = new Set(files.flatMap((file) => file.image ? [file.image] : []));
  if (images.size > 1) return undefined;
  return files.find((file) => file.image) ?? files[0];
}

export function matchPackFile(name: string, files: PackTopicFile[], localNames: readonly string[] = [name]): PackTopicFile | undefined {
  const key = normalizePackName(name);
  const basename = path.posix.basename(key);
  const localBasenames = localNames.filter((local) => path.posix.basename(normalizePackName(local)) === basename);
  if (localNames.filter((local) => normalizePackName(local) === key).length > 1
    || !key.includes("/") && localBasenames.length !== 1) return undefined;
  const exact = files.filter((file) => file.nameKind !== "title" && normalizePackName(file.name) === key);
  if (exact.length) return selectUnambiguousPackMatch(exact);

  // A bare filename cannot distinguish identical filenames in different subfolders.
  if (localBasenames.length !== 1) return undefined;
  const byBasename = files.filter((file) => file.nameKind !== "title" && path.posix.basename(normalizePackName(file.name)) === basename);
  if (byBasename.length) return selectUnambiguousPackMatch(byBasename);

  // Some topics omit the extension in a scene heading. Match its entire stem only,
  // and only when that stem identifies one local file (e.g. not both .mp4 and .mkv).
  const stem = path.posix.parse(basename).name;
  if (localNames.filter((local) => path.posix.parse(path.posix.basename(normalizePackName(local))).name === stem).length !== 1) return undefined;
  return selectUnambiguousPackMatch(files.filter((file) => file.nameKind === "title" && normalizePackName(file.name) === stem));
}

export interface PackTopicSection { title: string; imageUrls: string[]; details: string }

export function parsePackTopicSections(sections: PackTopicSection[]): PackTopicFile[] {
  return sections.flatMap((section) => {
    // The spoiler title owns the filename. Body text must never rename the section.
    const duration = section.details.match(/(?:Продолжительность|Duration|Length)\s*:?\s*\d{1,3}:\d{2}(?::\d{2})?/i)
      ?? section.details.match(/\d+\s*min\s*(?:\d+\s*s)?/i);
    return parsePackTokens([{ heading: section.title }, { text: duration?.[0] || "" },
      ...section.imageUrls.map((image) => ({ image }))]);
  });
}

export async function extractPackTopicFiles(page: Page): Promise<PackTopicFile[]> {
  const sections = await page.locator(".post-user-message").first().evaluate((root) => {
    const screenshots = Array.from(root.querySelectorAll(".sp-wrap")).filter((section) =>
      /^(?:скриншоты|screenshots?)$/i.test(section.querySelector(":scope > .sp-head")?.textContent?.trim() || ""));
    const seen = new Set<Element>();
    const entries: { title: string; imageUrls: string[]; details: string }[] = [];
    for (const screenshotsSection of screenshots) {
      const screenshotsBody = screenshotsSection.querySelector(":scope > .sp-body");
      if (!screenshotsBody) continue;
      for (const child of Array.from(screenshotsBody.querySelectorAll(".sp-wrap"))) {
        if (seen.has(child)) continue;
        seen.add(child);
        const title = child.querySelector(":scope > .sp-head")?.textContent?.trim() || "";
        const body = child.querySelector(":scope > .sp-body");
        if (!title || !body) continue;
        const imageUrls = Array.from(body.querySelectorAll("var.postImg, img"))
          .filter((image) => image.closest(".sp-wrap") === child && !(image.matches("img") && image.closest("var.postImg")))
          .flatMap((image) => {
            const source = image.getAttribute("title") || image.getAttribute("src");
            const href = image.closest("a")?.getAttribute("href");
            if (!source) return [];
            try { return [new URL(href || source, location.href).href]; } catch { return []; }
          });
        const ownBody = body.cloneNode(true) as Element;
        ownBody.querySelectorAll(".sp-wrap, .sp-title").forEach((node) => node.remove());
        entries.push({ title, imageUrls: [...new Set(imageUrls)], details: ownBody.textContent || "" });
      }
    }
    return entries;
  });
  return parsePackTopicSections(sections);
}

async function topicFiles(topicUrl: string, mode: "html" | "ocr", imagesDir: string, signal?: AbortSignal): Promise<PackTopicFile[]> {
  const browser = await launchChromium({ headless: true });
  const close = () => { void browser.close().catch(() => {}); };
  signal?.addEventListener("abort", close, { once: true });
  try {
    signal?.throwIfAborted();
    const page = await browser.newPage();
    await page.goto(topicUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
    return mode === "ocr" ? await extractPackOcrFiles(page, imagesDir, signal) : await extractPackTopicFiles(page);
  } finally { signal?.removeEventListener("abort", close); await browser.close(); }
}

export async function getPackFiles(
  store: DownloadedStore, item: DownloadedItem, onFile?: (file: PackFile) => void,
  signal?: AbortSignal, onlyFilePath?: string, matching: Config["packScreenshotMatching"] = "html", refresh = false,
): Promise<PackFile[]> {
  signal?.throwIfAborted();
  const mode = matching === "ocr" ? "ocr" : "html";
  const previewVersion = `${PACK_PREVIEW_VERSION}:${mode}`;
  const keyFor = (file: PackFile) => createHash("sha256").update(JSON.stringify([previewVersion, file.filePath, file.sizeBytes, file.mtimeMs, item.topicUrl])).digest("hex");
  const paths = findVideoFiles(item.filePath).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const existingPaths = new Set(paths);
  const oldFiles = store.getPackFiles(item.id);
  for (const old of oldFiles) {
    if (!existingPaths.has(old.filePath)) store.deletePackFile(old.id);
  }
  const files = paths.map((filePath) => {
    const stat = fs.statSync(filePath);
    const file = store.upsertPackFile(item.id, { name: path.relative(item.filePath, filePath), filePath,
      size: formatFileSize(stat.size), sizeBytes: stat.size, mtimeMs: stat.mtimeMs });
    if ((!onlyFilePath || file.filePath === onlyFilePath) && !file.imageOverride && (refresh || file.preparedKey !== keyFor(file))) {
      return store.updatePackFile(file.id, { cachedImage: null, screenshotUrl: null, preparedKey: null })!;
    }
    return file;
  }).filter((file) => !onlyFilePath || file.filePath === onlyFilePath);
  for (const file of files) onFile?.(file);
  const imagesDir = prepareImagesDirectory(path.dirname(item.filePath));
  const needsPreparation = (file: PackFile) => refresh || file.preparedKey !== keyFor(file)
    || !!file.cachedImage && !fs.existsSync(path.join(imagesDir, file.cachedImage));
  const mappingPath = path.join(imagesDir, createHash("sha256").update(JSON.stringify([previewVersion, item.filePath, item.topicUrl])).digest("hex") + ".json");
  let mappings: PackTopicFile[] = [];
  if (item.topicUrl && files.some(needsPreparation)) {
    let cached = false;
    if (!refresh) {
      try { mappings = JSON.parse(fs.readFileSync(mappingPath, "utf8")) as PackTopicFile[]; cached = true; }
      catch { /* Fetch uncached topic mappings below. */ }
    }
    if (!cached) {
      try {
        mappings = await topicFiles(item.topicUrl, mode, imagesDir, signal);
        fs.writeFileSync(mappingPath, JSON.stringify(mappings));
      } catch { signal?.throwIfAborted(); /* Local videos remain available offline. */ }
    }
  }
  const localNames = paths.map((filePath) => path.relative(item.filePath, filePath));
  const result: PackFile[] = [];
  for (const file of files) {
    signal?.throwIfAborted();
    if (!needsPreparation(file)) { result.push(file); continue; }
    const match = matchPackFile(file.name, mappings, localNames);
    const key = keyFor(file);
    const preview = `${key}.jpg`;
    const previewPath = path.join(imagesDir, preview);
    let duration = match?.duration ?? file.duration;
    let durationSeconds = duration ? duration.split(":").reduce((sum, part) => sum * 60 + Number(part), 0) : null;
    let width = file.width;
    let height = file.height;
    try {
      const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height", "-of", "json", file.filePath], { timeout: 15_000, signal });
      const data = JSON.parse(stdout) as { format?: { duration?: string }; streams?: { codec_type?: string; width?: number; height?: number }[] };
      const seconds = Number(data.format?.duration);
      if (Number.isFinite(seconds) && seconds > 0) {
        durationSeconds = seconds;
        const total = Math.round(seconds);
        duration = `${String(Math.floor(total / 3600)).padStart(2, "0")}:${String(Math.floor(total / 60) % 60).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
      }
      const video = data.streams?.find((stream) => stream.codec_type === "video");
      width = video?.width ?? null; height = video?.height ?? null;
    } catch { signal?.throwIfAborted(); /* ffprobe is optional. */ }
    let cachedImage = file.imageOverride ? file.cachedImage : !match?.image && fs.existsSync(previewPath) ? preview : null;
    if (!file.imageOverride && !cachedImage && match?.image) {
      // Existing bytes may be reused by source URL, never by the previous file assignment.
      const previous = oldFiles.find((old) => !old.imageOverride && old.screenshotUrl === match.image
        && old.cachedImage && fs.existsSync(path.join(imagesDir, old.cachedImage)));
      if (previous?.cachedImage) cachedImage = validatedDownloadedImage(imagesDir, previous.cachedImage);
      if (!cachedImage) {
        // Include the source: rematching a file must not overwrite bytes that
        // another member reused from its previous screenshot assignment.
        const downloaded = await downloadAndCacheImage(match.image,
          JSON.stringify([PACK_PREVIEW_VERSION, file.filePath, item.topicUrl, match.image]), imagesDir, signal);
        if (downloaded) cachedImage = validatedDownloadedImage(imagesDir, downloaded);
      }
    }
    if (!file.imageOverride && !cachedImage) {
      try {
        const seek = durationSeconds ? Math.min(10, durationSeconds * 0.1) : 0;
        await run("ffmpeg", ["-nostdin", "-y", "-ss", String(seek), "-i", file.filePath, "-frames:v", "1", "-vf", "scale=1280:-2", previewPath], { timeout: 20_000, signal });
        cachedImage = preview;
      } catch { signal?.throwIfAborted(); /* Unsupported files can still be played. */ }
    }
    signal?.throwIfAborted();
    // Read current user fields when saving: edits made while preparation runs win.
    const current = store.getPackFile(file.id);
    if (!current) continue;
    const updated = store.updatePackFile(file.id, { ...(!current.durationOverride ? { duration, durationSeconds } : {}), width, height,
      ...(!current.imageOverride ? { cachedImage, screenshotUrl: match?.image ?? null } : {}), preparedKey: key })!;
    result.push(updated); onFile?.(updated);
  }
  return result;
}

export async function editPackScreenshot(
  item: DownloadedItem, file: PackFile, source: { screenshotUrl?: unknown; imageData?: unknown },
): Promise<{ cachedImage: string; screenshotUrl: string | null; imageOverride: number }> {
  const imagesDir = prepareImagesDirectory(path.dirname(item.filePath));
  const key = `pack-file:${file.id}:${Date.now()}:${Math.random()}`;
  if (typeof source.imageData === "string") {
    const cachedImage = saveDownloadedImageData(source.imageData, imagesDir, key);
    return { cachedImage, screenshotUrl: null, imageOverride: 1 };
  }
  if (typeof source.screenshotUrl !== "string") throw new Error("Provide an image URL or select an image file");
  const url = new URL(source.screenshotUrl.trim());
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Use an HTTP or HTTPS image URL");
  const downloaded = await downloadAndCacheImage(url.href, key, imagesDir);
  const cachedImage = downloaded ? validatedDownloadedImage(imagesDir, downloaded) : null;
  if (!cachedImage) throw new Error("Unable to resolve or download the screenshot");
  return { cachedImage, screenshotUrl: url.href, imageOverride: 1 };
}

export function parsePackDuration(raw: unknown): { duration: string | null; durationSeconds: number | null; durationOverride: number } {
  if (raw === null || raw === "") return { duration: null, durationSeconds: null, durationOverride: 1 };
  if (typeof raw !== "string" || !/^\d{1,4}:[0-5]\d(?::[0-5]\d)?$/.test(raw.trim())) {
    throw new Error("Enter duration as HH:MM:SS or MM:SS");
  }
  const durationSeconds = raw.trim().split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
  const duration = `${String(Math.floor(durationSeconds / 3600)).padStart(2, "0")}:${String(Math.floor(durationSeconds / 60) % 60).padStart(2, "0")}:${String(durationSeconds % 60).padStart(2, "0")}`;
  return { duration, durationSeconds, durationOverride: 1 };
}
