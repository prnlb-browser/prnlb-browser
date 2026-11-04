import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import vm from "node:vm";
import { findNewVideoFolders } from "../src/downloaded/scanner.js";

test("refresh discovers video folders parent first and excludes existing library folders and packs", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "refresh-folders-"));
  const video = (file: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), "");
  };
  try {
    video("a/b/c/new.mp4"); video("known/old.mp4"); video("known/new/clip.mkv");
    video("pack/child/clip.mp4"); video("root.mp4");
    fs.mkdirSync(path.join(root, "empty"));
    const items = [{ filePath: path.join(root, "known/old.mp4") }, { filePath: path.join(root, "pack"), kind: "pack" }];
    assert.deepEqual(findNewVideoFolders(root, items).map((folder) => folder.relativePath),
      ["a", path.join("a", "b"), path.join("known", "new"), path.join("a", "b", "c")]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

function chooser() {
  const source = fs.readFileSync("src/downloaded/client.js", "utf8");
  const context = vm.createContext({ askDownloadedFolderStrategy: () => { throw new Error("Unexpected prompt"); } });
  vm.runInContext(source.slice(source.indexOf("async function chooseDownloadedRefreshPacks("), source.indexOf("async function scanFolder(")), context);
  return vm.runInContext("chooseDownloadedRefreshPacks", context) as (
    folders: { folderPath: string }[], ask: (folder: { folderPath: string }) => Promise<unknown>
  ) => Promise<string[] | null>;
}
const folders = ["/root/a", "/root/a/b", "/root/a/b/c", "/root/another"].map((folderPath) => ({ folderPath }));

test("separate topics asks about descendants; pack skips descendants without skipping siblings", async () => {
  const asked: string[] = [];
  const packs = await chooser()(folders, async (folder) => {
    asked.push(folder.folderPath);
    return { strategy: folder.folderPath.endsWith("/a") ? "separate" : "pack", remember: false };
  });
  assert.deepEqual(asked, ["/root/a", "/root/a/b", "/root/another"]);
  assert.deepEqual(Array.from(packs!), ["/root/a/b", "/root/another"]);
});

for (const strategy of ["pack", "separate"]) {
  test(`remember ${strategy} only for this refresh`, async () => {
    const choose = chooser();
    let prompts = 0;
    const ask = async () => { prompts++; return { strategy, remember: true }; };
    const packs = await choose(folders, ask);
    assert.equal(prompts, 1);
    assert.deepEqual(Array.from(packs!), strategy === "pack" ? ["/root/a", "/root/another"] : []);
    await choose(folders, ask);
    assert.equal(prompts, 2);
  });
}

test("cancelling a folder prompt cancels the refresh plan", async () => {
  assert.equal(await chooser()(folders, async () => null), null);
});

test("refresh folder discovery route handles missing roots and rejects invalid pack selections", async () => {
  const { startServer } = await import("../src/core/server/index.js");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "refresh-folders-route-"));
  const folder = path.join(root, "videos");
  fs.mkdirSync(path.join(folder, "a/b"), { recursive: true });
  fs.writeFileSync(path.join(folder, "a/b/video.mp4"), "");
  const info = await startServer({ userDataDir: root, port: 0 });
  const post = (endpoint: string, body: object) => fetch(`http://127.0.0.1:${info.port}/api/downloaded/${endpoint}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  try {
    const response = await post("refresh-folders", { folderPath: folder });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).folders.map((entry: { relativePath: string }) => entry.relativePath), ["a", path.join("a", "b")]);
    assert.equal((await post("scan-incremental", { folderPath: folder, packFolders: [root] })).status, 400);
    assert.equal((await post("scan-incremental", { folderPath: folder, packFolders: "bad" })).status, 400);
    fs.rmSync(folder, { recursive: true });
    assert.deepEqual(await (await post("refresh-folders", { folderPath: folder })).json(), { folders: [] });
  } finally {
    await info.app.mcp.close();
    info.server.closeAllConnections();
    await new Promise<void>((resolve) => info.server.close(() => resolve()));
    info.app.getDownloadedStore().close();
    info.app.getUsageStore().close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
