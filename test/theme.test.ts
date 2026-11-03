import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "node:test";

function themeUi(saved?: string, storageUnavailable = false) {
  const storage = new Map(saved ? [["prnlb-theme", saved]] : []);
  const dataset = { theme: "" };
  let change = () => {};
  const picker = {
    value: "",
    addEventListener: (_event: string, handler: () => void) => { change = handler; },
  };
  vm.runInNewContext(readFileSync("src/core/ui/theme.js", "utf8"), {
    document: { documentElement: { dataset }, getElementById: () => picker },
    window: { localStorage: {
      getItem: (key: string) => {
        if (storageUnavailable) throw new Error("Storage unavailable");
        return storage.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (storageUnavailable) throw new Error("Storage unavailable");
        storage.set(key, value);
      },
    } },
  });
  return { storage, dataset, picker, select(value: string) { picker.value = value; change(); } };
}

test("theme defaults to the current dark appearance and restores a saved light preference", () => {
  for (const saved of [undefined, "dark", "invalid", "light"]) {
    const ui = themeUi(saved);
    const expected = saved === "light" ? "light" : "dark";
    assert.equal(ui.dataset.theme, expected);
    assert.equal(ui.picker.value, expected);
  }
});

test("theme selection applies immediately and persists across initialization", () => {
  const ui = themeUi();
  ui.select("light");
  assert.equal(ui.dataset.theme, "light");
  assert.equal(themeUi(ui.storage.get("prnlb-theme")).dataset.theme, "light");
  ui.select("dark");
  assert.equal(ui.dataset.theme, "dark");
  assert.equal(ui.storage.get("prnlb-theme"), "dark");
});

test("theme remains usable when browser storage is unavailable", () => {
  const ui = themeUi(undefined, true);
  assert.equal(ui.dataset.theme, "dark");
  ui.select("light");
  assert.equal(ui.dataset.theme, "light");
});
