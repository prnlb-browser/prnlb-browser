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
  info.app.saveConfig({ ...info.app.loadConfig(), downloadedDeletion: "permanent" });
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

for (const target of ["file", "pack", "member"] as const) {
  for (const outcome of ["success", "failure", "unavailable", "permanent"] as const) {
    test(`${target} deletion respects ${outcome} without falling back from Trash`, async () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "prnlb-trash-"));
      const folder = path.join(root, "pack");
      fs.mkdirSync(folder);
      const video = path.join(folder, "sample.mp4");
      fs.writeFileSync(video, "video fixture");
      const trashed = path.join(root, "trashed");
      const calls: string[] = [];
      const info = await startServer({ userDataDir: root, port: 0,
        trashItem: outcome === "unavailable" ? undefined : async (filePath) => {
          calls.push(filePath);
          if (outcome === "failure") throw new Error("Trash unavailable on this volume");
          fs.renameSync(filePath, trashed);
        },
      });
      const store = info.app.getDownloadedStore();
      try {
        if (outcome === "permanent") info.app.saveConfig({ ...info.app.loadConfig(), downloadedDeletion: "permanent" });
        const filePath = target === "file" ? video : folder;
        store.insert({ kind: target === "file" ? "file" : "pack", filePath,
          fileName: path.basename(filePath), title: null, topicUrl: null, postImage: null,
          cachedImage: null, starring: null, productionDate: null, duration: null, size: null });
        const item = store.getAll()[0]!;
        const member = target === "member" ? store.upsertPackFile(item.id, {
          name: "sample.mp4", filePath: video, size: "13 B", sizeBytes: 13, mtimeMs: fs.statSync(video).mtimeMs,
        }) : null;
        const origin = `http://127.0.0.1:${info.port}`;
        // Validation rejects invalid settings before any lifecycle changes.
        const invalid = await fetch(`${origin}/api/config`, { method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...info.app.loadConfig(), downloadedDeletion: "invalid" }) });
        assert.equal(invalid.status, 400);
        const response = await fetch(member ? `${origin}/api/downloaded/pack-file` : `${origin}/api/downloaded/item?id=${item.id}`, {
          method: "DELETE", ...(member ? { headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ packId: item.id, fileId: member.id }) } : {}),
        });
        const failed = outcome === "failure" || outcome === "unavailable";
        assert.equal(response.status, failed ? 400 : 200);
        if (failed) assert.match((await response.json()).error, /Trash/);
        assert.equal(fs.existsSync(video), failed);
        assert.equal(Boolean(member ? store.getPackFile(member.id) : store.getById(item.id)), failed);
        if (member) assert.ok(store.getById(item.id), "member deletion preserves the pack");
        assert.deepEqual(calls, outcome === "unavailable" || outcome === "permanent" ? [] : [target === "pack" ? folder : video]);
        assert.equal(fs.existsSync(trashed), outcome === "success");
        if (outcome === "success") {
          assert.equal(fs.readFileSync(target === "pack" ? path.join(trashed, "sample.mp4") : trashed, "utf8"), "video fixture");
        }
      } finally {
        await info.app.mcp.close(); info.server.closeAllConnections();
        await new Promise<void>((resolve) => info.server.close(() => resolve()));
        info.app.getUsageStore().close(); store.close();
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  }
}
