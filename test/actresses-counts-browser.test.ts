import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startServer } from "../src/core/server/index.js";
import type { Browser } from "playwright-core";
import { launchChromium } from "../src/core/browser.js";

test("Actress cards render before counts, reveal aligned labels on hover/focus, and refresh on domain events", async () => {
  const dir = mkdtempSync(join(tmpdir(), "prnlb-counts-ui-"));
  const { server, port, app } = await startServer({ staticDir: resolve("public"), userDataDir: dir, port: 0 });
  app.saveConfig({ ...app.loadConfig(), dbPath: join(dir, "test.db") });
  const actresses = app.getActressStore();
  const topics = app.getTopicStore();
  const downloads = app.getDownloadedStore();
  const actress = actresses.insert({ name: "Example Actress", otherNames: ["Alias"] });
  let browser: Browser | undefined;
  let release!: () => void;
  const ready = new Promise<void>((done) => { release = done; });
  try {
    browser = await launchChromium({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/api/actresses/counts", async (route) => { await ready; await route.continue(); });
    await page.goto(`http://127.0.0.1:${port}`);
    await page.locator('.tab[data-tab="actress"]').click();
    const tile = page.locator(`.actress-tile[data-id="${actress.id}"]`);
    await tile.waitFor({ state: "visible" });
    const downloaded = tile.locator('[data-actress-count="downloaded"]');
    const results = tile.locator('[data-actress-count="results"]');
    assert.equal(await results.textContent(), "…", "cards visible while count fetch is held");
    await page.waitForFunction(() => {
      const controls = document.querySelector(".actress-tile-quick-actions");
      return controls && getComputedStyle(controls).opacity === "0";
    });
    release();
    await page.waitForFunction(() => document.querySelector('[data-actress-count="results"]')?.textContent === "0");
    assert.equal(await downloaded.textContent(), "0");
    await tile.hover();
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".actress-tile-quick-actions")!).opacity === "1");
    for (const kind of ["downloaded", "results"]) {
      const label = await tile.locator(`[data-actress-count="${kind}"]`).boundingBox();
      const button = await tile.locator(`[data-action="open-${kind}"]`).boundingBox();
      assert.ok(label && button && label.x + label.width <= button.x, "count sits left of its button");
      assert.ok(Math.abs((label.y + label.height / 2) - (button.y + button.height / 2)) < 1);
    }
    topics.insert({ topicUrl: "one", title: "Example", starring: "ALIAS", hidden: 0, postImage: null,
      productionDate: null, duration: null, size: null, torrentUrl: null, sourceForum: null });
    await page.waitForFunction(() => document.querySelector('[data-actress-count="results"]')?.textContent === "1");
    topics.setHidden("one", true);
    await page.waitForFunction(() => document.querySelector('[data-actress-count="results"]')?.textContent === "0");
    topics.toggleHidden("one");
    await page.waitForFunction(() => document.querySelector('[data-actress-count="results"]')?.textContent === "1");
    await page.mouse.move(1000, 700);
    await tile.focus();
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".actress-tile-quick-actions")!).opacity === "1");
    // Include title-only matches, repeated aliases, annotations, hidden topics,
    // and packs. Counts must equal the cards shown after each icon is clicked.
    for (const entry of [
      { topicUrl: "title", title: "Alias title only", starring: null, hidden: 0, sourceForum: "forum-b" },
      { topicUrl: "multiple", title: "Example Actress", starring: "Alias, Example Actress", hidden: 0, sourceForum: "forum-a" },
      { topicUrl: "annotation", title: "Unrelated", starring: "Someone (Alias)", hidden: 0, sourceForum: "forum-a" },
      { topicUrl: "hidden", title: "Alias hidden", starring: "Alias", hidden: 1, sourceForum: "forum-a" },
    ]) {
      topics.insert({ ...entry, postImage: null, productionDate: null, duration: null, size: null,
        torrentUrl: null, tags: ["keep"] });
    }
    for (const entry of [
      { filePath: "title.mp4", title: "Alias title only", starring: null, kind: "file" as const },
      { filePath: "pack", title: "Unrelated", starring: "Example Actress, Alias", kind: "pack" as const },
      { filePath: "annotation.mp4", title: "Unrelated", starring: "Someone (Alias)", kind: "file" as const },
    ]) {
      downloads.insert({ ...entry, fileName: entry.filePath, topicUrl: null, postImage: null, cachedImage: null,
        productionDate: null, duration: null, size: null, tags: ["keep"] });
    }
    await page.waitForFunction(() => document.querySelector('[data-actress-count="results"]')?.textContent === "3"
      && document.querySelector('[data-actress-count="downloaded"]')?.textContent === "2");

    // Leave restrictive filters behind in Results, then navigate via its icon.
    await page.locator('.tab[data-tab="results"]').click();
    await page.locator('#filter-forum option[value="forum-a"]').waitFor({ state: "attached" });
    await page.locator('#results-filter-tags option[value="keep"]').waitFor({ state: "attached" });
    await page.locator("#filter-forum").selectOption("forum-a");
    await page.locator("#results-filter-tags").selectOption("keep");
    await page.locator("#search-input").fill("no matching title");
    await page.locator("#filter-hidden").selectOption("all");
    await page.locator('.tab[data-tab="actress"]').click();
    await tile.hover();
    await tile.locator('[data-action="open-results"]').click();
    await page.waitForFunction(() => document.querySelectorAll("#results-container .result-card").length === 3);
    assert.equal(await page.locator("#search-input").inputValue(), "");
    assert.equal(await page.locator("#filter-forum").inputValue(), "");
    assert.equal(await page.locator("#filter-hidden").inputValue(), "exclude");
    assert.equal(await page.locator("#results-filter-tags").evaluate((el) => (el as HTMLSelectElement).selectedOptions.length), 0);
    assert.equal(await page.locator("#filter-actress").inputValue(), `actress:${actress.id}`);

    await page.locator('.tab[data-tab="downloaded"]').click();
    await page.locator('#downloaded-filter-tags option[value="keep"]').waitFor({ state: "attached" });
    await page.locator("#downloaded-filter-tags").selectOption("keep");
    await page.locator("#downloaded-search-input").fill("no matching title");
    await page.locator("#downloaded-search-input").press("Enter");
    await page.locator('.tab[data-tab="actress"]').click();
    await tile.hover();
    await tile.locator('[data-action="open-downloaded"]').click();
    await page.waitForFunction(() => document.querySelectorAll("#downloaded-container .result-card").length === 2);
    assert.equal(await page.locator("#downloaded-search-input").inputValue(), "");
    assert.equal(await page.locator("#downloaded-filter-tags").evaluate((el) => (el as HTMLSelectElement).selectedOptions.length), 0);
    assert.equal(await page.locator("#downloaded-filter-actress").inputValue(), `actress:${actress.id}`);
    assert.deepEqual(errors, []);
  } finally {
    release();
    await browser?.close();
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
    actresses.close(); topics.close(); downloads.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
