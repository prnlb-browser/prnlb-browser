import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startServer } from "../src/core/server/index.js";
import type { Browser } from "playwright-core";
import { launchChromium } from "../src/core/browser.js";

test("Results appends on scroll without buttons and fills a partial page after hiding", async () => {
  const dir = mkdtempSync(join(tmpdir(), "prnlb-pages-"));
  const { server, port, app } = await startServer({ staticDir: resolve("public"), userDataDir: dir, port: 0 });
  app.saveConfig({ ...app.loadConfig(), dbPath: join(dir, "test.db") });
  const topics = app.getTopicStore();
  let browser: Browser | undefined;
  try {
    topics.insertMany(Array.from({ length: 52 }, (_, i) => ({
      topicUrl: String(i), title: "Topic " + i, hidden: 0, postImage: null, starring: null,
      productionDate: null, duration: null, size: null, torrentUrl: null, sourceForum: null,
    })));
    browser = await launchChromium({ headless: true });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}`);
    await page.locator('.tab[data-tab="results"]').click();
    const cards = page.locator("#results-container .result-card");
    await cards.first().waitFor();
    assert.equal(await cards.count(), 50);
    assert.equal(await page.locator("#tab-results .page-btn").count(), 0);
    await cards.first().locator('[data-action="toggle-hide"]').click();
    await page.waitForFunction(() => document.querySelectorAll("#results-container .result-card").length === 49);
    const first = await cards.first().elementHandle();
    await page.locator("#results-more").scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelectorAll("#results-container .result-card").length === 51);
    assert.equal(await first.evaluate(el => el.isConnected), true);
    assert.equal(await cards.evaluateAll(nodes => new Set(nodes.map(n => n.getAttribute("data-url"))).size), 51);
    assert.match(await page.locator("#results-count").innerText(), /^51 /);
    const results = page.locator("#tab-results");
    const position = await results.evaluate(el => el.scrollTop);
    assert.ok(position > 0);
    await page.locator('.tab[data-tab="actress"]').click();
    await page.locator('.tab[data-tab="results"]').click();
    assert.equal(await results.evaluate(el => el.scrollTop), position);
    assert.equal(await cards.count(), 51);
    assert.equal(await first.evaluate(el => el.isConnected), true);
    await page.locator("#search-input").fill("Topic 12");
    await page.locator("#search-input").press("Enter");
    await page.waitForFunction(() => document.querySelectorAll("#results-container .result-card").length === 1);
    assert.match(await cards.innerText(), /Topic 12/);
  } finally {
    await browser?.close();
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
    topics.close();
    app.getActressStore().close();
    app.getDownloadedStore().close();
    rmSync(dir, { recursive: true, force: true });
  }
});
