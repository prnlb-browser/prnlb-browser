import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createServer } from "node:http";
import { startServer } from "../src/core/server/index.js";

for (const matching of ["html", "ocr"] as const) {
  test(`Add pack saves ${matching} screenshot matches before reporting completion`, { timeout: 60_000 }, async (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "prnlb-pack-add-previews-"));
    const packPath = path.join(root, "Pack"); fs.mkdirSync(packPath);
    const fixtureDir = path.join(__dirname, "fixtures", "pack-screens");
    const fixtureNames = fs.readdirSync(fixtureDir).filter((name) => /\.jpg$/i.test(name)).sort();
    assert.equal(fixtureNames.length, 2, "the swapped-label fixture needs two screenshots");
    const names = fixtureNames.map((name) => name.replace(/\.jpg$/i, ""));
    for (const name of names) fs.writeFileSync(path.join(packPath, name), "invalid video: screenshots must come from the topic");
    const imageUrls: string[] = [];
    let topicRequests = 0;
    const topicServer = createServer((req, res) => {
      const index = ["/image-0.jpg", "/image-1.jpg"].indexOf(req.url || "");
      if (index !== -1) {
        res.writeHead(200, { "Content-Type": "image/jpeg" });
        res.end(fs.readFileSync(path.join(fixtureDir, fixtureNames[index]!))); return;
      }
      topicRequests++;
      res.writeHead(200, { "Content-Type": "text/html" });
      // Swapped labels distinguish HTML selection from OCR in the add path.
      res.end(`<div class="post-user-message"><div class="sp-wrap"><div class="sp-head">Screenshots</div><div class="sp-body">${names.map((name, index) =>
        `<div class="sp-wrap"><div class="sp-head">${name}</div><div class="sp-body"><var class="postImg" title="${imageUrls[1 - index]}"></var></div></div>`).join("")}</div></div></div>`);
    });
    await new Promise<void>((resolve) => topicServer.listen(0, "127.0.0.1", resolve));
    const address = topicServer.address(); assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}`;
    imageUrls.push(`${base}/image-0.jpg`, `${base}/image-1.jpg`);
    const info = await startServer({ userDataDir: root, port: 0 });
    const store = info.app.getDownloadedStore();
    info.app.saveConfig({ ...info.app.loadConfig(), downloadedFolder: root, packScreenshotMatching: matching });
    // Supply the discovered topic at the persistence boundary so the test stays
    // local and exercises add-time preparation without a tracker login/search.
    const insert = store.insert.bind(store);
    t.mock.method(store, "insert", (item: Parameters<typeof store.insert>[0]) => insert({ ...item, topicUrl: `${base}/topic` }));
    try {
      const response = await fetch(`http://127.0.0.1:${info.port}/api/downloaded/add-pack`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderPath: packPath, searchTopic: false }),
      });
      assert.equal(response.status, 200);
      const events = (await response.text()).split("\n").filter((line) => line.startsWith("data: "))
        .map((line) => JSON.parse(line.slice(6)) as { phase: string; message?: string });
      assert.equal(events.at(-1)?.message, "Pack added");
      const [pack] = store.getAll(); assert.ok(pack);
      const files = store.getPackFiles(pack.id);
      assert.equal(files.length, names.length);
      for (const [index, name] of names.entries()) {
        const file = files.find((entry) => entry.name === name); assert.ok(file);
        const expectedImage = imageUrls[matching === "ocr" ? index : 1 - index];
        assert.equal(file.screenshotUrl, expectedImage, `${name}: the saved method must run during add`);
        assert.ok(file.preparedKey);
        assert.ok(file.cachedImage);
        assert.ok(fs.existsSync(path.join(root, ".images", file.cachedImage)));
        const preparedIndex = events.findIndex((event) => event.message === `Prepared: ${name}`);
        assert.ok(preparedIndex >= 0 && preparedIndex < events.length - 1);
      }
      // Opening a playlist remains read-only, even after a method change,
      // stale metadata and a missing cached image.
      const nextMethod = matching === "html" ? "ocr" : "html";
      info.app.saveConfig({ ...info.app.loadConfig(), packScreenshotMatching: nextMethod });
      const first = files[0]!;
      fs.unlinkSync(path.join(root, ".images", first.cachedImage!));
      store.updatePackFile(first.id, { preparedKey: "stale" });
      const saved = store.getPackFiles(pack.id);
      const requestsAfterAdd = topicRequests;
      const endpoint = `http://127.0.0.1:${info.port}/api/downloaded/pack-files?id=${pack.id}`;
      const read = await fetch(endpoint);
      assert.deepEqual((await read.json() as { files: unknown }).files, saved);
      const streamed = await (await fetch(`${endpoint}&stream=1`)).text();
      const streamedFiles = streamed.split("\n").filter((line) => line.startsWith("data: "))
        .map((line) => JSON.parse(line.slice(6)) as { phase: string; file?: unknown })
        .filter((event) => event.phase === "file").map((event) => event.file);
      assert.deepEqual(streamedFiles, saved);
      assert.deepEqual(store.getPackFiles(pack.id), saved);
      assert.equal(topicRequests, requestsAfterAdd, "opening must not scrape or OCR the topic");
      assert.equal(fs.existsSync(path.join(root, ".images", first.cachedImage!)), false);

      // The playlist Refresh button explicitly opts into matching with the new method.
      await (await fetch(`${endpoint}&stream=1&refresh=1`)).text();
      assert.ok(topicRequests > requestsAfterAdd);
      for (const [index, name] of names.entries()) {
        const file = store.getPackFiles(pack.id).find((entry) => entry.name === name)!;
        assert.equal(file.screenshotUrl, imageUrls[nextMethod === "ocr" ? index : 1 - index]);
        assert.ok(file.cachedImage && fs.existsSync(path.join(root, ".images", file.cachedImage)));
      }
      // Refresh again without changing settings to prove it bypasses prepared mapping caches.
      const refreshedFiles = store.getPackFiles(pack.id);
      const fallback = `${refreshedFiles[0]!.preparedKey}.jpg`;
      fs.copyFileSync(path.join(root, ".images", refreshedFiles[0]!.cachedImage!), path.join(root, ".images", fallback));
      const manual = store.updatePackFile(refreshedFiles[1]!.id, { imageOverride: 1, screenshotUrl: null })!;
      const requestsAfterRefresh = topicRequests;
      const repeated = await fetch(`${endpoint}&refresh=1`);
      assert.equal(repeated.status, 200); await repeated.json();
      assert.ok(topicRequests > requestsAfterRefresh);
      assert.notEqual(store.getPackFile(refreshedFiles[0]!.id)?.cachedImage, fallback, "a matched screenshot replaces a local fallback on refresh");
      assert.deepEqual(store.getPackFile(manual.id), manual, "explicit refresh preserves manually selected images");
    } finally {
      t.mock.restoreAll();
      await info.app.mcp.close(); info.server.closeAllConnections();
      await new Promise<void>((resolve) => info.server.close(() => resolve()));
      info.app.getUsageStore().close(); store.close();
      topicServer.closeAllConnections(); await new Promise<void>((resolve) => topicServer.close(() => resolve()));
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}
