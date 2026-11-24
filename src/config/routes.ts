import { normalizeMcpSettings } from "../core/mcp/listener.js";
import type { Config } from "../core/types.js";
import type { RouteHandler } from "../core/server/router.js";
import { normalizeTorrentAction } from "../core/torrent-action.js";
import { json, readJson, startSse } from "../core/server/http.js";
import { resolverRegistry } from "../core/images/registry.js";
import { getKnownTags } from "../core/known-tags.js";
import { deleteKnownTag, updateKnownTag, TagManagementError, type TagUpdateInput } from "../core/tag-management.js";

export const handleConfigRoutes: RouteHandler = async ({ req, res, url, method, app }) => {
  const taskPath = url.pathname.startsWith("/api/config/torrent-tasks");
  if ((taskPath || url.pathname === "/api/config") && method !== "GET") {
    const origin = req.headers.origin;
    if (req.headers["sec-fetch-site"] === "cross-site" ||
        (origin && origin !== `http://${req.headers.host}`)) {
      json(res, { error: "Cross-origin settings and task changes are not allowed" }, 403);
      return true;
    }
  }
  if (url.pathname === "/api/config/torrent-tasks/events" && method === "GET") {
    const emit = startSse(res);
    const send = () => emit({ tasks: app.torrentActions.list() });
    const unsubscribe = app.torrentActions.subscribe(send);
    const heartbeat = setInterval(() => emit({ heartbeat: true }), 15_000);
    send();
    res.on("close", () => { clearInterval(heartbeat); unsubscribe(); });
    return true;
  }
  if (url.pathname === "/api/config/torrent-tasks" && method === "GET") {
    json(res, { tasks: app.torrentActions.list() }); return true;
  }
  if (url.pathname === "/api/config/torrent-tasks" && method === "POST") {
    try { json(res, app.torrentActions.start(await readJson<unknown>(req)), 202); }
    catch (error) { json(res, { error: error instanceof Error ? error.message : "Unable to start task" }, 400); }
    return true;
  }
  const taskMatch = url.pathname.match(/^\/api\/config\/torrent-tasks\/([^/]+)(\/cancel)?$/);
  if (taskMatch && ((method === "POST" && taskMatch[2]) || (method === "DELETE" && !taskMatch[2]))) {
    const ok = method === "DELETE" ? app.torrentActions.dismiss(taskMatch[1]!) : app.torrentActions.cancel(taskMatch[1]!);
    json(res, ok ? { ok: true } : { error: "Task missing or action unavailable" }, ok ? 200 : 409);
    return true;
  }
  if (url.pathname === "/api/config/tags" && method === "GET") {
    json(res, { tags: getKnownTags(app) });
    return true;
  }

  if (url.pathname === "/api/config/tags" && (method === "PATCH" || method === "DELETE")) {
    let raw: unknown;
    try {
      raw = await readJson<unknown>(req);
    } catch {
      json(res, { error: "Invalid JSON body" }, 400);
      return true;
    }
    const body = raw && typeof raw === "object"
      ? raw as TagUpdateInput
      : {};
    try {
      json(res, method === "PATCH" ? updateKnownTag(app, body) : deleteKnownTag(app, body.name));
    } catch (error) {
      if (!(error instanceof TagManagementError)) throw error;
      json(res, { error: error.message }, error.status);
    }
    return true;
  }

  if (url.pathname === "/api/config" && method === "GET") {
    json(res, app.loadConfig());
    return true;
  }

  if (url.pathname === "/api/config" && method === "PUT") {
    const config = await readJson<Config>(req);
    if (config.packScreenshotMatching !== undefined && config.packScreenshotMatching !== "html" && config.packScreenshotMatching !== "ocr") {
      json(res, { error: "Choose HTML parsing or OCR for pack screenshot matching" }, 400);
      return true;
    }
    config.packScreenshotMatching ??= "html";
    if (config.actressSort !== undefined && !["name", "favorites", "downloaded", "results"].includes(config.actressSort)) {
      json(res, { error: "Choose Name, Favourites first, Downloaded count, or Results count for actress sorting" }, 400);
      return true;
    }
    config.actressSort ??= app.loadConfig().actressSort ?? "name";
    if (config.downloadedDeletion !== undefined && config.downloadedDeletion !== "trash" && config.downloadedDeletion !== "permanent") {
      json(res, { error: "Choose Trash / Recycle Bin or permanent deletion" }, 400);
      return true;
    }
    config.downloadedDeletion ??= app.loadConfig().downloadedDeletion ?? "trash";
    // LAN sharing has its own validated lifecycle endpoint.
    config.lanSharing = app.loadConfig().lanSharing;
    try {
      config.torrentAction = normalizeTorrentAction(config.torrentAction);
      config.mcp = normalizeMcpSettings(config.mcp);
      await app.mcp.configure(config.mcp);
    } catch (error) {
      json(res, { error: error instanceof Error ? error.message : "Unable to configure MCP" }, 400);
      return true;
    }
    const previousMcp = app.loadConfig().mcp;
    try {
      app.saveConfig(config);
    } catch (error) {
      await app.mcp.configure(previousMcp);
      throw error;
    }
    json(res, { message: "Config saved" });
    return true;
  }

  if (url.pathname === "/api/usage" && method === "GET") {
    json(res, app.getUsageStore().getStats());
    return true;
  }

  if (url.pathname === "/api/config/turboimagehost/verification-data" && method === "DELETE") {
    await resolverRegistry.clearTurboImageHostVerificationData();
    json(res, {
      message: "TurboImageHost cookies and verification data cleared",
    });
    return true;
  }

  return false;
};
