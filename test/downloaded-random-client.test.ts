import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function fixture(items: object[], mode = "") {
  const opened: string[] = [];
  const statuses: string[] = [];
  const button = { disabled: false };
  const context = vm.createContext({
    downloadedItems: items, downloadedFilterActress: { value: mode }, btnPlayRandom: button,
    matchesActressFilter: (item: { matches?: boolean }) => !!item.matches,
    Math: { random: () => 0.99, floor: Math.floor },
    isElectron: () => true,
    window: { electronAPI: { openPath: async (path: string) => { opened.push(path); return ""; } } },
    downloadedStatus: {}, t: (value: string) => value,
    showStatus: (_element: unknown, value: string) => statuses.push(value),
    fetch: async () => ({ ok: true, json: async () => ({ files: [
      { hidden: 0, filePath: "/pack/visible.mp4" }, { hidden: 1, filePath: "/pack/hidden.mp4" },
    ] }) }),
  });
  const source = readFileSync("src/downloaded/client.js", "utf8");
  vm.runInContext(source.slice(source.indexOf("function getVisibleDownloadedItems("), source.indexOf("function renderDownloadedItems(")), context);
  vm.runInContext(source.slice(source.indexOf("async function playRandomDownloadedItem("), source.indexOf('btnPlayRandom.addEventListener("click", playRandomDownloadedItem)')), context);
  const packSource = readFileSync("src/downloaded/pack-client.js", "utf8");
  vm.runInContext(packSource.slice(packSource.indexOf("async function randomDownloadedPackPath(")), context);
  return { opened, statuses, button, context, play: () => vm.runInContext("playRandomDownloadedItem()", context) as Promise<void> };
}

test("random playback chooses only from the visible downloaded items", async () => {
  const view = fixture([{ filePath: "/a.mp4", matches: true }, { filePath: "/b.mp4", matches: true }, { filePath: "/excluded.mp4" }], "fav");
  await view.play();
  assert.deepEqual(view.opened, ["/b.mp4"]);
  assert.equal(view.button.disabled, false);
});

test("random playback does nothing for empty filters or a disabled button", async () => {
  const view = fixture([{ filePath: "/excluded.mp4" }], "fav");
  await view.play();
  assert.deepEqual(view.opened, []);
  const disabled = fixture([{ filePath: "/a.mp4" }]);
  disabled.button.disabled = true;
  await disabled.play();
  assert.deepEqual(disabled.opened, []);
});

test("random packs play a visible member rather than opening the folder", async () => {
  const view = fixture([{ id: 1, kind: "pack", filePath: "/pack" }]);
  await view.play();
  assert.deepEqual(view.opened, ["/pack/visible.mp4"]);
});

test("playback failures show an error and restore the random button", async () => {
  const view = fixture([{ filePath: "/missing.mp4" }]);
  vm.runInContext('window.electronAPI.openPath = async () => "File missing"', view.context);
  await view.play();
  assert.match(view.statuses[0]!, /File missing/);
  assert.equal(view.button.disabled, false);
});

test("packs without visible files show an error instead of launching a hidden file", async () => {
  const view = fixture([{ id: 1, kind: "pack" }]);
  vm.runInContext('fetch = async () => ({ ok: true, json: async () => ({ files: [{ hidden: 1, filePath: "/hidden.mp4" }] }) })', view.context);
  await view.play();
  assert.deepEqual(view.opened, []);
  assert.match(view.statuses[0]!, /No visible videos/);
});
