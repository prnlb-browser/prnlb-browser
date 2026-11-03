import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";
import { hideDuplicateQualities } from "../src/core/duplicate-hiding.js";
import type { TopicData } from "../src/core/types.js";

function topic(quality: string, duration: string | null = "00:10:00", title = "Example"): TopicData {
  return { title: `${title} [${quality}]`, topicUrl: `https://example.com/${title}/${quality}`,
    duration, hidden: 0, postImage: null, starring: null, productionDate: null,
    size: null, torrentUrl: null, sourceForum: null };
}

function setup(topics: TopicData[]) {
  const cards = topics.map((item, idx) => ({
    dataset: { url: item.topicUrl, idx: String(idx) }, hidden: false,
    // Existing images must not prevent loading missing durations.
    querySelector: (selector: string) => selector === ".result-thumb" ? {} : null,
  }));
  const container = { querySelectorAll: () => cards, addEventListener() {} };
  const statuses: number[] = [];
  const requested: string[] = [];
  const context = vm.createContext({
    config: { duplicateHiding: { enabled: true, preferredQuality: "1080p" } },
    document: { getElementById: (id: string) => id === "search-results-container" ? container : { addEventListener() {} } },
    TextDecoder,
    t: (_text: string, values: { count: number }) => values.count,
    showStatus: (_el: unknown, count: number) => statuses.push(count),
    fetch: async (url: string) => {
      requested.push(url);
      let sent = false;
      return { ok: true, body: { getReader: () => ({ read: async () => {
        if (sent) return { done: true };
        sent = true;
        return { done: false, value: new TextEncoder().encode('data: {"phase":"results","data":{"duration":"00:10:00"}}\n\n') };
      } }) } };
    },
  });
  const renderer = readFileSync("public/app.js", "utf8");
  const helper = renderer.split("// Source: src/core/duplicate-hiding.ts\n")[1]
    .split("// Source: src/search/client.js")[0];
  vm.runInContext(helper, context);
  vm.runInContext(readFileSync("src/search/client.js", "utf8"), context);
  context.topics = topics;
  vm.runInContext("lastSearchResults = topics", context);
  return { context, cards, statuses, requested, apply: () => vm.runInContext("applySearchDuplicateHiding()", context) };
}

test("Search uses the saved quality and can restore hidden cards when settings change", () => {
  const topics = [topic("720p"), topic("1080p"), topic("2160p"), topic("720p", "00:10:03")];
  topics[3].topicUrl += "/different-duration";
  const state = setup(topics);
  state.apply();
  assert.deepEqual(state.cards.map((card) => card.hidden), [true, false, true, false]);
  assert.equal(state.statuses.at(-1), 2);
  vm.runInContext('config.duplicateHiding.preferredQuality = "2160p"', state.context);
  state.apply();
  assert.deepEqual(state.cards.map((card) => card.hidden), [true, true, false, false]);
  vm.runInContext("config.duplicateHiding.enabled = false", state.context);
  state.apply();
  assert.ok(state.cards.every((card) => !card.hidden));
  assert.equal(state.statuses.at(-1), 4);
  assert.ok(topics.every((item) => item.hidden === 0), "display filtering must not mutate topics added to Results");
});

test("Search applies matching after background duration loading, even with existing images", async () => {
  const state = setup([topic("720p", null), topic("1080p", null)]);
  state.apply();
  assert.ok(state.cards.every((card) => !card.hidden));
  await vm.runInContext("loadSearchDetails()", state.context);
  assert.equal(state.requested.length, 2);
  assert.deepEqual(state.cards.map((card) => card.hidden), [true, false]);
  assert.equal(state.statuses.at(-1), 1);
});

test("duplicate matching preserves the Crawl title and one-second duration rules", () => {
  const topics = [topic("1080p"), topic("720p", "00:10:01"), topic("2160p", "00:10:02"),
    topic("720p", "00:10:00", "Different"), topic("unknown"), topic("720p", null)];
  assert.deepEqual(hideDuplicateQualities(topics, "1080p").map((item) => item.hidden), [0, 1, 1, 0, 0, 0]);
});

test("generated renderer remains valid as one classic script", () => {
  new vm.Script(readFileSync("public/app.js", "utf8"));
});
