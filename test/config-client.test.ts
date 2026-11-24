import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";
import { getDefaultConfig } from "../src/config/store.js";
import type { Config } from "../src/core/types.js";

function setup() {
  const elements = new Map<string, { checked: boolean; value: string; hidden: boolean; disabled: boolean; textContent: string; innerHTML: string; style: object; addEventListener: (event: string, callback: () => Promise<void>) => void; handlers: Record<string, () => Promise<void>> }>();
  function element(id: string) {
    if (!elements.has(id)) {
      const handlers: Record<string, () => Promise<void>> = {};
      elements.set(id, { checked: true, value: "", hidden: false, disabled: false, textContent: "", innerHTML: "", style: {}, handlers,
        addEventListener(event, callback) { handlers[event] = callback; } });
    }
    return elements.get(id)!;
  }
  const state = { saved: getDefaultConfig(), saveOk: true };
  const requests: { url: string; method: string; body?: Config }[] = [];
  const statuses: { text: string; error: boolean }[] = [];
  const context = vm.createContext({
    config: structuredClone(state.saved), isRunning: false, URL,
    lastSearchResults: [], applySearchDuplicateHiding: () => {},
    window: { location: { origin: "http://localhost:54526" } },
    document: { getElementById: element },
    t: (text: string) => text,
    showStatus: (_element: unknown, text: string, error: boolean) => statuses.push({ text, error }),
    fetch: async (url: string, options?: { method: string; body?: string }) => {
      const body = options?.body ? JSON.parse(options.body) as Config : undefined;
      requests.push({ url, method: options?.method ?? "GET", body });
      if (body && state.saveOk) state.saved = body;
      return { ok: !body || state.saveOk, json: async () => url === "/api/config" ? structuredClone(state.saved) : {} };
    },
  });
  const configSource = readFileSync("src/config/client.js", "utf8");
  vm.runInContext(configSource.slice(0, configSource.indexOf('btnClearHiddenResults.addEventListener')), context);
  vm.runInContext(readFileSync("src/crawl/client.js", "utf8"), context);
  vm.runInContext("fillForm()", context);
  return { element, requests, state, statuses, context };
}

test("each panel saves only its own fields and preserves settings saved elsewhere", async () => {
  const cases = [
    ["downloaded-deletion", "downloadedDeletion"], ["credentials", "credentials"], ["screen-time", "screenTime"], ["duplicates", "duplicateHiding"],
    ["pack-screenshots", "packScreenshotMatching"], ["torrent", "torrentAction"], ["delay", "delay"], ["cache", "screenshotCache"], ["mcp", "mcp"], ["crawl", "pagesToScan"],
  ];
  for (const [panel, field] of cases) {
    const { element, state } = setup();
    state.saved.downloadedFolder = "/new-folder";
    const before = structuredClone(state.saved);
    element("cfg-torrent-script").value = "echo changed";
    element("cfg-torrent-enabled").checked = true;
    element("cfg-username").value = "new-user";
    element("cfg-screen-time-enabled").checked = false;
    element("cfg-duplicate-hiding-enabled").checked = false;
    element("cfg-delay-min").value = "3000";
    element("cfg-cache-max-size").value = "400";
    element("cfg-mcp-enabled").checked = true;
    element("cfg-pack-screenshot-matching").value = "ocr";
    element("cfg-pages").value = "5";
    element("cfg-downloaded-deletion").value = "permanent";
    if (panel === "screen-time" || panel === "mcp") {
      await element(panel === "screen-time" ? "cfg-screen-time-enabled" : "cfg-mcp-enabled").handlers.change();
    } else if (panel === "crawl") {
      await element("btn-start").handlers.click();
    } else {
      await element(`btn-save-${panel}`).handlers.click();
    }
    assert.notDeepEqual(state.saved[field as keyof Config], before[field as keyof Config], panel);
    for (const key of Object.keys(before) as (keyof Config)[]) {
      if (key !== field) assert.deepEqual(state.saved[key], before[key], `${panel} must preserve ${key}`);
    }
    assert.equal(element("screen-time-indicator").hidden, panel === "screen-time");
  }
});

test("MCP port and endpoint show the dedicated server", () => {
  const { element } = setup();
  assert.equal(element("cfg-mcp-port").value, 3002);
  assert.equal(element("cfg-mcp-endpoint").value, "http://localhost:3002/mcp");
});

