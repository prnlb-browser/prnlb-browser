import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Browser } from "playwright-core";
import { startServer } from "../src/core/server/index.js";
import { launchChromium } from "../src/core/browser.js";

test("Actress sorts persist, async counts reorder cards, and filter dropdowns track group settings", async () => {
  const dir = mkdtempSync(join(tmpdir(), "prnlb-actress-sort-"));
  const { server, app, port } = await startServer({ staticDir: resolve("public"), userDataDir: dir, port: 0 });
  app.saveConfig({ ...app.loadConfig(), dbPath: join(dir, "test.db") });
  const store = app.getActressStore();
  const topics = app.getTopicStore();
  const downloads = app.getDownloadedStore();
  const defaultGroup = store.getGroups()[0]!;
  const custom = store.insertGroup("My group");
  const charlie = store.insert({ name: "Charlie" });
  const alpha = store.insert({ name: "Alpha", groupId: custom.id });
  const bravo = store.insert({ name: "Bravo", isFavorite: true, groupId: custom.id });
  const delta = store.insert({ name: "Delta", isFavorite: true });
  for (const [name, count] of [["Charlie", 3], ["Alpha", 1], ["Bravo", 2]] as const) {
    for (let i = 0; i < count; ++i) downloads.insert({ fileName: `${name}-${i}`, filePath: join(dir, `${name}-${i}.mp4`),
      title: name, starring: null, topicUrl: null, postImage: null, cachedImage: null,
      productionDate: null, duration: null, size: null });
  }
  for (const [name, count] of [["Alpha", 3], ["Bravo", 1], ["Delta", 1]] as const) {
    for (let i = 0; i < count; ++i) topics.insert({ topicUrl: `${name}-${i}`, title: name, starring: null,
      hidden: 0, postImage: null, productionDate: null, duration: null, size: null, torrentUrl: null, sourceForum: null });
  }
  let release!: () => void;
  const countsReady = new Promise<void>((done) => { release = done; });
  let browser: Browser | undefined;
  try {
    browser = await launchChromium({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/api/actresses/counts", async (route) => { await countsReady; await route.continue(); });
    await page.goto(`http://127.0.0.1:${port}`);
    await page.locator('.tab[data-tab="actress"]').click();
    const order = () => page.locator(".actress-tile-name").allTextContents();
    await page.waitForFunction(() => document.querySelectorAll(".actress-tile").length === 4);
    assert.equal(await page.locator("#actress-sort").inputValue(), "name");
    assert.deepEqual(await order(), ["Alpha", "Bravo", "Charlie", "Delta"]);
    const chooseSort = async (value: string) => {
      await page.locator("#actress-sort").selectOption(value);
      await page.waitForFunction(() => !(document.getElementById("actress-sort") as HTMLSelectElement).disabled);
    };
    await chooseSort("favorites");
    assert.deepEqual(await order(), ["Bravo", "Delta", "Alpha", "Charlie"]);
    await chooseSort("downloaded");
    const card = await page.locator(`.actress-tile[data-id="${charlie.id}"]`).elementHandle();
    release();
    await page.waitForFunction(() => document.querySelector(".actress-tile-name")?.textContent === "Charlie");
    assert.deepEqual(await order(), ["Charlie", "Bravo", "Alpha", "Delta"]);
    assert.ok(await card!.evaluate((element) => element.isConnected), "async sorting moves existing cards");
    await chooseSort("results");
    assert.deepEqual(await order(), ["Alpha", "Bravo", "Delta", "Charlie"]);
    await page.reload();
    await page.locator('.tab[data-tab="actress"]').click();
    await page.waitForFunction(() => document.querySelector('[data-actress-count="results"]')?.textContent === "3");
    assert.equal(await page.locator("#actress-sort").inputValue(), "results");
    assert.deepEqual(await order(), ["Alpha", "Bravo", "Delta", "Charlie"]);
    await page.locator('.tab[data-tab="results"]').click();
    await page.locator("#filter-actress").selectOption(`actress:${bravo.id}`);
    await page.locator('.tab[data-tab="downloaded"]').click();
    await page.locator("#downloaded-filter-actress").selectOption(`actress:${bravo.id}`);
    await page.locator('.tab[data-tab="actress"]').click();
    assert.equal(await page.locator("#filter-actress optgroup").count(), 0);
    await page.locator("#actress-grouped-toggle").check();
    await page.waitForFunction(() => !(document.getElementById("actress-grouped-toggle") as HTMLInputElement).disabled);
    assert.deepEqual(await order(), ["Delta", "Charlie", "Alpha", "Bravo"], "sort applies within groups");
    for (const id of ["filter-actress", "downloaded-filter-actress"]) {
      assert.equal(await page.locator(`#${id}`).inputValue(), `actress:${bravo.id}`);
      assert.deepEqual(await page.locator(`#${id} optgroup`).evaluateAll((groups) => groups.map((group) => ({
        label: (group as HTMLOptGroupElement).label,
        names: Array.from(group.querySelectorAll("option"), (option) => option.textContent),
      }))), [{ label: defaultGroup.name, names: ["Charlie", "Delta"] }, { label: custom.name, names: ["Alpha", "Bravo"] }]);
    }
    await page.evaluate(`moveActressToGroup(${alpha.id}, ${defaultGroup.id})`);
    assert.deepEqual(await page.locator('#filter-actress optgroup[label="My group"] option').allTextContents(), ["Bravo"]);
    assert.deepEqual(await page.locator(`#downloaded-filter-actress optgroup[label="${defaultGroup.name}"] option`).allTextContents(), ["Alpha", "Charlie", "Delta"]);
    await page.locator(`.actress-group-section[data-group-id="${custom.id}"] [data-action="edit-group"]`).click();
    await page.locator("#actress-group-name").fill("Renamed group");
    await page.locator("#actress-group-save").click();
    await page.locator('#filter-actress optgroup[label="Renamed group"]').waitFor({ state: "attached" });
    page.once("dialog", (dialog) => dialog.accept());
    await page.locator(`.actress-group-section[data-group-id="${custom.id}"] [data-action="delete-group"]`).click();
    await page.waitForFunction(() => document.querySelectorAll("#filter-actress optgroup").length === 1);
    assert.equal(await page.locator("#filter-actress").inputValue(), `actress:${bravo.id}`);
    await page.locator("#actress-grouped-toggle").uncheck();
    assert.equal(await page.locator("#filter-actress optgroup").count(), 0);
    assert.deepEqual((await page.locator("#filter-actress option").allTextContents()).slice(2), ["Alpha", "Bravo", "Charlie", "Delta"]);
    await page.waitForFunction(() => !(document.getElementById("actress-grouped-toggle") as HTMLInputElement).disabled);
    const response = await page.request.put(`http://127.0.0.1:${port}/api/config`, { data: { ...app.loadConfig(), actressSort: "invalid" } });
    assert.equal(response.status(), 400);
    await page.screenshot({ path: "/tmp/prnlb-actress-sorting.png" });
    assert.deepEqual(errors, []);
  } finally {
    release();
    await browser?.close();
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
    store.close(); topics.close(); downloads.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
