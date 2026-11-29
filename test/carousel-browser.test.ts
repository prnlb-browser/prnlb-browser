import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { launchChromium } from "../src/core/browser.js";

// Real modal markup/CSS and feature actions, with a small deterministic list.
test("screen preview navigates visible items, resets images, and runs Search/Results/Downloaded actions", async () => {
  const browser = await launchChromium({ headless: true });
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let additions = 0;
    let failAddition = false;
    await page.route("http://preview.test/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/results") {
        additions++;
        if (failAddition) return route.fulfill({ status: 500, json: { error: "Try again" } });
        return route.fulfill({ json: { inserted: true } });
      }
      if (url.pathname === "/api/topic/images") {
        const topicUrl = route.request().postDataJSON().topicUrl;
        const images = [1, 2].map((id) => ({ originalUrl: `${topicUrl}/${id}`, resolvedUrl: `${topicUrl}/${id}` }));
        return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ phase: "done", images })}\n\n` });
      }
      if (url.pathname !== "/") return route.fulfill({ status: 404, body: "" });
      const html = readFileSync("public/index.html", "utf8").replace(/<script[^>]*src=[^>]*><\/script>/g, "");
      return route.fulfill({ contentType: "text/html", body: html });
    });
    await page.goto("http://preview.test/");
    await page.addStyleTag({ content: readFileSync("public/style.css", "utf8") });
    const searchSource = readFileSync("src/search/client.js", "utf8");
    const downloadedSource = readFileSync("src/downloaded/client.js", "utf8");
    const resultsSource = readFileSync("src/results/client.js", "utf8");
    await page.addScriptTag({ content: `
      const t = text => text;
      const hiddenSet = new Set();
      const filterHidden = { value: "exclude" };
      let reloads = 0;
      async function loadResults() { reloads++; if (hiddenSet.has("first")) document.querySelector("#fixture .result-card")?.remove(); }
      async function toggleHidden(url) { if (hiddenSet.has(url)) hiddenSet.delete(url); else hiddenSet.add(url); return hiddenSet.has(url); }
      const lastSearchResults = ["first", "duplicate", "last"].map(topicUrl => ({ topicUrl, title: topicUrl }));
      const downloadedItems = [{ filePath: "/video.mp4" }, { filePath: "/pack", kind: "pack" }];
      const playedPaths = [];
      const openedPacks = [];
      const isElectron = () => true;
      window.electronAPI = { openPath: async path => { playedPaths.push(path); } };
      async function openDownloadedPack(item) { openedPacks.push(item.filePath); }
      ${downloadedSource.slice(downloadedSource.indexOf("async function playDownloadedCard("), downloadedSource.indexOf("// Event delegation for downloaded items"))}
      const fixture = document.createElement("div"); fixture.id = "fixture";
      fixture.innerHTML = lastSearchResults.map((item, index) => '<div class="result-card" data-idx="' + index + '" data-url="' + item.topicUrl + '" data-title="' + item.title + '"' + (index === 1 ? ' hidden' : '') + '><button data-action="add">➕ Add</button><button data-action="toggle-hide">🙈 Hide</button></div>').join("");
      document.body.append(fixture);
      ${searchSource.slice(searchSource.indexOf("async function addSearchTopic("), searchSource.indexOf("// Add button handler"))}
      ${resultsSource.slice(resultsSource.indexOf("async function toggleResultCardHidden("), resultsSource.indexOf("// Event delegation for hide buttons"))}
      ${readFileSync("src/core/ui/carousel.js", "utf8")}
      openCardImageCarousel(fixture.firstElementChild, fixture, searchCarouselAction);
    ` });
    const counter = page.locator("#carousel-counter");
    await counter.filter({ hasText: "1 / 2" }).waitFor();
    assert.equal(await page.locator("#carousel-item-prev").isDisabled(), true);
    await page.locator("#carousel-next").click();
    assert.equal(await counter.textContent(), "2 / 2");
    await page.locator("#carousel-item-action").click();
    await page.waitForFunction(() => document.getElementById("carousel-item-action")?.textContent === "✓");
    assert.equal(additions, 1);
    assert.equal(await page.locator("#carousel-item-action").isDisabled(), true);
    await page.locator("#carousel-item-next").click();
    await page.waitForFunction(() => document.getElementById("modal-title")?.textContent === "📷 last");
    await counter.filter({ hasText: "1 / 2" }).waitFor();
    assert.equal(await page.locator("#carousel-item-next").isDisabled(), true);
    assert.equal(await page.locator("#carousel-item-action").textContent(), "+");
    assert.equal(await page.locator(".carousel-thumb").count(), 2);
    failAddition = true;
    await page.locator("#carousel-item-action").click();
    await page.waitForFunction(() => document.getElementById("carousel-resolution-status")?.textContent?.includes("HTTP 500"));
    assert.equal(await page.locator("#carousel-item-action").isEnabled(), true);
    failAddition = false;
    await page.locator("#carousel-item-prev").click();
    assert.equal(await page.locator("#carousel-item-action").isDisabled(), true);
    await page.locator("#carousel-close").click();
    await page.evaluate("openCardImageCarousel(fixture.firstElementChild, fixture, resultCarouselAction)");
    await page.locator("#carousel-item-action").click();
    await page.waitForFunction(() => document.getElementById("carousel-item-action")?.textContent === "👁");
    assert.equal(await page.evaluate("reloads"), 1);
    assert.equal(await page.locator("#image-modal").isVisible(), true);
    await page.locator("#carousel-item-action").click();
    await page.waitForFunction(() => document.getElementById("carousel-item-action")?.textContent === "🙈");
    assert.equal(await page.evaluate("reloads"), 2);
    await page.locator("#carousel-item-next").click();
    assert.equal(await page.locator("#modal-title").textContent(), "📷 last");
    await page.locator("#carousel-close").click();
    await page.evaluate("openCardImageCarousel(fixture.lastElementChild, fixture)");
    assert.equal(await page.locator("#carousel-item-action").isHidden(), true);
    await page.evaluate(`
      fixture.lastElementChild.dataset.filePath = "/video.mp4";
      openCardImageCarousel(fixture.lastElementChild, fixture, downloadedCarouselAction);
    `);
    assert.equal(await page.locator("#carousel-item-action").textContent(), "▶");
    await page.locator("#carousel-item-action").click();
    assert.deepEqual(await page.evaluate("playedPaths"), ["/video.mp4"]);
    assert.equal(await page.locator("#image-modal").isVisible(), true);
    await page.evaluate(`
      fixture.lastElementChild.dataset.filePath = "/pack";
      openCardImageCarousel(fixture.lastElementChild, fixture, downloadedCarouselAction);
    `);
    await page.locator("#carousel-item-action").click();
    assert.deepEqual(await page.evaluate("openedPacks"), ["/pack"]);
    // A cancelled stream may still deliver a queued chunk. It must not mix
    // the previous topic's images into the newly opened item.
    await page.evaluate(async () => {
      const nativeFetch = window.fetch;
      let stream!: ReadableStreamDefaultController;
      window.fetch = async (input, init) => {
        if (JSON.parse(String(init?.body || "{}")).topicUrl === "slow") {
          return new Response(new ReadableStream({ start(controller) { stream = controller; } }));
        }
        return nativeFetch(input, init);
      };
      const stale = eval('openImageCarousel("slow", "Slow")');
      await new Promise((resolve) => setTimeout(resolve, 0));
      await eval('openImageCarousel("fresh", "Fresh")');
      stream.enqueue(new TextEncoder().encode('data: {"phase":"done","images":[{"originalUrl":"stale","resolvedUrl":"stale"}]}\n'));
      stream.close();
      await stale;
      window.fetch = nativeFetch;
    });
    assert.equal(await page.locator("#modal-title").textContent(), "📷 Fresh");
    assert.equal(await page.locator(".carousel-thumb").count(), 2);
    assert.equal(await counter.textContent(), "1 / 2");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
