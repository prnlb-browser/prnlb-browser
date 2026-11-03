import { saveDownloadedImageData, validatedDownloadedImage } from "./images.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { DownloadedStore } from "./store.js";
import type { PackFile } from "./pack-types.js";
import type { DownloadedItem } from "../core/types.js";
import type { Page } from "playwright-core";
import { launchChromium } from "../core/browser.js";
import { downloadAndCacheImage } from "../core/images/downloader.js";
import { findVideoFiles, formatFileSize, prepareImagesDirectory } from "./scanner.js";

const run = promisify(execFile);
export interface PackTopicFile { name: string; image: string | null; duration: string | null }
export type PackToken = { text: string } | { image: string };

// Keep each screenshot within the filename section it belongs to, including spoilers.
export function parsePackTokens(tokens: PackToken[]): PackTopicFile[] {
  const files: PackTopicFile[] = [];
  let current: PackTopicFile | undefined;
  for (const token of tokens) {
    if ("image" in token) {
      if (current && !current.image) current.image = token.image;
      continue;
    }
    const names = [...token.text.matchAll(/([^\n<>]*?\.(?:mp4|avi|mkv|mov|wmv|flv|webm|m4v|ts|mpg|mpeg|rmvb|rm))(?=\s|$|[;,])/gi)];
    for (const match of names) {
      const name = match[1]!.replace(/^.*(?:Имя файла|Название файла|File name|Filename)\s*:\s*/i, "").trim();
      current = { name, image: null, duration: null };
      files.push(current);
    }
    const duration = token.text.match(/(?:Продолжительность|Duration|Length|•)\s*:?\s*(\d{1,3}:\d{2}(?::\d{2})?)/i);
    if (current && duration) current.duration = duration[1]!;
    const minutes = token.text.match(/(\d+)\s*min\s*(?:(\d+)\s*s)?/i);
    if (current && !current.duration && minutes) {
      const total = Number(minutes[1]) * 60 + Number(minutes[2] || 0);
      current.duration = `${String(Math.floor(total / 3600)).padStart(2, "0")}:${String(Math.floor(total / 60) % 60).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
    }
  }
  return files;
}

function normalizePackName(name: string): string {
  return path.basename(name.replace(/\\/g, "/")).replace(/\.(mp4|avi|mkv|mov|wmv|flv|webm|m4v|ts|mpg|mpeg|rmvb|rm)$/i, "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

export function matchPackFile(name: string, files: PackTopicFile[]): PackTopicFile | undefined {
  const key = normalizePackName(name);
  return files.find((file) => file.image && normalizePackName(file.name) === key)
    ?? files.find((file) => normalizePackName(file.name) === key);
}

export async function extractPackTopicFiles(page: Page): Promise<PackTopicFile[]> {
  const tokens = await page.locator(".post-user-message").first().evaluate((root) => {
    const result: ({ text: string } | { image: string })[] = [];
    const visit = (node: Node): void => {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.textContent?.trim()) result.push({ text: node.textContent });
        return;
      }
      if (node instanceof Element && node.matches("h3.sp-title")) return;
      if (node instanceof Element && node.matches(".sp-head")) {
        const section = node.parentElement;
        const heading = node.textContent?.trim() || "";
        if (section?.querySelector("var.postImg, img") && !section.querySelector(".sp-body .sp-wrap")) {
          result.push({ text: /\.(mp4|avi|mkv|mov|wmv|flv|webm|m4v|ts|mpg|mpeg|rmvb|rm)(?:\s|$)/i.test(heading) ? heading : `${heading}.mp4` });
        }
        return;
      }
      if (node instanceof Element && node.matches("var.postImg, img")) {
        const source = node.getAttribute("title") || node.getAttribute("src");
        const href = node.closest("a")?.getAttribute("href");
        if (source) result.push({ image: new URL(href || source, location.href).href });
        return;
      }
      for (const child of Array.from(node.childNodes)) visit(child);
    };
    visit(root);
    return result;
  });
  return parsePackTokens(tokens);
}

async function topicFiles(topicUrl: string, signal?: AbortSignal): Promise<PackTopicFile[]> {
  const browser = await launchChromium({ headless: true });
  const close = () => { void browser.close().catch(() => {}); };
  signal?.addEventListener("abort", close, { once: true });
  try {
    signal?.throwIfAborted();
    const page = await browser.newPage();
    await page.goto(topicUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
    return await extractPackTopicFiles(page);
  } finally { signal?.removeEventListener("abort", close); await browser.close(); }
}

export async function getPackFiles(
  store: DownloadedStore, item: DownloadedItem, onFile?: (file: PackFile) => void,
  signal?: AbortSignal, onlyFilePath?: string,
): Promise<PackFile[]> {
  signal?.throwIfAborted();
  const paths = findVideoFiles(item.filePath).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const existingPaths = new Set(paths);
  for (const old of store.getPackFiles(item.id)) {
    if (!existingPaths.has(old.filePath)) store.deletePackFile(old.id);
  }
  const files = paths.map((filePath) => {
    const stat = fs.statSync(filePath);
    return store.upsertPackFile(item.id, { name: path.relative(item.filePath, filePath), filePath,
      size: formatFileSize(stat.size), sizeBytes: stat.size, mtimeMs: stat.mtimeMs });
  }).filter((file) => !onlyFilePath || file.filePath === onlyFilePath);
  for (const file of files) onFile?.(file);
  const imagesDir = prepareImagesDirectory(path.dirname(item.filePath));
  const keyFor = (file: PackFile) => createHash("sha256").update(file.filePath + file.sizeBytes + file.mtimeMs + (item.topicUrl ?? "")).digest("hex");
  const needsPreparation = (file: PackFile) => file.preparedKey !== keyFor(file)
    || !!file.cachedImage && !fs.existsSync(path.join(imagesDir, file.cachedImage));
  const mappingPath = path.join(imagesDir, createHash("sha256").update(item.filePath + (item.topicUrl ?? "")).digest("hex") + ".json");
  let mappings: PackTopicFile[] = [];
  if (item.topicUrl && files.some(needsPreparation)) {
    try { mappings = JSON.parse(fs.readFileSync(mappingPath, "utf8")) as PackTopicFile[]; }
    catch {
      try {
        mappings = await topicFiles(item.topicUrl, signal);
        fs.writeFileSync(mappingPath, JSON.stringify(mappings));
      } catch { signal?.throwIfAborted(); /* Local videos remain available offline. */ }
    }
  }
  const result: PackFile[] = [];
  for (const file of files) {
    signal?.throwIfAborted();
    if (!needsPreparation(file)) { result.push(file); continue; }
    const match = matchPackFile(file.name, mappings);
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
    let cachedImage = file.imageOverride ? file.cachedImage : fs.existsSync(previewPath) ? preview : null;
    if (!file.imageOverride && !cachedImage && match?.image) {
      const downloaded = await downloadAndCacheImage(match.image, `${file.filePath}:${item.topicUrl}`, imagesDir, signal).catch(() => null);
      if (downloaded) cachedImage = validatedDownloadedImage(imagesDir, downloaded);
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
