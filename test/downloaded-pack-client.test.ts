import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function filter(options: object) {
  const source = readFileSync("src/downloaded/pack-client.js", "utf8");
  const files = [
    { id: 1, name: "clip10.mp4", tags: [{ name: "Favorite" }], hidden: 0, sizeBytes: 10 * 1024 ** 2, durationSeconds: 180, width: 1920, height: 1080, mtimeMs: 20 },
    { id: 2, name: "clip2.mp4", tags: [], hidden: 1, sizeBytes: 20 * 1024 ** 2, durationSeconds: 60, width: 1280, height: 720, mtimeMs: 10 },
    { id: 3, name: "unknown.mp4", tags: [], hidden: 0, sizeBytes: 5, durationSeconds: null, width: null, height: null, mtimeMs: 30 },
  ];
  const context = vm.createContext({ files, options });
  vm.runInContext(source.slice(source.indexOf("function filterPackFiles("), source.indexOf("function packScreenshotSource(")), context);
  return Array.from(vm.runInContext("filterPackFiles(files, options)", context) as { id: number }[], (file) => file.id);
}

test("pack filters combine visibility, tags and search", () => {
  assert.deepEqual(filter({ visibility: "exclude" }), [1, 3]);
  assert.deepEqual(filter({ visibility: "only" }), [2]);
  assert.deepEqual(filter({ query: "favorite", tags: ["FAVORITE"] }), [1]);
  assert.deepEqual(filter({ query: "missing" }), []);
});

test("pack sorts use numeric values and keep missing characteristics last", () => {
  assert.deepEqual(filter({ sort: "name" }), [2, 1, 3]);
  assert.deepEqual(filter({ sort: "durationSeconds", direction: "desc" }), [1, 2, 3]);
  assert.deepEqual(filter({ sort: "resolution", direction: "desc" }), [1, 2, 3]);
  assert.deepEqual(filter({ sort: "sizeBytes", direction: "desc" }), [2, 1, 3]);
  assert.deepEqual(filter({ sort: "mtimeMs", direction: "desc" }), [3, 1, 2]);
});
