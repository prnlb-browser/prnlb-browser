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

test("Search hides the reported 480p variant when the matching 1080p result is available", () => {
  const title = "[LegalPorno.com / PissVids.com] Stacy Bloom & Kira Viburn - Pee Between Girls, Stacy Bloom & Kira Viburn, 2on2, Fisting, ATOGM, DAP Gapes, ButtRose, Pee Drink, Squirt, Creampie GIO2443 (2023-04-14) [2023, anal, anal creampie, ass fisting, ass to mouth, blowjob, cum swallowing, cum swap, deep throat, double anal (DAP), face fucking, gapes, piss, piss drinking, prolapse, slapping, small tits, squirting, 480p, SiteRip]";
  const low = { ...topic("480p"), title, topicUrl: "https://pornolab.net/forum/viewtopic.php?t=2973644" };
  const preferred = { ...topic("1080p"), title: title.replace("480p", "1080p"), topicUrl: "https://pornolab.net/forum/viewtopic.php?t=2973536" };
  const state = setup([low, preferred]);
  state.apply();
  assert.deepEqual(state.cards.map((card) => card.hidden), [true, false]);
  assert.equal(state.statuses.at(-1), 1);
  assert.deepEqual(hideDuplicateQualities([low, preferred], "1080p").map((item) => item.hidden), [1, 0]);
  assert.equal(hideDuplicateQualities([low], "1080p")[0].hidden, 0, "keep a standalone 480p result");
  vm.runInContext("config.duplicateHiding.enabled = false", state.context);
  state.apply();
  assert.ok(state.cards.every((card) => !card.hidden));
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

test("Search matches the reported Vixen compilation despite different genre tags and punctuation", () => {
  const cast = "Mia Melano, Stacy Cruz, Naomi Swann, Kenna James, Scarlett Bloom, Kira Noir, Avi Love, Savannah Sixx, Nia Nacci, Honey Gold";
  // Durations are supplied by background detail loading, not the tracker titles.
  const high = { ...topic("2160p"), topicUrl: "https://pornolab.net/forum/viewtopic.php?t=2691682",
    title: `[Vixen.com] ${cast} - Teamwork compilation [2020-05-31, Blowjob, Oral Sex, Threesome, MFF, IR, 2160p]` };
  const preferred = { ...topic("1080p"), topicUrl: "https://pornolab.net/forum/viewtopic.php?t=2657321",
    title: `[Vixen.com] ${cast} (Teamwork Compilation) [2020-05-31, Oral Sex, Threesome, MFF, Interracial, 1080p]` };
  const state = setup([high, preferred]);
  state.apply();
  assert.deepEqual(state.cards.map((card) => card.hidden), [true, false]);
  assert.equal(state.statuses.at(-1), 1);
  assert.deepEqual(hideDuplicateQualities([high, preferred], "2160p").map((item) => item.hidden), [0, 1]);

  for (const changed of [
    { ...high, title: high.title.replace("2020-05-31", "2020-06-01") },
    { ...high, title: high.title.replace("Teamwork compilation", "Teamwork compilation 2") },
    { ...high, title: high.title.replace("Vixen.com", "Other.com") },
    { ...high, title: high.title.replace("Mia Melano", "Other Performer") },
    { ...high, duration: "00:10:03" },
    { ...high, duration: null },
  ]) {
    assert.deepEqual(hideDuplicateQualities([changed, preferred], "1080p").map((item) => item.hidden), [0, 0]);
  }
});

test("Search matches minute-only and hour-prefixed durations across quality variants", () => {
  const topics = [topic("1080p", "16:50"), topic("2160p", "00:16:51"),
    topic("720p", "16:49"), topic("720p", "00:16:53")];
  topics[3].topicUrl += "/different-duration";
  const state = setup(topics);
  state.apply();
  assert.deepEqual(state.cards.map((card) => card.hidden), [false, true, true, false]);
  assert.equal(state.statuses.at(-1), 2);
});

test("Search matches both reported Graduation uploads against the dated 1080p title", () => {
  const lowTitle = "[Vixen.com]Scarlett Bloom & Kira Noir(Graduation)[2020, Gonzo Hardcore All Sex 480p]";
  const highTitle = "[Vixen.com] Scarlett Bloom & Kira Noir - Graduation (03-02-2020) [BGG, Blowjob, All sex, Small Tits, Beautiful, Cumshot, Cum in Pussy, Doggystyle, 1080p]";
  const topics = [
    { ...topic("480p"), title: lowTitle, topicUrl: "https://pornolab.net/forum/viewtopic.php?t=2615714" },
    { ...topic("480p"), title: lowTitle, topicUrl: "https://pornolab.net/forum/viewtopic.php?t=2615713" },
    { ...topic("1080p"), title: highTitle, topicUrl: "https://pornolab.net/forum/viewtopic.php?t=2615449" },
  ];
  const state = setup(topics);
  state.apply();
  assert.deepEqual(state.cards.map((card) => card.hidden), [true, true, false]);
  assert.equal(state.statuses.at(-1), 1);
  for (const changed of [
    { ...topics[0], title: lowTitle.replace("2020", "2019") },
    { ...topics[0], title: lowTitle.replace("Graduation", "Graduation 2") },
    { ...topics[0], duration: "00:10:05" },
    { ...topics[0], duration: null },
    { ...topics[0], title: lowTitle.replace("2020", "2020-02-04") },
  ]) {
    assert.deepEqual(hideDuplicateQualities([changed, topics[2]], "1080p").map((item) => item.hidden), [0, 0]);
  }
  assert.deepEqual(hideDuplicateQualities([
    { ...topics[0], title: lowTitle.replace("2020", "2020-02-03") }, topics[2],
  ], "1080p").map((item) => item.hidden), [1, 0]);
});

test("duplicate matching normalizes durations longer than an hour without matching invalid times", () => {
  const topics = [topic("1080p", "01:30:00"), topic("720p", "90:00"),
    topic("2160p", "01:30:01"), topic("720p", "01:90:00"), topic("720p", "90:60")];
  assert.deepEqual(hideDuplicateQualities(topics, "1080p").map((item) => item.hidden), [0, 1, 1, 0, 0]);
});

test("duplicate matching preserves the Crawl title and one-second duration rules", () => {
  const topics = [topic("1080p"), topic("720p", "00:10:01"), topic("2160p", "00:10:02"),
    topic("720p", "00:10:00", "Different"), topic("unknown"), topic("720p", null)];
  assert.deepEqual(hideDuplicateQualities(topics, "1080p").map((item) => item.hidden), [0, 1, 1, 0, 0, 0]);
});

test("generated renderer remains valid as one classic script", () => {
  new vm.Script(readFileSync("public/app.js", "utf8"));
});
