import type { RouteHandler } from "./router.js";
import { startSse } from "./http.js";

/** Shared notification transport. Features subscribe without knowing producers. */
export const handleDataEventRoutes: RouteHandler = async ({ res, url, method, app }) => {
  if (url.pathname !== "/api/events" || method !== "GET") return false;
  const emit = startSse(res);
  const unsubscribe = app.dataEvents.subscribe(emit);
  // A reconnect may have missed changes, so subscribers revalidate on ready.
  emit({ type: "ready" });
  res.on("close", unsubscribe);
  return true;
};
