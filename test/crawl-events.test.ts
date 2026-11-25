import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import vm from "node:vm";
import { startServer } from "../src/core/server/index.js";

// Exercise the composed server: competing /api/events handlers caused this regression.
test("shared SSE delivers crawl progress, replays status, and keeps data notifications", { timeout: 10000 }, async () => {
  const userDataDir = mkdtempSync(path.join(tmpdir(), "prnlb-crawl-events-"));
  const { server, port, app } = await startServer({ port: 0, userDataDir });
  const controller = new AbortController();
  try {
    app.crawl.isRunning = true;
    const login = { phase: "login" as const, message: "Logging in" };
    app.emitCrawlProgress(login);
    const response = await fetch(`http://127.0.0.1:${port}/api/events`, { signal: controller.signal });
    assert.equal(response.headers.get("content-type"), "text/event-stream");
    const reader = response.body!.getReader();
    let buffer = "";
    async function nextEvent() {
      while (!buffer.includes("\n\n")) {
        const { value, done } = await reader.read();
        assert.equal(done, false);
        buffer += new TextDecoder().decode(value);
      }
      const end = buffer.indexOf("\n\n");
      const event = JSON.parse(buffer.slice(0, end).replace(/^data: /, ""));
      buffer = buffer.slice(end + 2);
      return event;
    }
    assert.deepEqual(await nextEvent(), { type: "ready" });
    assert.deepEqual(await nextEvent(), login);
    const detail = { phase: "detail" as const, message: "Topic", current: 1, total: 2 };
    app.emitCrawlProgress(detail);
    app.dataEvents.changed("results");
    const done = { phase: "done" as const, message: "Saved 2 topics" };
    app.emitCrawlProgress(done);
    assert.deepEqual(await nextEvent(), detail);
    assert.deepEqual(await nextEvent(), { type: "data-changed", feature: "results" });
    assert.deepEqual(await nextEvent(), done);
    assert.equal(app.crawl.listeners.size, 1);
    await reader.cancel();
    // Wait for the server-side close event before checking subscription cleanup.
    await new Promise<void>((resolve) => {
      const check = () => app.crawl.listeners.size === 0 ? resolve() : setTimeout(check, 10);
      check();
    });
    app.crawl.isRunning = false;
    const reconnect = await fetch(`http://127.0.0.1:${port}/api/events`, { signal: controller.signal });
    const reconnectReader = reconnect.body!.getReader();
    buffer = "";
    while (!buffer.includes('"phase":"idle"')) {
      buffer += new TextDecoder().decode((await reconnectReader.read()).value);
    }
    assert.ok(buffer.includes(JSON.stringify(done)));
    await reconnectReader.cancel();
  } finally {
    controller.abort();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(userDataDir, { recursive: true, force: true });
  }
});

test("crawl log renders shared events without logging domain notifications or opening extra streams", () => {
  const elements = new Map<string, { textContent: string; hidden: boolean; disabled: boolean; style: { width: string }; scrollTop: number; scrollHeight: number; addEventListener(): void }>();
  for (const id of ["btn-start", "progress-log", "progress-bar-container", "progress-bar"]) {
    elements.set(id, { textContent: id === "progress-log" ? "Waiting..." : "", hidden: true, disabled: true, style: { width: "" }, scrollTop: 0, scrollHeight: 100, addEventListener() {} });
  }
  const streams: { url: string; onmessage?: (message: { data: string }) => void; close(): void }[] = [];
  const captchas: unknown[][] = [];
  class CustomEvent extends Event {
    detail: unknown;
    constructor(type: string, options: { detail: unknown }) { super(type); this.detail = options.detail; }
  }
  const context = vm.createContext({
    document: { getElementById: (id: string) => elements.get(id) },
    window: { addEventListener() {} }, EventTarget, CustomEvent, console,
    EventSource: class {
      constructor(url: string) { streams.push(Object.assign(this, { url })); }
      close() {}
    },
    t: (text: string) => text, isRunning: true,
    showCaptchaModal: (...args: unknown[]) => captchas.push(args),
  });
  vm.runInContext(readFileSync("src/core/ui/data-events.js", "utf8"), context);
  vm.runInContext(readFileSync("src/crawl/client.js", "utf8"), context);
  vm.runInContext("connectSSE()", context);
  assert.equal(streams.length, 1);
  const send = (event: unknown) => streams[0]!.onmessage!({ data: JSON.stringify(event) });
  send({ type: "ready" });
  send({ type: "data-changed", feature: "results" });
  send({ phase: "idle", message: "Ready" });
  assert.equal(elements.get("progress-log")!.textContent, "Waiting...");
  send({ phase: "login", message: "Logging in" });
  send({ phase: "detail", message: "Topic", current: 1, total: 2 });
  assert.equal(elements.get("progress-bar")!.style.width, "50%");
  assert.equal(elements.get("progress-bar-container")!.hidden, false);
  send({ phase: "captchaNeeded", message: "Enter code", captcha: { imageBase64: "image", captchaId: "id" } });
  assert.deepEqual(captchas, [["image", "id"]]);
  send({ phase: "done", message: "Saved 2 topics" });
  assert.equal(elements.get("progress-bar")!.style.width, "100%");
  assert.equal(elements.get("btn-start")!.disabled, false);
  assert.match(elements.get("progress-log")!.textContent, /🔐 Logging in\n🔍 \[1\/2\] Topic/);
  assert.match(elements.get("progress-log")!.textContent, /✅ Saved 2 topics/);
  send({ phase: "error", message: "Connection failed" });
  assert.match(elements.get("progress-log")!.textContent, /❌ Connection failed/);
});