test("MCP port changes save automatically and update the endpoint only on success", async () => {
  const { element, state, statuses } = setup();
  element("cfg-mcp-port").value = "4002";
  await element("cfg-mcp-port").handlers.change();
  assert.equal(state.saved.mcp.port, 4002);
  assert.equal(element("cfg-mcp-endpoint").value, "http://localhost:4002/mcp");
  state.saveOk = false;
  element("cfg-mcp-port").value = "4003";
  await element("cfg-mcp-port").handlers.change();
  assert.equal(state.saved.mcp.port, 4002);
  assert.equal(element("cfg-mcp-port").value, 4002);
  assert.equal(element("cfg-mcp-endpoint").value, "http://localhost:4002/mcp");
  assert.equal(element("cfg-mcp-port").disabled, false);
  assert.equal(element("cfg-mcp-enabled").disabled, false);
  assert.equal(statuses.at(-1)?.error, true);
});

test("simultaneous panel saves preserve both changes", async () => {
  const { element, state } = setup();
  element("cfg-username").value = "new-user";
  element("cfg-cache-max-size").value = "400";
  await Promise.all([element("btn-save-credentials").handlers.click(), element("btn-save-cache").handlers.click()]);
  assert.equal(state.saved.credentials.username, "new-user");
  assert.equal(state.saved.screenshotCache.maxSizeMB, 400);
});

test("failed automatic saves restore the toggles and allow retry", async () => {
  for (const [input, field] of [["cfg-screen-time-enabled", "screenTime"], ["cfg-mcp-enabled", "mcp"]] as const) {
    const { element, state, statuses } = setup();
    const previous = state.saved[field].enabled;
    element(input).checked = !previous;
    state.saveOk = false;
    await element(input).handlers.change();
    assert.equal(state.saved[field].enabled, previous);
    assert.equal(element(input).checked, previous);
    assert.equal(element(input).disabled, false);
    assert.equal(element("screen-time-indicator").hidden, false);
    assert.equal(statuses.at(-1)?.error, true);
    state.saveOk = true;
    element(input).checked = !previous;
    await element(input).handlers.change();
    assert.equal(state.saved[field].enabled, !previous);
    assert.equal(element("screen-time-indicator").hidden, field === "screenTime");
  }
});

test("Start Crawl saves current crawl settings before starting and preserves other panels", async () => {
  const { element, requests, state, context } = setup();
  element("cfg-pages").value = "5";
  element("cfg-username").value = "unsaved-user";
  state.saved.downloadedFolder = "/new-folder";
  vm.runInContext('config.forums = [{ label: "Updated forum", url: "https://example.com/forum" }]', context);
  await element("btn-start").handlers.click();
  assert.deepEqual(requests.map(({ url, method }) => [url, method]), [
    ["/api/config", "GET"], ["/api/config", "PUT"], ["/api/crawl", "POST"],
  ]);
  assert.equal(state.saved.credentials.username, "");
  assert.equal(state.saved.downloadedFolder, "/new-folder");
  assert.equal(state.saved.pagesToScan, 5);
  assert.deepEqual(state.saved.forums, [{ label: "Updated forum", url: "https://example.com/forum" }]);
  assert.equal(element("btn-start").disabled, true);
});

test("Start Crawl does not start when saving fails and allows retry", async () => {
  const { element, requests, state } = setup();
  element("cfg-pages").value = "5";
  state.saveOk = false;
  await element("btn-start").handlers.click();
  assert.equal(requests.some(({ url }) => url === "/api/crawl"), false);
  assert.match(element("progress-log").textContent, /Save failed/);
  assert.equal(element("btn-start").disabled, false);
  state.saveOk = true;
  await element("btn-start").handlers.click();
  assert.equal(state.saved.pagesToScan, 5);
  assert.equal(requests.at(-1)?.url, "/api/crawl");
});

test("changing language stores the choice and reloads the app", () => {
  const handlers = new Map<string, () => void>();
  const stored: string[][] = [];
  let reloads = 0;
  const picker = { value: "", addEventListener: (event: string, callback: () => void) => handlers.set(`picker:${event}`, callback) };
  const context = vm.createContext({
    getLocale: () => "en",
    document: { getElementById: (id: string) => id === "cfg-language" ? picker : {
      addEventListener: (event: string, callback: () => void) => handlers.set(`save:${event}`, callback),
    } },
    window: { localStorage: { setItem: (...args: string[]) => stored.push(args) }, location: { reload: () => reloads++ } },
  });
  const source = readFileSync("src/core/ui/i18n.js", "utf8");
  vm.runInContext(source.slice(source.indexOf("function setupLocalePicker()"), source.indexOf("\napplyTranslations();")), context);
  vm.runInContext("setupLocalePicker()", context);
  picker.value = "ru";
  assert.equal(handlers.has("save:click"), false);
  assert.equal(stored.length, 0);
  handlers.get("picker:change")!();
  assert.deepEqual(stored, [["prnlb-locale", "ru"]]);
  assert.equal(reloads, 1);
});


