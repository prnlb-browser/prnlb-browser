import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "node:test";

function localization(locale = "ru") {
  const context = vm.createContext({
    window: { localStorage: { getItem: () => locale } },
    navigator: { language: "en" },
    document: { documentElement: {} },
    Node: { TEXT_NODE: 3 },
  });
  const source = readFileSync("src/core/ui/i18n.js", "utf8");
  vm.runInContext(source.slice(0, source.indexOf("\napplyTranslations();")), context);
  return context;
}

test("screen-time label translates separately from its live timer", () => {
  const html = readFileSync("public/index.html", "utf8");
  assert.match(html, /🕒 <span data-i18n="Screen time today">Screen time today<\/span>: <span id="screen-time-value">00:00:00<\/span>/);
  const context = localization();
  context.label = {
    dataset: { i18n: "Screen time today" },
    textContent: "Screen time today",
    querySelectorAll: () => [],
    getAttribute: () => null,
    matches: () => false,
    childNodes: [],
  };
  vm.runInContext("applyTranslations(label)", context);
  assert.equal(context.label.textContent, "Время в приложении сегодня");
});

test("every label, instruction, tooltip and placeholder in the LAN panel has a Russian translation", () => {
  const context = localization();
  const html = readFileSync("public/index.html", "utf8");
  const panel = html.slice(html.indexOf("<h2>Local network sharing</h2>"), html.indexOf('<div id="sharing-status"'));
  const texts = [...panel.matchAll(/<(?:h2|p|label|button)\b[^>]*>([^<]+)<\//g),
    ...panel.matchAll(/(?:placeholder|title)="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(texts.length >= 12);
  for (const text of texts) {
    context.sourceText = text;
    assert.notEqual(vm.runInContext("t(sourceText)", context), text, text);
  }
  assert.match(panel, /data-i18n-placeholder="Generated when saved"/);
});

test("sharing statuses and errors translate while preserving diagnostic details", () => {
  const context = localization();
  const source = readFileSync("src/downloaded/client.js", "utf8");
  vm.runInContext(source.slice(source.indexOf("function downloadedSharingMessage("), source.indexOf("async function loadDownloadedSharing(")), context);
  assert.equal(vm.runInContext('downloadedSharingMessage("Sharing is running.")', context), "Общий доступ включен.");
  assert.equal(vm.runInContext('downloadedSharingMessage("Sharing is off.")', context), "Общий доступ выключен.");
  assert.equal(vm.runInContext('downloadedSharingMessage("Could not start sharing: EADDRINUSE")', context), "Не удалось включить общий доступ: EADDRINUSE");
  const english = localization("en");
  assert.equal(vm.runInContext('t("Screen time today")', english), "Screen time today");
  assert.equal(vm.runInContext('t("Local network sharing")', english), "Local network sharing");
});
