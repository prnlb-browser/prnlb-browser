import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

class Element {
  children: Element[] = [];
  textContent = "";
  value = "";
  hidden = false;
  src = "";
  href = "";
  selectedOptions = [];
  listeners = new Map<string, () => unknown>();
  open = false;
  append(...children: Element[]) { this.children.push(...children); }
  replaceChildren() { this.children = []; }
  addEventListener(event: string, callback: () => unknown) { this.listeners.set(event, callback); }
  async fire(event: string) { await this.listeners.get(event)?.(); }
  showModal() { this.open = true; }
  close() { this.open = false; }
  play() { return Promise.resolve(); }
  pause() {}
  load() {}
  removeAttribute() {}
}

test("sharing browses and searches a pack, plays and downloads children, and returns to the filtered library", async () => {
  const elements = new Map<string, Element>();
  const get = (id: string) => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id)!;
  };
  const player = Object.assign(get("player"), { querySelector: () => get("video") });
  get("sort-by").value = "fileName";
  get("sort-dir").value = "asc";
  get("search").value = "pack";
  const requests: string[] = [];
  const base = "/session/signed-token/";
  const context = vm.createContext({
    location: { pathname: base }, URLSearchParams, setTimeout, clearTimeout,
    document: { getElementById: get, createElement: () => new Element(), querySelector: () => get("filters") },
    fetch: async (url: string) => {
      requests.push(url);
      return { ok: true, status: 200, json: async () => url.endsWith("filters") ? { tags: [], actresses: [] }
        : url.endsWith("/files") ? { files: [
          { id: 20, fileName: "nested/first.mp4", tags: [], hasImage: true },
          { id: 21, fileName: "second.mp4", tags: [{ name: "Favorite" }] },
        ] } : [{ id: 10, kind: "pack", title: "My pack", fileName: "pack" }] };
    },
  });
  vm.runInContext(readFileSync("public/sharing/sharing.js", "utf8"), context);
  await new Promise(resolve => setImmediate(resolve));
  const library = get("library");
  assert.equal(library.children[0].children.at(-1)?.textContent, "Browse files");
  await library.children[0].children.at(-1)!.fire("click");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(get("filters").hidden, true);
  assert.equal(get("pack-browser").hidden, false);
  assert.equal(get("pack-title").textContent, "My pack");
  assert.equal(library.children.length, 2);
  assert.equal(library.children[0].children[0].src, base + "items/10/files/20/image");
  const first = library.children[0];
  await first.children.find(child => child.textContent === "Play")!.fire("click");
  assert.equal(player.open, true);
  assert.equal(get("video").src, base + "items/10/files/20/file");
  assert.equal(first.children.at(-1)?.href, base + "items/10/files/20/file?download=1");
  get("pack-search").value = "favorite";
  await get("pack-search").fire("input");
  assert.equal(library.children.length, 1);
  assert.equal(library.children[0].children[0].textContent, "second.mp4");
  await get("back-library").fire("click");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(get("filters").hidden, false);
  assert.equal(get("pack-browser").hidden, true);
  assert.match(requests.at(-1)!, /library\?q=pack&sortBy=fileName&sortDir=asc$/);
  assert.equal(library.children[0].children.at(-1)?.textContent, "Browse files");
});
