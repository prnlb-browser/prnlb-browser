import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { startServer } from "../src/core/server/index.js";
import { TorrentActions } from "../src/core/torrent-action.js";

test("Torrent routes start asynchronous tasks, stream updates and reject cross-origin mutation", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "prnlb-torrent-routes-"));
  const info = await startServer({ userDataDir: folder, port: 0 });
  const origin = `http://127.0.0.1:${info.port}`;
  const cfg = info.app.loadConfig();
  cfg.downloadedFolder = folder;
  cfg.torrentAction = { enabled: true, script: "not run by this test", refreshAfterSuccess: false };
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const manager = new TorrentActions(info.app, {
    download: async () => { await gate; return Buffer.from("torrent"); }, execute: async () => 0,
    refresh: async () => assert.fail("disabled refresh must not run"),
  });
  Object.defineProperty(info.app, "torrentActions", { value: manager });
  const controller = new AbortController();
  const post = (url: string, body: unknown, headers = {}) => fetch(origin + url, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
  });
  try {
    const input = { torrentUrl: "dl.php?t=123", topicUrl: "viewtopic.php?t=123", title: "Example" };
    const endpoint = "/api/config/torrent-tasks";
    assert.equal((await post(endpoint, input, { Origin: "https://example.org" })).status, 403);
    assert.equal((await post(endpoint, { ...input, torrentUrl: "https://example.org/file" })).status, 400);
    const started = await post(endpoint, input, { Origin: origin });
    assert.equal(started.status, 202);
    const task = await started.json() as { id: string; stage: string };
    assert.equal(task.stage, "downloading");
    // The server continues answering requests while the downloader is waiting.
    assert.equal((await fetch(origin + "/api/config")).status, 200);
    assert.equal((await post(endpoint, input)).status, 202);
    assert.equal(manager.list().length, 1);
    const response = await fetch(origin + endpoint + "/events", { signal: controller.signal });
    assert.match(response.headers.get("content-type")!, /event-stream/);
    const reader = response.body!.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value), /downloading/);
    release();
    const end = Date.now() + 3000;
    while (!manager.list()[0]!.finishedAt) { assert.ok(Date.now() < end); await delay(10); }
    let events = "";
    while (!events.includes('"completed"')) events += new TextDecoder().decode((await reader.read()).value);
    assert.match(events, /"completed"/);
    await reader.cancel();
    const dismissed = await fetch(origin + endpoint + "/" + task.id, { method: "DELETE" });
    assert.equal(dismissed.status, 200);
    assert.equal(manager.list().length, 0);
    const invalidConfig = await fetch(origin + "/api/config", { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...cfg, torrentAction: { enabled: true, script: "", refreshAfterSuccess: false } }) });
    assert.equal(invalidConfig.status, 400);
    assert.equal(info.app.loadConfig().torrentAction!.script, "not run by this test");
  } finally {
    release(); controller.abort(); await manager.close();
    await new Promise<void>((resolve) => info.server.close(() => resolve()));
    info.app.getUsageStore().close();
    await rm(folder, { recursive: true, force: true });
  }
});
