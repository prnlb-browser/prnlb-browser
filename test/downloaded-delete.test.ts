import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { startServer } from "../src/core/server/index.js";
import { findVideoFiles } from "../src/downloaded/scanner.js";

test("Downloaded deletion distinguishes DB records from files", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prnlb-delete-"));
  const folder = path.join(root, "videos");
  const images = path.join(folder, ".images");
  fs.mkdirSync(images, { recursive: true });
  const filePath = path.join(folder, "sample.mp4");
  const imagePath = path.join(images, "sample.jpg");
  fs.writeFileSync(filePath, "video fixture");
  fs.writeFileSync(imagePath, "image fixture");
  const info = await startServer({ userDataDir: root, port: 0 });
  const store = info.app.getDownloadedStore();
  const origin = `http://127.0.0.1:${info.port}`;
  const insert = () => store.insert({
    fileName: "sample.mp4", filePath, title: null, topicUrl: null,
    postImage: null, cachedImage: "sample.jpg", starring: null,
    productionDate: null, duration: null, size: null,
  });
  try {
    insert();
    const id = store.getAll()[0]!.id;
    const response = await fetch(`${origin}/api/downloaded/record?id=${id}`, { method: "DELETE" });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { deleted: true, id });
    assert.equal(store.getById(id), undefined);
    assert.equal(fs.readFileSync(filePath, "utf8"), "video fixture");
    assert.equal(fs.readFileSync(imagePath, "utf8"), "image fixture");
    // Incremental refresh selects files using this same discovery/existence check.
    assert.deepEqual(findVideoFiles(folder).filter((file) => !store.exists(file)), [filePath]);

    assert.equal((await fetch(`${origin}/api/downloaded/record?id=${id}`, { method: "DELETE" })).status, 404);
    assert.equal((await fetch(`${origin}/api/downloaded/record`, { method: "DELETE" })).status, 400);

    insert();
    const nextId = store.getAll()[0]!.id;
    const deletedFile = await fetch(`${origin}/api/downloaded/item?id=${nextId}`, { method: "DELETE" });
    assert.equal(deletedFile.status, 200);
    assert.deepEqual(await deletedFile.json(), { deleted: true, id: nextId });
    assert.equal(store.getAll().length, 0);
    assert.equal(fs.existsSync(filePath), false);
    assert.equal(fs.existsSync(imagePath), false);
  } finally {
    await info.app.mcp.close();
    info.server.closeAllConnections();
    await new Promise<void>((resolve) => info.server.close(() => resolve()));
    info.app.getUsageStore().close();
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
