import type { RouteHandler } from "./router.js";
import { startSse } from "./http.js";

/** Shared notification transport. Features subscribe without knowing producers. */
export const handleDataEventRoutes: RouteHandler = async ({ res, url, method, app }) => {
  if (url.pathname !== "/api/events" || method !== "GET") return false;
  const emit = startSse(res);
  const unsubscribe = app.dataEvents.subscribe(emit);
  const crawlListener = (progress: Parameters<typeof app.emitCrawlProgress>[0]) => emit(progress);
  app.crawl.listeners.add(crawlListener);
  // A reconnect may have missed changes, so subscribers revalidate on ready.
  emit({ type: "ready" });
  if (app.crawl.lastProgress) emit(app.crawl.lastProgress);
  if (!app.crawl.isRunning) emit({ phase: "idle", message: "Ready" });
  res.on("close", () => {
    unsubscribe();
    app.crawl.listeners.delete(crawlListener);
  });
  return true;
};
