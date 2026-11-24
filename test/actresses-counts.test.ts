import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppContext } from "../src/core/server/context.js";
import { countActressEntries } from "../src/actresses/counts.js";
import { handleActressRoutes } from "../src/actresses/routes.js";

const topic = (topicUrl: string, starring: string | null, hidden = 0) => ({
  topicUrl, title: topicUrl, starring, hidden, postImage: null,
  productionDate: null, duration: null, size: null, torrentUrl: null, sourceForum: null,
});
const file = (filePath: string, starring: string | null) => ({
  filePath, fileName: filePath, starring, title: null, topicUrl: null, postImage: null,
  cachedImage: null, productionDate: null, duration: null, size: null,
});

test("counts match names/aliases case-insensitively once per entry, with zero for missing casts", async () => {
  const counts = await countActressEntries([
    { id: 1, name: "Alice", otherNames: ["Ally", "ALICE", ""] },
    { id: 2, name: "Bob", otherNames: [] },
    { id: 3, name: "Missing", otherNames: [] },
  ], [{ starring: "ALICE, Ally, Bob", count: 2 }, { starring: "Ally", count: 1 }],
  [{ starring: "Alice", count: 4 }, { starring: "Bobby", count: 1 }]);
  assert.deepEqual(counts, [
    { id: 1, downloaded: 3, results: 4 },
    { id: 2, downloaded: 2, results: 1 },
    { id: 3, downloaded: 0, results: 0 },
  ]);
});

test("store changes evict cached counts across routes, service calls, scans, and bulk deletion", async () => {
  const dir = mkdtempSync(join(tmpdir(), "prnlb-counts-"));
  const app = new AppContext("public", dir);
  const config = app.loadConfig();
  app.saveConfig({ ...config, dbPath: join(dir, "test.db") });
  const actresses = app.getActressStore();
  const topics = app.getTopicStore();
  const downloads = app.getDownloadedStore();
  const changes: string[] = [];
  app.dataEvents.subscribe((event) => changes.push(event.feature));
  try {
    const actress = actresses.insert({ name: "Alice", otherNames: ["Ally"] });
    topics.insertMany([topic("one", "Alice"), topic("two", "Ally", 1)]);
    downloads.insert(file("movie", "Ally, Alice"));
    downloads.insert({ ...file("pack", "Alice"), kind: "pack" });
    const initial = await app.actressCounts.get();
    assert.deepEqual(initial, [{ id: actress.id, downloaded: 2, results: 1 }]);
    assert.equal(await app.actressCounts.get(), initial, "cached array reused");
    assert.equal(topics.insert(topic("one", "Alice")), false);
    assert.equal(await app.actressCounts.get(), initial, "ignored insert keeps cache");
    actresses.toggleFavorite(actress.id);
    actresses.updateItem(actress.id, { cachedImage: "photo.jpg" });
    assert.equal(await app.actressCounts.get(), initial, "presentation edits keep cache");
    topics.setHidden("two", false);
    assert.equal((await app.actressCounts.get())[0]!.results, 2, "unhide evicts cached counts");
    topics.setHidden("two", true);
    assert.equal((await app.actressCounts.get())[0]!.results, 1, "hide evicts cached counts");
    assert.equal(topics.toggleHidden("one"), 1);
    assert.equal((await app.actressCounts.get())[0]!.results, 0);
    assert.equal(topics.toggleHidden("one"), 0);
    assert.equal((await app.actressCounts.get())[0]!.results, 1);
    topics.updateItem("one", { starring: "Bob" });
    assert.equal((await app.actressCounts.get())[0]!.results, 0);
    topics.updateDetails("one", { starring: "Alice", postImage: null, productionDate: null, duration: null });
    assert.equal((await app.actressCounts.get())[0]!.results, 1);
    actresses.updateItem(actress.id, { otherNames: [] });
    assert.equal((await app.actressCounts.get())[0]!.results, 1);
    topics.updateItem("one", { starring: null, title: "Alice title-only match" });
    assert.equal((await app.actressCounts.get())[0]!.results, 1, "title-only matches are included");
    topics.updateItem("one", { title: "Unrelated" });
    assert.equal((await app.actressCounts.get())[0]!.results, 0, "title edits invalidate matching counts");
    topics.updateItem("one", { starring: "Alice" });
    downloads.clearStandaloneItems();
    assert.equal((await app.actressCounts.get())[0]!.downloaded, 1);
    const pack = downloads.getAll()[0]!;
    downloads.updateTopicInfo(pack.id, null, null, null, null, "Bob", null, null, null);
    assert.equal((await app.actressCounts.get())[0]!.downloaded, 0);
    downloads.updateItem(pack.id, { starring: "Alice" });
    assert.equal((await app.actressCounts.get())[0]!.downloaded, 1);
    downloads.deleteById(pack.id);
    topics.clearHidden();
    topics.deleteByUrl("one");
    assert.deepEqual(await app.actressCounts.get(), [{ id: actress.id, downloaded: 0, results: 0 }]);

    let body = "";
    let status = 0;
    await handleActressRoutes({ app, method: "GET", url: new URL("http://localhost/api/actresses/counts"),
      res: { writeHead(code: number) { status = code; }, end(value: string) { body = value; } },
    } as never);
    assert.equal(status, 200);
    assert.deepEqual(JSON.parse(body), [{ id: actress.id, downloaded: 0, results: 0 }]);
    actresses.deleteById(actress.id);
    assert.deepEqual(await app.actressCounts.get(), []);
    assert.ok(changes.includes("results") && changes.includes("downloaded") && changes.includes("actresses"));
  } finally {
    actresses.close(); topics.close(); downloads.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("counts use title matches and normalized Cast text exactly once per entry", async () => {
  const counts = await countActressEntries([{ id: 1, name: "Alice", otherNames: ["Ally"] }], [
    { title: "ALICE title only", starring: null, count: 1 },
    { title: "No match", starring: "Someone (Ally)", count: 1 },
    { title: "Ally", starring: "Alice, Ally", count: 2 },
    { title: null, starring: "Alice", count: 1 },
  ], [
    { title: "Ally title only", starring: null, count: 1 },
    { title: "No match", starring: "Someone (Alice)", count: 2 },
    { title: "Alice and Ally", starring: "ALICE, Ally", count: 1 },
  ]);
  assert.deepEqual(counts, [{ id: 1, downloaded: 4, results: 2 }]);
});
