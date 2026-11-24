import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";

function setup(imageUrl: string | null) {
  const downloads: string[] = [];
  let previews = 0;
  const context = vm.createContext({
    actressNameInput: { value: "Original Name" }, actressModalOtherNames: [],
    actressImageUrlInput: { value: "" }, actressImageStatus: {}, actressModalStatus: {},
    actressLookupButtons: [], actressModalPendingImageUrl: null,
    renderActressOtherNames: () => {}, updateActressImagePreview: () => { previews++; },
    applyActressImageUrl: async (url: string) => { downloads.push(url); },
    t: (text: string) => text, esc: (text: string) => text,
    fetch: async (url: string) => ({ ok: true, json: async () => url.includes("/search?")
      ? { matches: [{ title: "Resolved Name" }] }
      : { name: "Resolved Name", otherNames: ["Alias"], imageUrl } }),
  });
  const source = readFileSync("src/actresses/client.js", "utf8");
  vm.runInContext(source.slice(source.indexOf("async function applyActressLookupDetails("),
    source.indexOf("actressLookupButtons.forEach(({ el, provider, label })")), context);
  return { downloads, context, previews: () => previews,
    lookup: (provider: string) => vm.runInContext(`runActressLookup(${JSON.stringify(provider)}, "Provider")`, context) };
}

test("IAFD lookup resolves its picture automatically without a second button click", async () => {
  const url = "https://www.iafd.com/graphics/headshots/example.jpg";
  const state = setup(url);
  await state.lookup("iafd");
  assert.deepEqual(state.downloads, [url]);
  assert.equal(state.context.actressImageUrlInput.value, url);
  assert.equal(state.context.actressNameInput.value, "Resolved Name");
  assert.deepEqual(Array.from(state.context.actressModalOtherNames), ["Alias", "Original Name"]);
  assert.equal(state.previews(), 0);
});

test("other providers keep their direct draft preview", async () => {
  const state = setup("https://example.com/photo.jpg");
  await state.lookup("boobpedia");
  assert.deepEqual(state.downloads, []);
  assert.equal(state.previews(), 1);
  assert.equal(state.context.actressModalPendingImageUrl, "https://example.com/photo.jpg");
});

test("IAFD lookup without a photo still applies names without downloading", async () => {
  const state = setup(null);
  await state.lookup("iafd");
  assert.deepEqual(state.downloads, []);
  assert.equal(state.context.actressNameInput.value, "Resolved Name");
});

test("loading actresses restores Grouped from config, defaulting older configs to false", async () => {
  const source = readFileSync("src/actresses/client.js", "utf8");
  for (const saved of [{ actressGrouped: true }, { actressGrouped: false }, {}]) {
    const context = vm.createContext({
      actressItems: [], actressGroups: [], actressGroupedView: true, actressSortSelect: {},
      actressGroupedToggle: { checked: true },
      renderActressTiles: () => {}, populateActressFilterOptions: () => {}, refreshActressCounts: async () => {},
      fetch: async (url: string) => ({ ok: true, json: async () => url === "/api/config" ? saved : [] }),
      console,
    });
    vm.runInContext(source.slice(source.indexOf("async function loadActresses()"),
      source.indexOf("function actressMatchesSearch(")), context);
    await vm.runInContext("loadActresses()", context);
    assert.equal(context.actressGroupedView, saved.actressGrouped ?? false);
    assert.equal(context.actressGroupedToggle.checked, saved.actressGrouped ?? false);
  }
});

function setupGroupMove(ok: boolean) {
  const actress = { id: 7, groupId: 1 };
  const requests: unknown[] = [];
  const errors: string[] = [];
  let renders = 0;
  const context = vm.createContext({ actressItems: [actress],
    fetch: async (_url: string, options: { body: string }) => { requests.push(JSON.parse(options.body)); return { ok }; },
    populateActressFilterOptions: () => {}, renderActressTiles: () => { renders++; }, t: (value: string) => value,
    alert: (message: string) => errors.push(message), console: { error() {} },
  });
  const source = readFileSync("src/actresses/client.js", "utf8");
  vm.runInContext(source.slice(source.indexOf("async function moveActressToGroup("),
    source.indexOf("// Keep the menu outside")), context);
  return { actress, requests, errors, renders: () => renders,
    move: (group: number) => vm.runInContext(`moveActressToGroup(7, ${group})`, context) };
}

