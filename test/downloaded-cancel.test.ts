import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { startServer } from "../src/core/server/index.js";
import { scanDownloadedFolder } from "../src/downloaded/service.js";

test("Cancel stops queued scans, refreshes and file imports without changing the library", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prnlb-cancel-"));
  const filePath = path.join(root, "movie.mp4");
  fs.writeFileSync(filePath, "video");
  const info = await startServer({ userDataDir: root, port: 0 });
  const store = info.app.getDownloadedStore();
  info.app.saveConfig({ ...info.app.loadConfig(), downloadedFolder: root });
  store.insert({ fileName: "movie.mp4", filePath, title: "Keep metadata", topicUrl: null, postImage: null,
    cachedImage: null, starring: null, productionDate: null, duration: null, size: "5 B" });
  const post = (route: string, body = {}) => fetch(`http://127.0.0.1:${info.port}/api/downloaded/${route}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  let release = () => {};
  try {
    for (const mode of ["scan-folder", "scan-incremental", "add-file"]) {
      info.app.downloadedScanQueue = new Promise<void>((resolve) => { release = resolve; });
      const response = await post(mode, mode === "add-file" ? { filePath } : { folderPath: root });
      assert.equal(info.app.downloadedScanControllers.size, 1);
      assert.equal((await post("cancel-scan")).status, 200);
      assert.match(await response.text(), /"phase":"cancelled"/);
      release();
      await info.app.downloadedScanQueue;
      assert.equal(info.app.downloadedScanControllers.size, 0);
      assert.equal(store.getAll().length, 1);
      assert.equal(store.getAll()[0]!.title, "Keep metadata");
    }
    const response = await post("scan-incremental", { folderPath: root });
    assert.match(await response.text(), /No new files found/);
  } finally {
    release();
    await info.app.downloadedScanQueue;
    await info.app.mcp.close();
    info.server.closeAllConnections();
    await new Promise<void>((resolve) => info.server.close(() => resolve()));
    info.app.getUsageStore().close(); store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("cancelling an active lookup saves no fallback item and skips remaining files", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prnlb-cancel-active-"));
  fs.writeFileSync(path.join(root, "first.mp4"), "video");
  fs.writeFileSync(path.join(root, "second.mp4"), "video");
  const info = await startServer({ userDataDir: root, port: 0 });
  const store = info.app.getDownloadedStore();
  const config = info.app.loadConfig();
  const events: unknown[] = [];
  let lookups = 0;
  t.mock.method(info.app, "loadConfig", () => {
    lookups++;
    for (const controller of info.app.downloadedScanControllers) controller.abort();
    return config;
  });
  try {
    await assert.rejects(scanDownloadedFolder(info.app, root, false, (event) => { events.push(event); }), { name: "AbortError" });
    await info.app.downloadedScanQueue;
    assert.equal(lookups, 1);
    assert.equal(store.getAll().length, 0);
    assert.doesNotMatch(JSON.stringify(events), /itemDone|"phase":"done"/);
    assert.equal(info.app.downloadedScanControllers.size, 0);
  } finally {
    t.mock.restoreAll();
    await info.app.mcp.close();
    info.server.closeAllConnections();
    await new Promise<void>((resolve) => info.server.close(() => resolve()));
    info.app.getUsageStore().close(); store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
