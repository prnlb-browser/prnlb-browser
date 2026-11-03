import { request } from "playwright-core";
import type { Config, CrawlProgress } from "../types.js";
import { getBrowserContext, ensureLoggedIn } from "./session.js";

export function trackerUrl(raw: unknown, kind: "topic" | "torrent"): string {
  if (typeof raw !== "string") throw new Error(`Invalid ${kind} URL`);
  const url = new URL(raw, "https://pornolab.net/forum/");
  const endpoint = kind === "topic" ? "viewtopic.php" : "dl.php";
  if (url.protocol !== "https:" || url.hostname !== "pornolab.net" || url.port || url.username || url.password ||
      url.pathname !== `/forum/${endpoint}` || !/^\d+$/.test(url.searchParams.get("t") ?? "")) {
    throw new Error(`Invalid ${kind} URL`);
  }
  return `https://pornolab.net/forum/${endpoint}?t=${url.searchParams.get("t")}`;
}

// Parse bencode without decoding binary pieces; reject login/error HTML and truncated files.
export function validateTorrent(data: Buffer): void {
  let offset = 0;
  let hasInfo = false;
  const fail = (): never => { throw new Error("Tracker did not return a valid .torrent file (login or download may have failed)"); };
  function parse(depth: number): void {
    if (depth > 100 || offset >= data.length) fail();
    const token = data[offset];
    if (token === 100 || token === 108) {
      offset++;
      while (data[offset] !== 101) {
        if (token === 100) {
          const key = string();
          if (depth === 0 && key.equals(Buffer.from("info"))) {
            if (data[offset] !== 100) fail();
            hasInfo = true;
          }
        }
        parse(depth + 1);
      }
      offset++;
    } else if (token === 105) {
      const end = data.indexOf(101, ++offset);
      if (end < 0 || !/^-?(0|[1-9]\d*)$/.test(data.subarray(offset, end).toString("ascii"))) fail();
      offset = end + 1;
    } else { string(); }
  }
  function string(): Buffer {
    const colon = data.indexOf(58, offset);
    if (colon < 0 || !/^(0|[1-9]\d*)$/.test(data.subarray(offset, colon).toString("ascii"))) fail();
    const length = Number(data.subarray(offset, colon).toString("ascii"));
    offset = colon + 1;
    if (!Number.isSafeInteger(length) || offset + length > data.length) fail();
    const value = data.subarray(offset, offset + length);
    offset += length;
    return value;
  }
  if (data.length > 16 * 1024 * 1024 || data[0] !== 100) fail();
  parse(0);
  if (offset !== data.length || !hasInfo) fail();
}

export async function fetchTorrent(
  url: string, config: Config, signal: AbortSignal, emit: (progress: CrawlProgress) => void,
): Promise<Buffer> {
  signal.throwIfAborted();
  const { context, page } = await getBrowserContext(config);
  const close = () => { void page.close().catch(() => {}); };
  signal.addEventListener("abort", close, { once: true });
  try {
    signal.throwIfAborted();
    await ensureLoggedIn(page, config, emit);
    signal.throwIfAborted();
    // A separate API context can be disposed on cancellation without affecting search tabs.
    const downloadUrl = trackerUrl(url, "torrent");
    const api = await request.newContext({
      storageState: await context.storageState(),
      userAgent: await page.evaluate(() => navigator.userAgent),
      extraHTTPHeaders: { Referer: downloadUrl.replace("dl.php", "viewtopic.php") },
    });
    const dispose = () => { void api.dispose().catch(() => {}); };
    signal.addEventListener("abort", dispose, { once: true });
    try {
      signal.throwIfAborted();
      const response = await api.get(downloadUrl, { timeout: 60_000 });
      if (!response.ok()) throw new Error(`Torrent download failed: HTTP ${response.status()}`);
      const data = await response.body();
      validateTorrent(data);
      return data;
    } finally {
      signal.removeEventListener("abort", dispose);
      await api.dispose();
    }
  } finally {
    signal.removeEventListener("abort", close);
    await page.close().catch(() => {});
  }
}
