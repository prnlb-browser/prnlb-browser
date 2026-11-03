import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Browser, Page } from "playwright-core";
import { launchChromium } from "../src/core/browser.js";
import { extractPackTopicFiles, matchPackFile } from "../src/downloaded/pack.js";

interface ExpectedScreenshot { name: string; image: string; duration: string }
const fixtures = path.join(__dirname, "fixtures", "pack-topics");
let browser: Browser;

before(async () => {
  // The source tree and compiled app resolve bundled browsers from different depths.
  const bundledBrowsers = path.resolve(__dirname, "..", "browsers");
  if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(bundledBrowsers)) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = bundledBrowsers;
  }
  browser = await launchChromium({ headless: true });
});
after(async () => { await browser?.close(); });

async function withTopic(id: string, check: (page: Page, expected: ExpectedScreenshot[]) => Promise<void>): Promise<void> {
  const context = await browser.newContext();
  try {
    // Fixtures contain real external image URLs, but unit tests must work offline.
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    await page.setContent(fs.readFileSync(path.join(fixtures, `${id}.html`), "utf8"), { waitUntil: "domcontentloaded" });
    const expected: ExpectedScreenshot[] = JSON.parse(fs.readFileSync(path.join(fixtures, `${id}.expected.json`), "utf8"));
    await check(page, expected);
  } finally { await context.close(); }
}

async function assertScreenshots(page: Page, expected: ExpectedScreenshot[]): Promise<void> {
  const files = await extractPackTopicFiles(page);
  assert.deepEqual(files.map(({ name, image, duration }) => ({ name, image, duration })), expected);
  const localNames = expected.map(({ name }) => /\.(mp4|mkv)$/i.test(name) ? name : `${name}.mkv`);
  for (const [index, file] of expected.entries()) {
    const match = matchPackFile(localNames[index]!, files, localNames);
    assert.equal(match?.image, file.image, `screenshot for ${file.name}`);
    assert.equal(match?.duration, file.duration, `duration for ${file.name}`);
  }
}

for (const [id, count] of [["3316214", 6], ["3321936", 52], ["3321691", 32]] as const) {
  test(`real topic ${id}: all ${count} screenshots belong to their own section headings`, async () => {
    await withTopic(id, async (page, expected) => {
      assert.equal(expected.length, count);
      await assertScreenshots(page, expected);
    });
  });

  test(`real topic ${id}: duplicate titles and body filenames cannot rename screenshots`, async () => {
    await withTopic(id, async (page, expected) => {
      await page.locator(".sp-title").evaluateAll((titles) => {
        for (const title of titles) title.textContent = "File Name: unrelated-body-file.mp4";
      });
      await page.locator(".sp-body").evaluateAll((bodies) => {
        for (const body of bodies) body.append(document.createTextNode("\nFile Name: another-decoy.mkv\n"));
      });
      await assertScreenshots(page, expected);
    });
  });
}

test("real topic 3321936: IMG_3955.MP4 cannot receive IMG_3843.MP4's image", async () => {
  await withTopic("3321936", async (page) => {
    const files = await extractPackTopicFiles(page);
    assert.equal(matchPackFile("IMG_3955.MP4", files)?.image,
      "https://i129.fastpic.org/big/2026/1103/b3/f810fc0915668c1330246220f65ba5b3.jpg");
    assert.equal(matchPackFile("IMG_3843.MP4", files)?.image,
      "https://i129.fastpic.org/big/2026/1103/3d/8311a159ec02848a4e2f38f59985e13d.jpg");
  });
});
