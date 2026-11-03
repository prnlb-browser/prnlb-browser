import type { Browser, BrowserContext, Page } from "playwright-core";
import type { Config, CrawlProgress } from "../types.js";
import { launchChromium } from "../browser.js";
import { loginToTracker } from "./login.js";

// --- Shared browser management ---

let sharedBrowser: Browser | null = null;
let sharedContext: BrowserContext | null = null;
let loggedIn = false;
let initializing: Promise<void> | null = null;
let authentication: Promise<void> | null = null;

export async function getBrowserContext(config: Config, signal?: AbortSignal): Promise<{ browser: Browser; context: BrowserContext; page: Page }> {
  signal?.throwIfAborted();
  if (!sharedBrowser?.isConnected() || !sharedContext) {
    initializing ??= (async () => {
      sharedBrowser = await launchChromium({ headless: config.headless ?? true });
      sharedContext = await sharedBrowser.newContext({
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36",
      });
      loggedIn = false;
    })().finally(() => { initializing = null; });
    await initializing;
  }
  signal?.throwIfAborted();
  const page = await sharedContext!.newPage();
  const cancel = () => { void page.close().catch(() => {}); };
  signal?.addEventListener("abort", cancel, { once: true });
  page.once("close", () => signal?.removeEventListener("abort", cancel));
  if (signal?.aborted) { await page.close(); signal.throwIfAborted(); }
  return { browser: sharedBrowser!, context: sharedContext!, page };
}

// --- Login helper ---

export async function ensureLoggedIn(page: Page, config: Config, onProgress?: (p: CrawlProgress) => void): Promise<void> {
  if (loggedIn) return;
  if (!authentication) {
    authentication = loginToTracker(page, config, onProgress).then(() => { loggedIn = true; })
      .finally(() => { authentication = null; });
  } else {
    onProgress?.({ phase: "login", message: "Waiting for tracker authentication..." });
  }
  // Only one page submits a login/captcha at a time in the shared cookie context.
  // A waiting task can still be cancelled without closing the login owner's page.
  let closed: () => void = () => {};
  const cancelled = new Promise<never>((_resolve, reject) => {
    closed = () => reject(new Error("Authentication cancelled"));
    page.once("close", closed);
    if (page.isClosed()) closed();
  });
  try { await Promise.race([authentication, cancelled]); }
  finally { page.off("close", closed); }
}