test("saving duplicate settings refreshes the current Search results with the saved quality", async () => {
  const { context, element } = setup();
  let refreshes = 0;
  context.lastSearchResults = [{}];
  context.applySearchDuplicateHiding = () => { refreshes++; };
  element("cfg-duplicate-hiding-enabled").checked = false;
  element("cfg-duplicate-hiding-quality").value = "2160p";
  await element("btn-save-duplicates").handlers.click();
  assert.equal(refreshes, 1);
  assert.equal(context.config.duplicateHiding.enabled, false);
  assert.equal(context.config.duplicateHiding.preferredQuality, "2160p");
});

function setupGroupedToggle() {
  const state = setup();
  const errors: string[] = [];
  const source = readFileSync("src/actresses/client.js", "utf8");
  state.context.renderActressTiles = () => {};
  state.context.populateActressFilterOptions = () => {};
  state.context.alert = (message: string) => errors.push(message);
  vm.runInContext(`
    const actressGroupedToggle = document.getElementById("actress-grouped-toggle");
    let actressGroupedView = false;
  `, state.context);
  vm.runInContext(source.slice(source.indexOf('actressGroupedToggle.addEventListener("change"'),
    source.indexOf('actressContainer.addEventListener("click"')), state.context);
  return { ...state, errors };
}

test("Grouped toggle persists both values and preserves simultaneous config saves", async () => {
  const { element, state, context } = setupGroupedToggle();
  state.saved.downloadedFolder = "/latest-folder";
  element("actress-grouped-toggle").checked = true;
  element("cfg-username").value = "saved-user";
  await Promise.all([
    element("actress-grouped-toggle").handlers.change(),
    element("btn-save-credentials").handlers.click(),
  ]);
  assert.equal(state.saved.actressGrouped, true);
  assert.equal(context.config.actressGrouped, true);
  assert.equal(state.saved.credentials.username, "saved-user");
  assert.equal(state.saved.downloadedFolder, "/latest-folder");
  element("actress-grouped-toggle").checked = false;
  await element("actress-grouped-toggle").handlers.change();
  assert.equal(state.saved.actressGrouped, false);
  assert.equal(element("actress-grouped-toggle").disabled, false);
});

test("Grouped toggle restores its previous value when saving fails", async () => {
  const { element, state, context, errors } = setupGroupedToggle();
  state.saveOk = false;
  element("actress-grouped-toggle").checked = true;
  await element("actress-grouped-toggle").handlers.change();
  assert.equal(state.saved.actressGrouped, false);
  assert.equal(element("actress-grouped-toggle").checked, false);
  assert.equal(element("actress-grouped-toggle").disabled, false);
  assert.equal(vm.runInContext("actressGroupedView", context), false);
  assert.deepEqual(errors, ["Save failed"]);
});


function setupActressSort() {
  const state = setup();
  const errors: string[] = [];
  state.context.renderActressTiles = () => {};
  state.context.alert = (message: string) => errors.push(message);
  vm.runInContext(`const actressSortSelect = document.getElementById("actress-sort"); let actressSortMode = "name";`, state.context);
  const source = readFileSync("src/actresses/client.js", "utf8");
  vm.runInContext(source.slice(source.indexOf('actressSortSelect.addEventListener("change"'),
    source.indexOf('actressGroupedToggle.addEventListener("change"')), state.context);
  return { ...state, errors };
}

test("Actress sorting saves only its preference and rolls back after a failed save", async () => {
  const { element, state, context, errors } = setupActressSort();
  state.saved.downloadedFolder = "/latest-folder";
  element("actress-sort").value = "downloaded";
  await element("actress-sort").handlers.change();
  assert.equal(state.saved.actressSort, "downloaded");
  assert.equal(state.saved.downloadedFolder, "/latest-folder");
  assert.equal(context.config.actressSort, "downloaded");
  state.saveOk = false;
  element("actress-sort").value = "results";
  await element("actress-sort").handlers.change();
  assert.equal(element("actress-sort").value, "downloaded");
  assert.equal(vm.runInContext("actressSortMode", context), "downloaded");
  assert.equal(element("actress-sort").disabled, false);
  assert.deepEqual(errors, ["Save failed"]);
});
