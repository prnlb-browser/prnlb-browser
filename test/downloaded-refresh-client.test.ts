import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function fixture() {
  const source = readFileSync("src/downloaded/client.js", "utf8");
  const element = () => ({ disabled: false, hidden: true, textContent: "", style: { width: "" }, scrollTop: 0, scrollHeight: 100 });
  const ui = { btnSelectFolder: element(), btnAddFile: element(), btnAddPack: element(), btnCancelDownloadedScan: element(), btnRefresh: element(), downloadedProgress: element(),
    downloadedProgressLog: element(), downloadedProgressBar: element(), downloadedStatus: element() };
  const calls = { items: 0, tags: 0, status: "", error: false, requests: 0 };
  const context = vm.createContext({ ...ui, currentFolder: "/videos", isScanning: false,
    downloadedAutomaticScanId: null, downloadedAutomaticProgress: new Map(),
    t: (text: string) => text, showCaptchaModal() {},
    loadDownloadedItems() { calls.items++; }, loadAllKnownTags() { calls.tags++; },
    showStatus(_element: unknown, text: string, error: boolean) { calls.status = text; calls.error = error; },
    fetch() { calls.requests++; throw new Error("Must not start a second scan"); },
  });
  vm.runInContext(source.slice(source.indexOf("function beginDownloadedScan("), source.indexOf("async function scanFolder(")), context);
  return { ui, calls, context,
    begin() { vm.runInContext('beginDownloadedScan("scan-incremental")', context); },
    event(data: object) { context.data = data; vm.runInContext("handleDownloadedScanProgress(data)", context); },
    finish() { vm.runInContext("endDownloadedScan()", context); },
    sync(tasks: object[]) { context.tasks = tasks; vm.runInContext("syncTorrentDownloadedRefreshes(tasks)", context); },
  };
}
const events = [
  { sequence: 1, phase: "sizeRefresh", message: "Removed 1 missing file" },
  { sequence: 2, phase: "scan", message: "Found 2 new files" },
  { sequence: 3, phase: "processing", message: "Searching for new file", current: 1, total: 2 },
  { sequence: 4, phase: "itemDone", message: "Found topic", current: 1, total: 2 },
  { sequence: 5, phase: "done", message: "Refresh complete — 2 new files added" },
];
function task(progress: object[], finished = false) {
  return { id: "task-1", stage: finished ? "completed" : "refreshing", downloadedRefresh: {
    folderPath: "/videos", startedAt: 100, events: progress, finishedAt: finished ? 200 : undefined,
  } };
}

test("automatic refresh uses the same progress, completion and list reload as manual Refresh", () => {
  const manual = fixture();
  manual.begin(); events.forEach((event) => manual.event(event)); manual.finish();
  const automatic = fixture();
  automatic.sync([task(events, true)]);
  assert.equal(automatic.ui.downloadedProgressLog.textContent, manual.ui.downloadedProgressLog.textContent);
  assert.equal(automatic.ui.downloadedProgressBar.style.width, "100%");
  assert.deepEqual(automatic.calls, manual.calls);
  assert.equal(automatic.calls.items, 1);
  assert.equal(automatic.calls.tags, 1);
  assert.equal(automatic.calls.requests, 0, "the server already performed the scan");
  assert.equal(automatic.ui.btnRefresh.disabled, false);
});

test("automatic scan locks the folder controls while running and snapshots do not duplicate progress", () => {
  const view = fixture();
  view.sync([task(events.slice(0, 3))]);
  assert.equal(view.ui.btnSelectFolder.disabled, true);
  assert.equal(view.ui.btnRefresh.disabled, true);
  assert.equal(view.ui.btnAddFile.disabled, true);
  assert.equal(view.ui.btnAddPack.disabled, true);
  assert.equal(view.ui.btnCancelDownloadedScan.hidden, false);
  assert.equal(view.ui.btnCancelDownloadedScan.disabled, false);
  assert.equal(view.ui.downloadedProgressBar.style.width, "50%");
  const before = view.ui.downloadedProgressLog.textContent;
  view.sync([task(events.slice(0, 3))]);
  assert.equal(view.ui.downloadedProgressLog.textContent, before);
  view.sync([task(events, true)]);
  const completed = view.ui.downloadedProgressLog.textContent;
  view.sync([task(events, true)]);
  assert.equal(view.ui.downloadedProgressLog.textContent, completed);
  assert.equal(view.calls.items, 1);
  assert.equal(view.ui.btnSelectFolder.disabled, false);
  assert.equal(view.ui.btnAddFile.disabled, false);
  assert.equal(view.ui.btnAddPack.disabled, false);
  assert.equal(view.ui.btnCancelDownloadedScan.hidden, true);
});

test("automatic refresh errors appear in Downloaded just like manual errors", () => {
  const view = fixture();
  view.sync([task([{ sequence: 1, phase: "error", message: "Refresh failed" }], true)]);
  assert.equal(view.calls.error, true);
  assert.match(view.calls.status, /Refresh failed/);
  assert.equal(view.ui.btnRefresh.disabled, false);
});

test("automatic progress waits until a manual scan releases the controls", () => {
  const view = fixture();
  view.begin();
  view.sync([task(events, true)]);
  assert.equal(view.calls.items, 0);
  view.finish();
  view.sync([task(events, true)]);
  assert.equal(view.calls.items, 1);
});


test("cancelled scans reload partial results and keep Add File disabled without a folder", () => {
  const view = fixture();
  view.context.currentFolder = null;
  view.begin();
  view.event({ phase: "processing", current: 1, total: 4, message: "Searching" });
  view.event({ phase: "cancelled", message: "Cancelled" });
  view.finish();
  assert.equal(view.calls.status, "Cancelled");
  assert.equal(view.calls.error, false);
  assert.equal(view.calls.items, 1);
  assert.equal(view.ui.downloadedProgressBar.style.width, "25%");
  assert.equal(view.ui.btnAddFile.disabled, true);
  assert.equal(view.ui.btnAddPack.disabled, true);
  assert.equal(view.ui.btnRefresh.disabled, true);
  assert.equal(view.ui.btnCancelDownloadedScan.hidden, true);
});
