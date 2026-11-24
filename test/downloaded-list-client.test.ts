import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function fixture(items: object[]) {
  const source = readFileSync("src/downloaded/client.js", "utf8");
  const context = vm.createContext({
    downloadedItems: items, btnPlayRandom: { disabled: true },
    downloadedCount: { textContent: "" }, downloadedContainer: { innerHTML: "" },
    downloadedFilterActress: { value: "" }, actressItems: [],
    downloadedTagFilter: { getActiveFilters: () => [] },
    matchesActressFilter: (item: { favorite?: boolean }) => !!item.favorite,
    matchesFavActress: () => false,
    encodeTagsDataAttr: () => "", renderTagChips: () => "",
    esc: (value: string) => value,
    t: (text: string, values: Record<string, number> = {}) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key])),
  });
  vm.runInContext(source.slice(source.indexOf("function formatDownloadedListSize("),
    source.indexOf("\n}", source.indexOf("function renderDownloadedItems(")) + 2), context);
  return { context, render() { vm.runInContext("renderDownloadedItems()", context); return context.downloadedCount.textContent; } };
}

test("Downloaded summary totals actual file bytes and follows the visible list", () => {
  const { context, render } = fixture([
    { fileName: "a.mp4", fileSizeBytes: 1024 ** 3, favorite: true, size: "99 GB" },
    { fileName: "b.mp4", fileSizeBytes: 512 * 1024 ** 2 },
  ]);
  assert.equal(render(), "2 file(s) — 1.50 GB");
  context.downloadedFilterActress.value = "fav";
  assert.equal(render(), "1 of 2 file(s) — 1.00 GB — ★ fav actresses");
  context.downloadedItems = [{ fileName: "search-match.mp4", fileSizeBytes: 1024 }];
  context.downloadedFilterActress.value = "";
  assert.equal(render(), "1 file(s) — 1.00 KB");
});

test("Downloaded menu places Delete DB record above Delete File", () => {
  const { context, render } = fixture([{ id: 1, fileName: "a.mp4" }]);
  render();
  assert.match(context.downloadedContainer.innerHTML,
    /data-action="delete-record">🗑 Delete DB record<\/button>\s*<button[^>]*data-action="delete">🗑 Delete File<\/button>/);
});

test("Downloaded summary stays visible for empty lists and filters with no matches", () => {
  const { context, render } = fixture([]);
  assert.equal(render(), "0 file(s) — 0 B");
  context.downloadedItems = [{ fileName: "a.mp4", fileSizeBytes: 1024 }];
  context.downloadedFilterActress.value = "fav";
  assert.equal(render(), "0 of 1 file(s) — 0 B");
});

test("Downloaded summary flags unavailable sizes instead of treating them as a complete total", () => {
  const { render } = fixture([
    { fileName: "a.mp4", fileSizeBytes: 512 },
    { fileName: "missing.mp4", fileSizeBytes: null },
    { fileName: "unknown.mp4" },
    { fileName: "empty.mp4", fileSizeBytes: 0 },
  ]);
  assert.equal(render(), "4 file(s) — 512 B (size unavailable for 2 file(s))");
});
