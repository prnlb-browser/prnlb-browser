import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { getDefaultConfig } from "../src/config/store.js";
import { TorrentActions, normalizeTorrentAction } from "../src/core/torrent-action.js";
import { trackerUrl, validateTorrent } from "../src/core/scraping/torrent.js";
import { runScript } from "../src/core/script-process.js";
import type { AppContext } from "../src/core/server/context.js";

const torrent = Buffer.from("d4:infod4:name4:testee");
const input = { torrentUrl: "https://pornolab.net/forum/dl.php?t=123", topicUrl: "https://pornolab.net/forum/viewtopic.php?t=123", title: "Title $() `quoted`" };
async function waitUntil(check: () => boolean, timeout = 5000) {
  const end = Date.now() + timeout;
  while (!check()) { if (Date.now() > end) throw new Error("Timed out"); await delay(10); }
}
function fixture(folder: string) {
  const config = getDefaultConfig();
  config.downloadedFolder = folder;
  config.torrentAction = { enabled: true, script: "echo test", refreshAfterSuccess: true };
  const app = { loadConfig: () => config } as AppContext;
  return { app, config };
}

test("torrent validation rejects login HTML, invalid bencode and unsafe tracker URLs", () => {
  validateTorrent(torrent);
  for (const value of ["<html>login</html>", "d4:info4:texte", "d4:infode", "d4:infodeeextra", "de", "d4:infod1:x999:bad"])
    assert.throws(() => validateTorrent(Buffer.from(value)));
  for (const url of ["http://pornolab.net/forum/dl.php?t=1", "https://example.org/forum/dl.php?t=1", "file:///tmp/test", "https://pornolab.net:999/forum/dl.php?t=1", "https://pornolab.net/forum/dl.php?t=x"])
    assert.throws(() => trackerUrl(url, "torrent"));
  assert.equal(trackerUrl("dl.php?t=123&ignored=1", "torrent"), input.torrentUrl);
  assert.throws(() => normalizeTorrentAction({ enabled: true, script: " ", refreshAfterSuccess: false }));
  assert.deepEqual(normalizeTorrentAction(undefined), { enabled: false, script: "", refreshAfterSuccess: false });
});

test("tasks capture settings, expose paths safely, stream output, refresh once and clean temporary files", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "prnlb task spaces "));
  const { app, config } = fixture(folder);
  const originalScript = config.torrentAction!.script;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let temporary = "";
  let refreshes = 0;
  const manager = new TorrentActions(app, {
    download: async () => { await gate; return torrent; },
    execute: async (script, env, cwd, _signal, output) => {
      temporary = cwd;
      assert.equal(env.DOWNLOADED_FOLDER, folder);
      assert.equal(env.TOPIC_TITLE, input.title);
      assert.equal(env.TOPIC_URL, input.topicUrl);
      assert.deepEqual(await readFile(env.TORRENT_FILE!), torrent);
      assert.ok((await readFile(script, "utf8")).endsWith(originalScript));
      output("hello\n"); output("[stderr] diagnostic\n");
      return 0;
    },
    refresh: async (_app, folderPath, clean) => { assert.equal(folderPath, folder); assert.equal(clean, false); refreshes++; },
  });
  try {
    const task = manager.start(input);
    assert.equal(task.stage, "downloading");
    assert.equal(manager.start(input).id, task.id, "same-topic duplicate is suppressed");
    assert.equal(manager.dismiss(task.id), false);
    config.torrentAction!.script = "different";
    config.downloadedFolder = "/different";
    release();
    await waitUntil(() => !!manager.list()[0]!.finishedAt);
    const done = manager.list()[0]!;
    assert.equal(done.stage, "completed");
    assert.equal(done.exitCode, 0);
    assert.match(done.output, /hello\n\[stderr\] diagnostic/);
    assert.equal(refreshes, 1);
    await assert.rejects(stat(temporary), { code: "ENOENT" });
    assert.equal(manager.dismiss(task.id), true);
    assert.equal(manager.list().length, 0);
  } finally { await manager.close(); await rm(folder, { recursive: true, force: true }); }
});

test("script failures skip refresh; refresh failures retain a successful script exit", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "prnlb-task-fail-"));
  const { app } = fixture(folder);
  for (const code of [7, 0]) {
    let refreshes = 0;
    const manager = new TorrentActions(app, { download: async () => torrent, execute: async () => code,
      refresh: async () => { refreshes++; throw new Error("scan failed"); } });
    try {
      manager.start(input);
      await waitUntil(() => !!manager.list()[0]!.finishedAt);
      const task = manager.list()[0]!;
      assert.equal(task.stage, "failed");
      assert.equal(task.exitCode, code);
      assert.equal(refreshes, code === 0 ? 1 : 0);
      assert.match(task.error!, code === 0 ? /Script succeeded; refresh failed: scan failed/ : /exit code 7/);
    } finally { await manager.close(); }
  }
  await rm(folder, { recursive: true, force: true });
});

