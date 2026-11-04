import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createServer } from "node:http";
import { launchChromium } from "../src/core/browser.js";
import { extractPackOcrFiles, parsePackOcrText } from "../src/downloaded/pack-ocr.js";
import { matchPackFile } from "../src/downloaded/pack.js";

test("OCR header parsing preserves exact filenames, extensions and ambiguous matches", () => {
  const files = parsePackOcrText('File Name: IMG_3955.MP4\nDuration: 00:10:00\nНазвание файла: Видео 1.mkv\n', "screen");
  assert.equal(matchPackFile("IMG_3955.MP4", files)?.image, "screen");
  assert.equal(matchPackFile("Видео 1.mkv", files)?.image, "screen");
  assert.equal(matchPackFile("IMG3955.MP4", files), undefined);
  assert.equal(matchPackFile("IMG_3843.MP4", files), undefined);
  assert.equal(matchPackFile("IMG_3955.mkv", files), undefined);
  assert.equal(matchPackFile("IMG_3955.MP4", [...files, ...parsePackOcrText("IMG_3955.MP4", "other")]), undefined);
});

test("OCR parsing handles split labels and extension spacing without changing filename text", () => {
  assert.deepEqual(parsePackOcrText("File Name\n\n: IMG_3821.MP4\nFile Name: Nubiles - Fun Girl. mp4\nprofile:clip.mp4", "screen")
    .map((file) => file.name), ["IMG_3821.MP4", "Nubiles - Fun Girl.mp4", "profile:clip.mp4"]);
});

test("local OCR uses image headers even when HTML screenshot labels are swapped", { timeout: 60_000 }, async () => {
  const bundled = path.resolve("browsers");
  if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(bundled)) process.env.PLAYWRIGHT_BROWSERS_PATH = bundled;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prnlb-pack-ocr-"));
  const browser = await launchChromium({ headless: true });
  const images = new Map<string, Buffer>();
  const server = createServer((req, res) => {
    const image = images.get(req.url || "");
    res.writeHead(image ? 200 : 404, { "Content-Type": "image/png" }); res.end(image);
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
    for (const name of ["Alpha.mp4", "Bravo.mkv"]) {
      await page.setContent(`<style>body{margin:0;background:white;font:28px Arial}</style><div style="padding:15px">File Name: ${name}</div><div style="margin-top:200px">WrongBody.mp4</div>`);
      images.set(`/${name}.png`, await page.screenshot());
    }
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address(); assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}`;
    await page.setContent(`<div class="post-user-message">
      <div class="sp-wrap"><div class="sp-head">Bravo.mkv</div><div class="sp-body"><a href="${base}/Alpha.mp4.png"><var class="postImg" title="${base}/Alpha.mp4.png"></var></a></div></div>
      <div class="sp-wrap"><div class="sp-head">Alpha.mp4</div><div class="sp-body"><img src="${base}/Bravo.mkv.png"></div></div>
    </div>`);
    const files = await extractPackOcrFiles(page, root);
    assert.equal(matchPackFile("Alpha.mp4", files)?.image, `${base}/Alpha.mp4.png`);
    assert.equal(matchPackFile("Bravo.mkv", files)?.image, `${base}/Bravo.mkv.png`);
    assert.equal(matchPackFile("WrongBody.mp4", files), undefined, "text below the header is ignored");
    const controller = new AbortController(); controller.abort();
    await assert.rejects(extractPackOcrFiles(page, root, controller.signal), { name: "AbortError" });
  } finally {
    await browser.close();
    server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const packScreensDir = path.join(__dirname, "fixtures", "pack-screens");
const packScreenFixtures = fs.readdirSync(packScreensDir).filter((name) => /\.jpg$/i.test(name)).sort();

test("OCR reads the expected filename from each pack screenshot fixture", { timeout: 60_000 }, async (t) => {
  assert.ok(packScreenFixtures.length > 0, "pack-screens must contain JPEG fixtures");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prnlb-pack-ocr-fixtures-"));
  const browser = await launchChromium({ headless: true });
  // Opaque URLs ensure the expected name can only come from the image pixels.
  const images = new Map(packScreenFixtures.map((name, index) => [
    `/screen-${index}.jpg`, fs.readFileSync(path.join(packScreensDir, name)),
  ]));
  const server = createServer((req, res) => {
    const image = images.get(req.url || "");
    res.writeHead(image ? 200 : 404, { "Content-Type": "image/jpeg" }); res.end(image);
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address(); assert.ok(address && typeof address !== "string");
    const page = await browser.newPage();
    const urls = packScreenFixtures.map((_name, index) => `http://127.0.0.1:${address.port}/screen-${index}.jpg`);
    await page.setContent(`<div class="post-user-message">${urls.map((url) =>
      `<var class="postImg" title="${url}"></var>`).join("")}</div>`);
    const files = await extractPackOcrFiles(page, root);
    for (const [index, fixture] of packScreenFixtures.entries()) {
      await t.test(fixture, () => {
        const expectedName = fixture.replace(/\.jpg$/i, "");
        const recognized = files.filter((file) => file.image === urls[index]);
        // Matching is case-insensitive, but punctuation, spaces and extension must agree.
        assert.deepEqual(recognized.map((file) => file.name.toLowerCase()), [expectedName.toLowerCase()]);
        assert.equal(matchPackFile(expectedName, files)?.image, urls[index]);
      });
    }
  } finally {
    await browser.close();
    server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
