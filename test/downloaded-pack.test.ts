import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { startServer } from "../src/core/server/index.js";
import { parsePackTokens, parsePackTopicSections, matchPackFile, parsePackDuration, getPackFiles } from "../src/downloaded/pack.js";

test("pack topic parser associates screenshots and durations by filename, not file order", () => {
  const files = parsePackTokens([{ image: "poster" }, { text: "Имя файла: Second.MP4" },
    { text: "Duration: 00:12:34" }, { image: "second-screen" }, { text: "First.mkv" }, { image: "first-screen" }]);
  assert.equal(files.length, 2);
  assert.equal(matchPackFile("nested/second.mp4", files)?.image, "second-screen");
  assert.equal(matchPackFile("First.mkv", files)?.image, "first-screen");
  assert.equal(matchPackFile("Second.mp4", files)?.duration, "00:12:34");
  assert.equal(matchPackFile("missing.mp4", files), undefined);
});

test("pack import is one item, skips network on request and survives incremental scans", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prnlb-pack-"));
  const pack = path.join(root, "Pack"); fs.mkdirSync(pack);
  fs.writeFileSync(path.join(pack, "one.mp4"), "12345");
  fs.mkdirSync(path.join(pack, "nested"));
  fs.writeFileSync(path.join(pack, "nested", "two.mkv"), "123");
  const info = await startServer({ userDataDir: root, port: 0 });
  info.app.saveConfig({ ...info.app.loadConfig(), downloadedFolder: root });
  const store = info.app.getDownloadedStore();
  const request = (endpoint: string, body: unknown) => fetch(`http://127.0.0.1:${info.port}/api/downloaded/${endpoint}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  try {
    assert.equal((await request("add-pack", { folderPath: root, searchTopic: false })).status, 400);
    assert.equal((await request("add-pack", { folderPath: path.join(root, "missing"), searchTopic: false })).status, 400);
    assert.match(await (await request("add-pack", { folderPath: pack, searchTopic: false })).text(), /Pack added/);
    const [item] = store.getAll();
    assert.equal(item!.kind, "pack"); assert.equal(item!.size, "8 B");
    assert.equal(item!.topicUrl, null);
    const member = store.getPackFiles(item!.id)[0]!;
    const legacyKey = createHash("sha256").update(JSON.stringify([
      "screenshot-child-html-v4", member.filePath, member.sizeBytes, member.mtimeMs, item!.topicUrl,
    ])).digest("hex");
    fs.writeFileSync(path.join(root, ".images", "legacy-wrong.jpg"), "wrong cached screenshot");
    store.updatePackFile(member.id, { cachedImage: "legacy-wrong.jpg", screenshotUrl: "https://example.invalid/wrong.jpg", preparedKey: legacyKey });
    const emittedImages: (string | null)[] = [];
    await getPackFiles(store, item!, (file) => { emittedImages.push(file.cachedImage); });
    assert.ok(emittedImages.every((image) => image !== "legacy-wrong.jpg"), "old automatic screenshots are not streamed as current matches");
    assert.equal(store.getPackFile(member.id)?.screenshotUrl, null);
    const preparedHtmlKey = store.getPackFile(member.id)!.preparedKey;
    store.updatePackFile(member.id, { cachedImage: "legacy-wrong.jpg", screenshotUrl: "https://example.invalid/wrong.jpg" });
    const switchedImages: (string | null)[] = [];
    await getPackFiles(store, item!, (file) => { switchedImages.push(file.cachedImage); }, undefined, undefined, "ocr");
    assert.ok(switchedImages.every((image) => image !== "legacy-wrong.jpg"), "switching to OCR clears automatic HTML matches before streaming");
    assert.notEqual(store.getPackFile(member.id)!.preparedKey, preparedHtmlKey);
    store.updatePackFile(member.id, { cachedImage: "legacy-wrong.jpg", imageOverride: 1, preparedKey: legacyKey });
    await getPackFiles(store, item!);
    assert.equal(store.getPackFile(member.id)?.cachedImage, "legacy-wrong.jpg", "manually selected images survive rematching");
    const htmlKey = store.getPackFile(member.id)!.preparedKey;
    await getPackFiles(store, item!, undefined, undefined, undefined, "ocr");
    assert.notEqual(store.getPackFile(member.id)!.preparedKey, htmlKey, "changing matching mode invalidates preparation");
    assert.equal(store.getPackFile(member.id)?.cachedImage, "legacy-wrong.jpg", "manual images survive switching modes");
    store.updatePackFile(member.id, { cachedImage: null, imageOverride: 0, preparedKey: null });
    assert.match(await (await request("scan-incremental", { folderPath: root })).text(), /No new files/);
    assert.equal(store.getAll().length, 1);
    store.updateItem(item!.id, { title: "Preserve pack metadata", comments: "Keep me", tags: ["favorite"] });
    const previewPath = path.join(root, ".images", "pack-preview.jpg");
    fs.writeFileSync(previewPath, "cached preview");
    assert.match(await (await request("scan-folder", { folderPath: root })).text(), /0 video file\(s\) processed/);
    assert.equal(store.getAll().length, 1);
    assert.equal(store.getById(item!.id)?.kind, "pack");
    assert.equal(store.getById(item!.id)?.title, "Preserve pack metadata");
    assert.equal(store.getById(item!.id)?.comments, "Keep me");
    assert.equal(store.getById(item!.id)?.tags?.[0]?.name, "favorite");
    assert.equal(fs.readFileSync(previewPath, "utf8"), "cached preview");
    assert.match(await (await request("add-file", { filePath: path.join(pack, "one.mp4"), searchTopic: false })).text(), /already in the library/);
    const single = path.join(root, "single.mp4"); fs.writeFileSync(single, "x");
    assert.match(await (await request("add-file", { filePath: single, searchTopic: false })).text(), /File added/);
    assert.equal(store.getAll().length, 2);
    const response = await fetch(`http://127.0.0.1:${info.port}/api/downloaded/pack-files?id=${item!.id}`);
    const data = await response.json() as { files: { name: string; size: string; cachedImage: string | null }[] };
    assert.equal(data.files.length, 2);
    assert.deepEqual(data.files.map((file) => file.size).sort(), ["3 B", "5 B"]);
    assert.ok(data.files.every((file) => file.cachedImage === null), "invalid video files have no preview");
    await fetch(`http://127.0.0.1:${info.port}/api/downloaded/record?id=${item!.id}`, { method: "DELETE" });
    assert.ok(fs.existsSync(pack));
    assert.equal(store.getPackFiles(item!.id).length, 0, "removing a parent removes its member records");
  } finally {
    await info.app.mcp.close(); info.server.closeAllConnections();
    await new Promise<void>((resolve) => info.server.close(() => resolve()));
    info.app.getUsageStore().close(); store.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("pack headings support scene titles without extensions and bullet durations", () => {
  const files = parsePackTokens([{ heading: "Scene title" }, { text: "General: 1.72 GiB, 31 min 43 s" },
    { image: "scene-screen" }, { text: "IMG_3858.MP4 • 00:01:06 • 24.08 Mb" }, { image: "img-screen" }]);
  assert.equal(matchPackFile("Videos/Scene title.mkv", files)?.duration, "00:31:43");
  assert.equal(matchPackFile("IMG_3858.MP4", files)?.duration, "00:01:06");
});

test("pack-file edits persist, share tag vocabulary, validate ownership and delete the actual file", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prnlb-pack-edit-"));
  const packPath = path.join(root, "Pack"); fs.mkdirSync(packPath);
  const video = path.join(packPath, "one.mp4"); fs.writeFileSync(video, "invalid video");
  const info = await startServer({ userDataDir: root, port: 0 });
  info.app.saveConfig({ ...info.app.loadConfig(), downloadedFolder: root, downloadedDeletion: "permanent" });
  const store = info.app.getDownloadedStore();
  const base = `http://127.0.0.1:${info.port}/api/downloaded`;
  const post = (route: string, body: object, method = "POST") => fetch(`${base}/${route}`, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  try {
    await (await post("add-pack", { folderPath: packPath, searchTopic: false })).text();
    const pack = store.getAll()[0]!;
    const file = store.getPackFiles(pack.id)[0]!;
    assert.ok(file.preparedKey, "import prepares members before emitting done");
    assert.equal(file.cachedImage, null);
    const imageData = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB9kAAAAASUVORK5CYII=";
    assert.equal((await post("pack-file", { packId: pack.id + 1000, fileId: file.id, hidden: true }, "PATCH")).status, 404);
    assert.equal((await post("pack-file", { packId: pack.id, fileId: file.id, hidden: "true" }, "PATCH")).status, 400);
    const response = await post("pack-file", { packId: pack.id, fileId: file.id, hidden: true,
      tags: [{ name: "Favorite", color: "#ff0000" }], imageData }, "PATCH");
    assert.equal(response.status, 200);
    const edited = store.getPackFile(file.id)!;
    assert.equal(edited.hidden, 1); assert.equal(edited.imageOverride, 1);
    assert.equal(edited.tags[0]!.name, "Favorite");
    assert.equal((await post("pack-file", { packId: pack.id, fileId: file.id, duration: "03:21", name: "fake.mp4", size: "100 GB" }, "PATCH")).status, 200);
    assert.equal(store.getPackFile(file.id)?.duration, "00:03:21");
    assert.equal(store.getPackFile(file.id)?.durationSeconds, 201);
    assert.equal(store.getPackFile(file.id)?.name, "one.mp4");
    assert.equal(store.getPackFile(file.id)?.size, "13 B");
    assert.equal((await post("pack-file", { packId: pack.id, fileId: file.id, duration: "invalid" }, "PATCH")).status, 400);
    assert.equal((await post("pack-file", { packId: pack.id, fileId: file.id,
      imageData: "data:image/png;base64,SGVsbG8=" }, "PATCH")).status, 400);
    assert.equal((await post("pack-file", { packId: pack.id, fileId: file.id,
      screenshotUrl: `http://127.0.0.1:${info.port}/` }, "PATCH")).status, 400, "HTML responses cannot become screenshots");
    assert.equal(store.getPackFile(file.id)?.cachedImage, edited.cachedImage);
    assert.ok(fs.existsSync(path.join(root, ".images", edited.cachedImage!)));
    const image = await fetch(`${base}/images/${edited.cachedImage}`);
    assert.equal(image.status, 200); assert.equal(image.headers.get("content-type"), "image/png");
    const { DownloadedStore } = await import("../src/downloaded/store.js");
    const reopened = new DownloadedStore(path.join(root, "data.db"));
    try { assert.equal(reopened.getPackFile(file.id)?.hidden, 1); } finally { reopened.close(); }
    const refreshed = await fetch(`${base}/pack-files?id=${pack.id}`);
    assert.equal(refreshed.status, 200); await refreshed.text();
    assert.equal(store.getPackFile(file.id)?.cachedImage, edited.cachedImage);
    assert.equal(store.getPackFile(file.id)?.tags[0]?.color, "#ff0000");
    assert.equal(store.getPackFile(file.id)?.durationSeconds, 201);
    const uploaded = await post("item", { id: pack.id, imageData }, "PATCH");
    assert.match(await uploaded.text(), /"phase":"done"/);
    const parentImage = store.getById(pack.id)?.cachedImage;
    assert.ok(parentImage);
    assert.equal((await fetch(`${base}/images/${parentImage}`)).status, 200);
    assert.ok(store.getAllTags().some((tag) => tag.name === "Favorite"));
    assert.equal((await post("pack-file", { packId: pack.id, fileId: file.id, removeScreenshot: true }, "PATCH")).status, 200);
    assert.equal(store.getPackFile(file.id)?.cachedImage, null);
    await (await fetch(`${base}/pack-files?id=${pack.id}`)).text();
    assert.equal(store.getPackFile(file.id)?.cachedImage, null, "removed screenshots stay removed on reopen");
    assert.equal(store.getPackFile(file.id)?.imageOverride, 1);
    store.updateTagEverywhere("Favorite", { name: "Watched", color: null });
    assert.equal(store.getPackFile(file.id)?.tags[0]?.name, "Watched");
    assert.equal((await post("pack-file", { packId: pack.id, fileId: file.id }, "DELETE")).status, 200);
    assert.equal(fs.existsSync(video), false); assert.equal(store.getPackFiles(pack.id).length, 0);
    assert.equal(store.getById(pack.id)?.size, "0 B");
  } finally {
    await info.app.mcp.close(); info.server.closeAllConnections();
    await new Promise<void>((resolve) => info.server.close(() => resolve()));
    info.app.getUsageStore().close(); store.close(); fs.rmSync(root, { recursive: true, force: true });
  }
});

test("pack duration accepts clock values and rejects malformed input", () => {
  assert.deepEqual(parsePackDuration("02:34"), { duration: "00:02:34", durationSeconds: 154, durationOverride: 1 });
  assert.equal(parsePackDuration("01:23:45").durationSeconds, 5025);
  assert.equal(parsePackDuration(null).duration, null);
  for (const raw of [42, "2 hours", "00:80:00", "00:00:99"]) assert.throws(() => parsePackDuration(raw));
});

test("screenshot matching preserves filename punctuation and extensions", () => {
  const files = parsePackTokens([
    { text: "IMG_1.mp4" }, { image: "underscore" },
    { text: "IMG1.mp4" }, { image: "plain" },
    { text: "IMG_1.mkv" }, { image: "mkv" },
    { text: "1 (1).mp4" }, { image: "parentheses" },
    { text: "11.mp4" }, { image: "eleven" },
  ]);
  assert.equal(matchPackFile("IMG_1.mp4", files)?.image, "underscore");
  assert.equal(matchPackFile("IMG1.mp4", files)?.image, "plain");
  assert.equal(matchPackFile("IMG_1.mkv", files)?.image, "mkv");
  assert.equal(matchPackFile("1 (1).mp4", files)?.image, "parentheses");
  assert.equal(matchPackFile("11.mp4", files)?.image, "eleven");
  assert.equal(matchPackFile("IMG 1.mp4", files), undefined);
  assert.equal(matchPackFile("IMG_1.avi", files), undefined);
});

test("screenshot ownership cannot leak from one topic section into another", () => {
  const files = parsePackTokens([
    { scope: "start" }, { heading: "missing.mp4" }, { scope: "end" },
    { scope: "start" }, { heading: "Screenshots" }, { image: "unrelated" }, { scope: "end" },
    { scope: "start" }, { heading: "second.mp4" },
    { scope: "start" }, { heading: "Screenshots" }, { image: "second" }, { scope: "end" }, { scope: "end" },
  ]);
  assert.equal(matchPackFile("missing.mp4", files)?.image, null);
  assert.equal(matchPackFile("second.mp4", files)?.image, "second");
});

test("ambiguous filenames or conflicting topic screenshots use local fallback", () => {
  const files = parsePackTokens([{ text: "same.mp4" }, { image: "one" }, { text: "same.mp4" }, { image: "two" }]);
  assert.equal(matchPackFile("same.mp4", files), undefined);
  const single = files.slice(0, 1);
  assert.equal(matchPackFile("a/same.mp4", single, ["a/same.mp4", "b/same.mp4"]), undefined);
  assert.equal(matchPackFile("same.mp4", single, ["same.mp4", "b/same.mp4"]), undefined);
  const titles = parsePackTokens([{ heading: "same" }, { image: "title" }]);
  assert.equal(matchPackFile("same.mp4", titles, ["same.mp4", "same.mkv"]), undefined);
  assert.equal(matchPackFile("same.mp4", titles)?.image, "title");
});

test("a bare topic file list cannot assign a following screenshot by position", () => {
  const files = parsePackTokens([{ text: "first.mp4" }, { text: "second.mp4" },
    { image: "unknown-owner-one" }, { image: "unknown-owner-two" }]);
  assert.equal(matchPackFile("first.mp4", files)?.image, null);
  assert.equal(matchPackFile("second.mp4", files)?.image, null);
});

test("Screenshots child titles exclusively own their file image mappings", () => {
  const files = parsePackTopicSections([
    { title: "IMG_3858.MP4 • 00:01:06 • 24.08 Mb", imageUrls: ["https://example.test/3858.jpg"], details: "File Name: IMG_3820.MP4" },
    { title: "IMG_3860.MP4 • 00:00:48 • 17.82 Mb", imageUrls: ["https://example.test/3860.jpg"], details: "File Name: IMG_3822.MP4" },
    { title: "IMG_3820.MP4 • 00:00:57 • 21.21 Mb", imageUrls: ["https://example.test/3820.jpg"], details: "File Name: IMG_3860.MP4" },
  ]);
  assert.equal(files.length, 3);
  assert.equal(matchPackFile("IMG_3820.MP4", files)?.image, "https://example.test/3820.jpg");
  assert.equal(matchPackFile("IMG_3858.MP4", files)?.image, "https://example.test/3858.jpg");
  assert.equal(matchPackFile("IMG_3860.MP4", files)?.image, "https://example.test/3860.jpg");
  assert.equal(matchPackFile("IMG_3820.MP4", files)?.duration, "00:00:57");
});

test("topic 3321936 keeps IMG_3955 and IMG_3843 screenshots separate", () => {
  const image3955 = "https://i129.fastpic.org/big/2026/1103/b3/f810fc0915668c1330246220f65ba5b3.jpg";
  const image3843 = "https://i129.fastpic.org/big/2026/1103/3d/8311a159ec02848a4e2f38f59985e13d.jpg";
  const files = parsePackTopicSections([
    { title: "IMG_3955.MP4 • 00:00:07 • 2.70 Mb • 960x1280", imageUrls: [image3955],
      details: "IMG_3955.MP4 • 00&#58;00&#58;07 • 2.70 Mb" },
    { title: "IMG_3843.MP4 • 00:00:39 • 13.89 Mb • 960x1280", imageUrls: [image3843],
      details: "IMG_3843.MP4 • 00&#58;00&#58;39 • 13.89 Mb" },
  ]);
  for (const ordered of [files, [...files].reverse()]) {
    const localNames = ["IMG_3843.MP4", "IMG_3955.MP4"];
    assert.equal(matchPackFile("IMG_3955.MP4", ordered, localNames)?.image, image3955);
    assert.equal(matchPackFile("IMG_3955.MP4", ordered, localNames)?.duration, "00:00:07");
    assert.equal(matchPackFile("IMG_3843.MP4", ordered, localNames)?.image, image3843);
  }
});