test("cancel during torrent download skips execution, and disabling or invalid input starts nothing", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "prnlb-task-cancel-"));
  const { app, config } = fixture(folder);
  let executions = 0;
  const manager = new TorrentActions(app, {
    download: async (_url, _config, signal) => { await delay(10000, undefined, { signal }); return torrent; },
    execute: async () => { executions++; return 0; }, refresh: async () => assert.fail("refresh must not run"),
  });
  try {
    assert.throws(() => manager.start({ ...input, topicUrl: "viewtopic.php?t=999" }), /do not match/);
    config.torrentAction!.enabled = false;
    assert.throws(() => manager.start(input), /disabled/);
    config.torrentAction!.enabled = true;
    const task = manager.start(input);
    assert.equal(manager.cancel(task.id), true);
    await waitUntil(() => !!manager.list()[0]!.finishedAt);
    assert.equal(manager.list()[0]!.stage, "cancelled");
    assert.equal(executions, 0);
  } finally { await manager.close(); await rm(folder, { recursive: true, force: true }); }
});

test("real scripts receive quoted paths and cancellation terminates the process tree", { skip: process.platform === "win32" }, async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "prnlb process spaces "));
  const file = path.join(folder, "script.sh");
  const marker = path.join(folder, "child-finished");
  try {
    await writeFile(file, 'printf "%s\\n" "$TORRENT_FILE" "$TOPIC_TITLE"\nprintf error >&2\nexit 3\n');
    let output = "";
    const env = { ...process.env, TORRENT_FILE: path.join(folder, "a ' torrent"), TOPIC_TITLE: input.title };
    assert.equal(await runScript(file, env, folder, new AbortController().signal, (text) => { output += text; }), 3);
    assert.ok(output.includes(env.TORRENT_FILE));
    assert.ok(output.includes(input.title));
    assert.match(output, /\[stderr\] error/);
    await writeFile(file, '(sleep 1; touch "$MARKER") &\nprintf ready\\n\nwait\n');
    const controller = new AbortController();
    const running = runScript(file, { ...process.env, MARKER: marker }, folder, controller.signal, () => controller.abort());
    await running;
    await delay(1200);
    await assert.rejects(stat(marker), { code: "ENOENT" });
  } finally { await rm(folder, { recursive: true, force: true }); }
});

// Exercise the real asynchronous process runner together with the task lifecycle.
test("closing task manager cancels a running script, skips refresh and cleans files", { skip: process.platform === "win32" }, async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "prnlb-task-close-"));
  const { app, config } = fixture(folder);
  config.torrentAction!.script = "printf ready; sleep 30";
  let temporary = "";
  const manager = new TorrentActions(app, { download: async () => torrent,
    execute: (file, env, cwd, signal, output) => { temporary = cwd; return runScript(file, env, cwd, signal, output); },
    refresh: async () => assert.fail("refresh must not run"),
  });
  try {
    manager.start(input);
    await waitUntil(() => manager.list()[0]!.output.includes("ready"));
    await manager.close();
    assert.equal(manager.list()[0]!.stage, "cancelled");
    await assert.rejects(stat(temporary), { code: "ENOENT" });
  } finally { await manager.close(); await rm(folder, { recursive: true, force: true }); }
});

test("script completion does not wait for inherited pipes held by background processes", { skip: process.platform === "win32" }, async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "prnlb-background-"));
  const script = path.join(folder, "action.sh");
  const pidFile = path.join(folder, "background.pid");
  try {
    await writeFile(script, 'sleep 10 &\necho $! > "$PID_FILE"\nprintf submitted\n');
    let output = "";
    const started = Date.now();
    assert.equal(await runScript(script, { ...process.env, PID_FILE: pidFile }, folder, new AbortController().signal,
      (text) => { output += text; }), 0);
    assert.ok(Date.now() - started < 2000, "shell exit must finish task without waiting for background process");
    assert.match(output, /submitted/);
  } finally {
    try { process.kill(Number(await readFile(pidFile, "utf8")), "SIGKILL"); } catch {}
    await rm(folder, { recursive: true, force: true });
  }
});

test("automatic refresh publishes incremental scan progress without unfiltered item payloads", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "prnlb-refresh-progress-"));
  const { app } = fixture(folder);
  const manager = new TorrentActions(app, { download: async () => torrent, execute: async () => 0,
    refresh: async (_app, scanned, clean, emit) => {
      assert.equal(scanned, folder); assert.equal(clean, false);
      emit({ phase: "scan", message: "Found 1 new video file" });
      emit({ phase: "processing", message: "Searching", current: 1, total: 1 });
      emit({ phase: "done", message: "Refresh complete", items: [{ filePath: "private item payload" }] });
    },
  });
  try {
    manager.start(input);
    await waitUntil(() => !!manager.list()[0]!.finishedAt);
    const task = manager.list()[0]!;
    assert.equal(task.stage, "completed");
    assert.equal(task.downloadedRefresh!.folderPath, folder);
    assert.ok(task.downloadedRefresh!.finishedAt);
    assert.deepEqual(task.downloadedRefresh!.events.map((event) => event.phase), ["scan", "processing", "done"]);
    assert.deepEqual(task.downloadedRefresh!.events.map((event) => event.sequence), [1, 2, 3]);
    assert.equal(task.downloadedRefresh!.events[1]!.current, 1);
    assert.ok(!JSON.stringify(task.downloadedRefresh).includes("private item payload"));
  } finally { await manager.close(); await rm(folder, { recursive: true, force: true }); }
});
