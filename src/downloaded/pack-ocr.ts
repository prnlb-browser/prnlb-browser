import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { createWorker, PSM, type Worker } from "tesseract.js";
import type { Page } from "playwright-core";
import { downloadAndCacheImage } from "../core/images/downloader.js";
import { validatedCachedImage } from "../core/images/local.js";
import type { PackTopicFile } from "./pack.js";

/** Keep full filenames and punctuation; uncertain OCR must not guess a nearby file. */
export function parsePackOcrText(text: string, image: string): PackTopicFile[] {
  const namesText = text.replace(/^[\t ]*(?:file\s*name|filename|имя файла|название файла|file)\s*:\s*/gim, "");
  return namesText.split(/\r?\n/).flatMap((line) => {
    const name = line.trim().replace(/^["“]|["”]$/g, "").replace(/\.\s+(?=(?:mp4|avi|mkv|mov|wmv|flv|webm|m4v|ts|mpg|mpeg|rmvb|rm)$)/i, ".");
    if (!/\.(?:mp4|avi|mkv|mov|wmv|flv|webm|m4v|ts|mpg|mpeg|rmvb|rm)$/i.test(name)) return [];
    return [{ name, image, duration: null, nameKind: "filename" as const }];
  });
}

/** Inspect all first-post images independently of their surrounding file labels. */
export async function extractPackOcrFiles(page: Page, imagesDir: string, signal?: AbortSignal): Promise<PackTopicFile[]> {
  const urls = await page.locator(".post-user-message").first().evaluate((root) => {
    const images = Array.from(root.querySelectorAll("var.postImg, img"))
      .filter((image) => !(image.matches("img") && image.closest("var.postImg")))
      .flatMap((image) => {
        const source = image.closest("a")?.getAttribute("href") || image.getAttribute("title") || image.getAttribute("src");
        if (!source) return [];
        try { const url = new URL(source, location.href); return /^https?:$/.test(url.protocol) ? [url.href] : []; }
        catch { return []; }
      });
    return [...new Set(images)];
  });
  if (!urls.length) return [];
  signal?.throwIfAborted();
  let worker: Worker | undefined;
  let aborted = false;
  const stop = () => { aborted = true; void worker?.terminate().catch(() => {}); };
  const canvasContext = await page.context().browser()!.newContext();
  signal?.addEventListener("abort", stop, { once: true });
  const languageDir = fs.mkdtempSync(path.join(os.tmpdir(), "prnlb-ocr-"));
  try {
    signal?.throwIfAborted();
    // Both languages must share a directory. Copy bundled data out of the
    // read-only app archive; nothing is fetched from a language-data CDN.
    for (const code of ["eng", "rus"]) {
      fs.copyFileSync(require.resolve(`@tesseract.js-data/${code}/4.0.0/${code}.traineddata.gz`),
        path.join(languageDir, `${code}.traineddata.gz`));
    }
    const canvasPage = await canvasContext.newPage();
    worker = await createWorker("eng+rus", 1, { langPath: languageDir, cacheMethod: "none", errorHandler: () => {} });
    signal?.throwIfAborted();
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const files: PackTopicFile[] = [];
    for (const url of urls) {
      signal?.throwIfAborted();
      try {
        const downloaded = await downloadAndCacheImage(url, `pack-ocr:${url}`, imagesDir, signal);
        const cached = downloaded && validatedCachedImage(imagesDir, downloaded);
        if (!cached) continue;
        const source = fs.readFileSync(path.join(imagesDir, cached)).toString("base64");
        // Read only the header, enlarged to help small contact-sheet text.
        const header = await canvasPage.evaluate(async (base64) => {
          const image = new Image();
          image.src = `data:image/jpeg;base64,${base64}`;
          await image.decode();
          const height = Math.min(image.naturalHeight, 80);
          const scale = Math.min(2, 4096 / image.naturalWidth);
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(height * scale);
          const context = canvas.getContext("2d")!;
          context.fillStyle = "white"; context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, image.naturalWidth, height, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL("image/png").split(",")[1]!;
        }, source);
        const { data } = await recognizeWithAbort(worker, Buffer.from(header, "base64"), signal);
        let recognized = parsePackOcrText(data.text, url);
        if (!recognized.length) {
          // Mixed-language recognition can insert characters into Latin extensions.
          // Retry in English, retaining exact filename matching rather than guessing.
          await worker.reinitialize("eng");
          await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
          try {
            const retry = await recognizeWithAbort(worker, Buffer.from(header, "base64"), signal);
            recognized = parsePackOcrText(retry.data.text, url);
          } finally {
            signal?.throwIfAborted();
            await worker.reinitialize("eng+rus");
            await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
          }
        }
        files.push(...recognized);
      } catch { signal?.throwIfAborted(); /* One unreadable image must not stop the pack. */ }
    }
    return files;
  } finally {
    signal?.removeEventListener("abort", stop);
    if (worker && !aborted) await worker.terminate();
    // Initialization may finish after cancellation; release that worker too.
    if (worker && aborted) await worker.terminate().catch(() => {});
    await canvasContext.close().catch(() => {});
    fs.rmSync(languageDir, { recursive: true, force: true });
  }
}

async function recognizeWithAbort(worker: Worker, bytes: Buffer, signal?: AbortSignal) {
  signal?.throwIfAborted();
  let rejectAbort: (reason: unknown) => void = () => {};
  const abort = new Promise<never>((_resolve, reject) => { rejectAbort = reject; });
  const onAbort = () => rejectAbort(signal?.reason ?? new Error("Aborted"));
  signal?.addEventListener("abort", onAbort, { once: true });
  try { return await Promise.race([worker.recognize(bytes), abort]); }
  finally { signal?.removeEventListener("abort", onAbort); }
}