test("moving an actress persists the group and skips the current group", async () => {
  const state = setupGroupMove(true);
  await state.move(1);
  assert.equal(state.requests.length, 0);
  await state.move(2);
  assert.deepEqual(state.requests, [{ id: 7, groupId: 2 }]);
  assert.equal(state.actress.groupId, 2);
  assert.equal(state.renders(), 1);
});

test("a failed group move keeps the saved group and shows the failure", async () => {
  const state = setupGroupMove(false);
  await state.move(2);
  assert.equal(state.actress.groupId, 1);
  assert.equal(state.renders(), 0);
  assert.deepEqual(state.errors, ["Failed to move actress"]);
});

test("dragging scrolls the tab at either edge and stops after drop", () => {
  const handlers = new Map<string, (event: unknown) => void>();
  const frames = new Map<number, (time: number) => void>();
  const pane = { scrollTop: 200, getBoundingClientRect: () => ({ left: 20, right: 800, top: 180, bottom: 700, height: 520 }) };
  let nextFrame = 0;
  const context = vm.createContext({
    document: { getElementById: () => pane, addEventListener: (name: string, callback: (event: unknown) => void) => handlers.set(name, callback) },
    actressContainer: { querySelectorAll: () => [] }, draggedActressId: 7, suppressNextActressClick: true,
    requestAnimationFrame: (callback: (time: number) => void) => { frames.set(++nextFrame, callback); return nextFrame; },
    cancelAnimationFrame: (id: number) => frames.delete(id), setTimeout: (callback: () => void) => callback(),
  });
  const source = readFileSync("src/actresses/client.js", "utf8");
  vm.runInContext(source.slice(source.indexOf("const actressScrollPane ="), source.indexOf('btnNewActressGroup.addEventListener("click"')), context);
  function frame(time: number) {
    const [id, callback] = frames.entries().next().value!;
    frames.delete(id); callback(time);
  }
  handlers.get("dragover")!({ clientX: 400, clientY: 699 }); frame(16);
  assert.ok(pane.scrollTop > 200);
  const beforeUp = pane.scrollTop;
  handlers.get("dragover")!({ clientX: 400, clientY: 181 }); frame(32);
  assert.ok(pane.scrollTop < beforeUp);
  const beforeMiddle = pane.scrollTop;
  handlers.get("dragover")!({ clientX: 400, clientY: 400 }); frame(48);
  assert.equal(pane.scrollTop, beforeMiddle);
  handlers.get("drop")!({});
  assert.equal(frames.size, 0);
  assert.equal(context.draggedActressId, null);
  assert.equal(context.suppressNextActressClick, false);
});

test("the shared picture reader returns a data URL and rejects oversized files before reading", async () => {
  let reads = 0;
  class Reader {
    result = "data:image/png;base64,cGljdHVyZQ==";
    onload = () => {};
    readAsDataURL() { reads++; this.onload(); }
  }
  const context = vm.createContext({ FileReader: Reader });
  const source = readFileSync("src/core/ui/helpers.js", "utf8");
  vm.runInContext(source.slice(source.indexOf("async function readImageFile(")), context);
  assert.equal(await vm.runInContext("readImageFile({size: 100})", context), "data:image/png;base64,cGljdHVyZQ==");
  await assert.rejects(vm.runInContext("readImageFile({size: 16 * 1024 * 1024})", context), /15 MB/);
  assert.equal(reads, 1);
});

