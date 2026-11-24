import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Browser } from "playwright-core";
import { startServer } from "../src/core/server/index.js";
import { launchChromium } from "../src/core/browser.js";

test("Rating badges edit, validate, cancel, clear, and persist in both tabs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "prnlb-rating-"));
  const { server, app, port } = await startServer({ staticDir: resolve("public"), userDataDir: dir, port: 0 });
  app.saveConfig({ ...app.loadConfig(), dbPath: join(dir, "test.db") });
  const topics = app.getTopicStore();
  const downloads = app.getDownloadedStore();
  const fields = { title: "Example", starring: null, postImage: null, productionDate: null, duration: null, size: null };
  topics.insert({ ...fields, topicUrl: "example", hidden: 0, torrentUrl: null, sourceForum: null });
  downloads.insert({ ...fields, fileName: "example.mp4", filePath: join(dir, "example.mp4"), topicUrl: null, cachedImage: null });
  const id = downloads.getAll()[0]!.id;
  let browser: Browser | undefined;
  try {
    browser = await launchChromium({ headless: true });
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${port}`);
    for (const feature of ["results", "downloaded"]) {
      const identity = feature === "results" ? { topicUrl: "example" } : { id };
      const getRate = () => feature === "results" ? topics.getByUrl("example")!.aiRating : downloads.getById(id)!.aiRating;
      const endpoint = `http://127.0.0.1:${port}/api/${feature}/rating`;
      for (const rate of [-1, 101, "50", {}, true, undefined]) {
        const response = await page.request.patch(endpoint, { data: { ...identity, rate } });
        assert.equal(response.status(), 400);
        assert.equal(getRate(), null);
      }
      assert.equal((await page.request.patch(endpoint, { data: { ...identity, rate: 0 } })).status(), 200);
      assert.equal(getRate(), 0);
      assert.equal((await page.request.patch(endpoint, { data: { ...identity, rate: null } })).status(), 200);
      assert.equal((await page.request.patch(endpoint, { data: { ...identity, rate: 100, ...(feature === "results" ? { topicUrl: "missing" } : { id: 99999 }) } })).status(), 404);
      await page.locator(`.tab[data-tab="${feature}"]`).click();
      const badge = page.locator(`#${feature}-container .rate-badge`);
      await badge.click();
      const input = page.locator('.rating-dialog input');
      await input.fill("101");
      await page.locator('.rating-dialog button[type="submit"]').click();
      assert.equal(getRate(), null);
      assert.equal(await input.evaluate((element) => (element as HTMLInputElement).validity.rangeOverflow), true);
      await input.fill("72.5");
      await page.locator('.rating-dialog button[type="submit"]').click();
      await page.waitForFunction(() => !document.querySelector('.rating-dialog'));
      assert.equal(getRate(), 72.5);
      await badge.click();
      assert.equal(await input.inputValue(), "72.5");
      await input.fill("10");
      await input.press("Escape");
      assert.equal(getRate(), 72.5);
      await badge.click();
      await page.route(`**/api/${feature}/rating`, (route) => route.fulfill({ status: 500, json: { error: "Try again" } }));
      await input.fill("100");
      await page.locator('.rating-dialog button[type="submit"]').click();
      await page.locator('.rating-error').filter({ hasText: "Try again" }).waitFor();
      assert.equal(getRate(), 72.5);
      await page.unroute(`**/api/${feature}/rating`);
      await input.fill("");
      await page.locator('.rating-dialog button[type="submit"]').click();
      await page.waitForFunction(() => !document.querySelector('.rating-dialog'));
      assert.equal(getRate(), null);
      await page.reload();
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
    topics.close(); downloads.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
