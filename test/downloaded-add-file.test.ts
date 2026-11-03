import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { addDownloadedFile } from "../src/downloaded/service.js";
import { startServer } from "../src/core/server/index.js";

test("Add File validates paths, imports only the selected file and preserves the library on lookup failure", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prnlb-add-file-"));
  const selected = path.join(root, "selected.MP4");
  const other = path.join(root, "other.mp4");
  fs.writeFileSync(selected, "video");
  fs.writeFileSync(other, "other video");
  const info = await startServer({ userDataDir: root, port: 0 });
  const store = info.app.getDownloadedStore();
  const originalConfig = info.app.loadConfig();
  store.insert({ fileName: "keep.mp4", filePath: path.join(root, "keep.mp4"), title: "Keep metadata",
    topicUrl: null, postImage: null, cachedImage: null, starring: null,
    productionDate: null, duration: null, size: null });
  let attempts = 0;
  const add = (filePath: unknown) => fetch(`http://127.0.0.1:${info.port}/api/downloaded/add-file`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filePath }),
  });
  try {
    for (const invalid of [undefined, 42, "relative.mp4", root, path.join(root, "missing.mp4"), path.join(root, "config.json")]) {
      assert.equal((await add(invalid)).status, 400);
    }
    assert.equal((await add(selected)).status, 400, "a folder must be selected first");
    originalConfig.downloadedFolder = root;
    info.app.saveConfig(originalConfig);
    const outside = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "prnlb-outside-")), "outside.mp4");
    fs.writeFileSync(outside, "outside");
    try {
      assert.equal((await add(outside)).status, 400);
      fs.symlinkSync(outside, path.join(root, "linked.mp4"));
      assert.equal((await add(path.join(root, "linked.mp4"))).status, 400);
    } finally { fs.rmSync(path.dirname(outside), { recursive: true, force: true }); }
    assert.equal(attempts, 0);
    // Fail at lookup configuration to exercise the same offline fallback as Refresh.
    t.mock.method(info.app, "loadConfig", () => {
      if (attempts++ === 0) return originalConfig; // Validate against the selected folder.
      throw new Error("Offline lookup fixture");
    });
    const events: unknown[] = [];
    await addDownloadedFile(info.app, selected, (event) => { events.push(event); });
    t.mock.restoreAll();
    const progress = JSON.stringify(events);
    assert.match(progress, /Searching for/);
    assert.match(progress, /No match found/);
    assert.match(progress, /File added/);
    assert.equal(attempts, 2);
    const items = store.getAll();
    assert.equal(items.length, 2);
    assert.equal(items.find((item) => item.filePath === selected)!.size, "5 B");
    assert.equal(items.some((item) => item.filePath === other), false);
    assert.equal(items.find((item) => item.fileName === "keep.mp4")!.title, "Keep metadata");
    const duplicates = await Promise.all([add(selected), add(selected)]);
    for (const duplicate of duplicates) assert.match(await duplicate.text(), /already in the library/);
    assert.equal(attempts, 2);
    assert.equal(store.getAll().length, 2);
    assert.equal(originalConfig.downloadedFolder, root);
  } finally {
    t.mock.restoreAll();
    await info.app.mcp.close();
    info.server.closeAllConnections();
    await new Promise<void>((resolve) => info.server.close(() => resolve()));
    info.app.getUsageStore().close();
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