test("Cancel restores an uploaded picture after Remove image cleared it", async () => {
  const patches: unknown[] = [];
  let closed = false;
  const context = vm.createContext({
    actressModalWasNewRecord: false, actressModalId: 7, actressModalPostImage: null,
    actressModalOriginalPostImage: null, actressModalCachedImage: null,
    actressModalOriginalCachedImage: "original.png", actressImageCacheBust: new Map(),
    buildActressImageSrc: (name: string) => `/api/actresses/images/${name}`,
    fetch: async (_url: string, options?: { body: string }) => {
      if (options) patches.push(JSON.parse(options.body));
      return { ok: true, blob: async () => ({}) };
    },
    readImageFile: async () => "data:image/png;base64,b3JpZ2luYWw=",
    loadActresses: async () => {}, closeActressModal: () => { closed = true; },
  });
  const source = readFileSync("src/actresses/client.js", "utf8");
  vm.runInContext(source.slice(source.indexOf("async function discardActressModalChanges()"),
    source.indexOf('actressCloseBtn.addEventListener("click"')), context);
  await vm.runInContext("discardActressModalChanges()", context);
  assert.deepEqual(patches, [{ id: 7, imageData: "data:image/png;base64,b3JpZ2luYWw=" }]);
  assert.equal(closed, true);
});

function setupEntryCounts() {
  const source = readFileSync("src/actresses/client.js", "utf8");
  const labels = ["downloaded", "results"].map((kind) => ({ dataset: { id: "7", actressCount: kind }, textContent: "…" }));
  const requests: { resolve: (value: unknown) => void }[] = [];
  let listener!: () => void;
  let scheduled!: () => Promise<void>;
  const context = vm.createContext({
    actressContainer: { querySelectorAll: () => labels },
    reorderActressTiles() {},
    appDataEvents: { addEventListener: (_: string, callback: () => void) => { listener = callback; } },
    document: { getElementById: () => ({ classList: { contains: () => true } }) },
    setTimeout: (callback: () => Promise<void>) => { scheduled = callback; }, clearTimeout() {},
    fetch: () => new Promise((resolve) => { requests.push({ resolve }); }),
    console: { error() {} },
  });
  vm.runInContext(source.slice(source.indexOf("// The server owns the reusable count cache"),
    source.indexOf("async function loadActresses()")), context);
  return { labels, requests, change: () => listener(), scheduled: () => scheduled(),
    refresh: () => vm.runInContext("refreshActressCounts()", context) as Promise<void> };
}

test("count labels update without rendering cards, and late responses cannot overwrite newer data", async () => {
  const state = setupEntryCounts();
  const first = state.refresh();
  state.change();
  const latest = state.scheduled();
  state.requests[1]!.resolve({ ok: true, json: async () => [{ id: 7, downloaded: 0, results: 123 }] });
  await latest;
  state.requests[0]!.resolve({ ok: true, json: async () => [{ id: 7, downloaded: 99, results: 999 }] });
  await first;
  assert.deepEqual(state.labels.map((label) => label.textContent), ["0", "123"]);
  state.change();
  assert.deepEqual(state.labels.map((label) => label.textContent), ["…", "…"]);
});

test("count failures show unavailable rather than a misleading zero and allow retry", async () => {
  const state = setupEntryCounts();
  const failed = state.refresh();
  state.requests[0]!.resolve({ ok: false });
  await failed;
  assert.deepEqual(state.labels.map((label) => label.textContent), ["—", "—"]);
  const retried = state.refresh();
  state.requests[1]!.resolve({ ok: true, json: async () => [{ id: 7, downloaded: 1, results: 2 }] });
  await retried;
  assert.deepEqual(state.labels.map((label) => label.textContent), ["1", "2"]);
});

test("actress card loading completes while the independent count request is pending", async () => {
  const source = readFileSync("src/actresses/client.js", "utf8");
  let renders = 0;
  let countRequests = 0;
  const context = vm.createContext({
    actressItems: [], actressGroups: [], actressGroupedToggle: {}, actressSortSelect: {},
    renderActressTiles: () => { renders++; }, populateActressFilterOptions() {},
    refreshActressCounts: () => { countRequests++; return new Promise(() => {}); },
    fetch: async (url: string) => ({ ok: true, json: async () => url === "/api/config" ? {} : [] }),
    console,
  });
  vm.runInContext(source.slice(source.indexOf("async function loadActresses()"),
    source.indexOf("function actressMatchesSearch(")), context);
  await vm.runInContext("loadActresses()", context);
  assert.equal(renders, 1);
  assert.equal(countRequests, 1);
});
