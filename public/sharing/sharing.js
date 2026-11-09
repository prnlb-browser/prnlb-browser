const sharingBase = location.pathname.match(/^\/session\/[^/]+\//)?.[0] || "/";
const library = document.getElementById("library");
const status = document.getElementById("status");
const search = document.getElementById("search");
const actressFilter = document.getElementById("actress");
const tagFilter = document.getElementById("tags");
const sortBy = document.getElementById("sort-by");
const sortDir = document.getElementById("sort-dir");
const player = document.getElementById("player");
const video = player.querySelector("video");
const packBrowser = document.getElementById("pack-browser");
const packSearch = document.getElementById("pack-search");
let activePack = null;
let packFiles = [];
let loadVersion = 0;
let searchTimer;

function render(items, pack = null) {
  library.replaceChildren();
  status.textContent = `${items.length} ${pack ? "file(s)" : "item(s)"}`;
  if (!items.length) {
    const empty = document.createElement("p");
    empty.textContent = "No files match these filters.";
    library.append(empty);
    return;
  }
  for (const item of items) {
    const card = document.createElement("article");
    if (item.hasImage) {
      const image = document.createElement("img");
      image.src = `${sharingBase}${pack ? `items/${pack.id}/files/${item.id}` : `items/${item.id}`}/image`;
      image.alt = "";
      image.loading = "lazy";
      card.append(image);
    }
    const title = document.createElement("h2");
    title.textContent = item.title || item.fileName;
    const detail = document.createElement("p");
    detail.textContent = [item.kind === "pack" ? "Pack" : null, item.starring, item.duration, item.size, ...(item.tags || []).map(tag => tag.name)].filter(Boolean).join(" · ");
    if (item.kind === "pack") {
      const browse = document.createElement("button");
      browse.textContent = "Browse files";
      browse.addEventListener("click", () => openPack(item));
      card.append(title, detail, browse);
      library.append(card);
      continue;
    }
    const fileUrl = `${sharingBase}${pack ? `items/${pack.id}/files/${item.id}` : `items/${item.id}`}/file`;
    const play = document.createElement("button");
    play.textContent = "Play";
    play.addEventListener("click", () => {
      document.getElementById("playing").textContent = item.title || item.fileName;
      video.src = fileUrl;
      player.showModal();
      video.play().catch(() => {});
    });
    const download = document.createElement("a");
    download.href = `${fileUrl}?download=1`;
    download.textContent = "Download";
    card.append(title, detail, play, download);
    library.append(card);
  }
}

function renderPack() {
  const needle = packSearch.value.trim().toLowerCase();
  render(packFiles.filter(item => [item.fileName, ...(item.tags || []).map(tag => tag.name)]
    .some(value => value.toLowerCase().includes(needle))), activePack);
}

async function openPack(pack) {
  clearTimeout(searchTimer);
  const version = ++loadVersion;
  activePack = pack;
  packFiles = [];
  packSearch.value = "";
  packBrowser.hidden = false;
  document.querySelector(".filters").hidden = true;
  document.getElementById("pack-title").textContent = pack.title || pack.fileName;
  library.replaceChildren();
  status.textContent = "Loading pack…";
  try {
    const response = await fetch(`${sharingBase}items/${pack.id}/files`);
    if (response.status === 401) { window.location.replace("/login"); return; }
    if (!response.ok) throw new Error("Could not load pack files.");
    const data = await response.json();
    if (version !== loadVersion) return;
    packFiles = data.files;
    renderPack();
  } catch (error) {
    if (version === loadVersion) status.textContent = error.message;
  }
}

async function loadItems() {
  const version = ++loadVersion;
  const params = new URLSearchParams();
  const query = search.value.trim();
  if (query) params.set("q", query);
  if (actressFilter.value) params.set("actress", actressFilter.value);
  const tags = Array.from(tagFilter.selectedOptions).map(option => option.value).filter(Boolean);
  if (tags.length) params.set("tags", tags.join(","));
  params.set("sortBy", sortBy.value);
  params.set("sortDir", sortDir.value);
  status.textContent = "Loading…";
  try {
    const response = await fetch(`${sharingBase}library?${params}`);
    if (response.status === 401) { window.location.replace("/login"); return; }
    if (!response.ok) throw new Error("Could not load the library.");
    const items = await response.json();
    if (version === loadVersion) render(items);
  } catch (error) {
    if (version === loadVersion) status.textContent = error.message;
  }
}

async function loadFilters() {
  const response = await fetch(`${sharingBase}filters`);
  if (response.status === 401) { window.location.replace("/login"); throw new Error("Please sign in again."); }
  if (!response.ok) throw new Error("Could not load library filters.");
  const filters = await response.json();
  for (const actress of filters.actresses || []) {
    const option = document.createElement("option");
    option.value = String(actress.id);
    option.textContent = actress.name;
    actressFilter.append(option);
  }
  for (const tag of filters.tags || []) {
    const option = document.createElement("option");
    option.value = tag;
    option.textContent = tag;
    tagFilter.append(option);
  }
}

packSearch.addEventListener("input", renderPack);
document.getElementById("back-library").addEventListener("click", () => {
  activePack = null;
  packBrowser.hidden = true;
  document.querySelector(".filters").hidden = false;
  loadItems();
});

search.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadItems, 180);
});
for (const control of [actressFilter, tagFilter, sortBy, sortDir]) control.addEventListener("change", loadItems);
document.getElementById("close").addEventListener("click", () => { video.pause(); player.close(); });
player.addEventListener("close", () => { video.pause(); video.removeAttribute("src"); video.load(); });

loadFilters().then(loadItems).catch(error => { status.textContent = error.message; });

// Use a separate identity per page so closing one tab does not remove another.
const sharingClient = Array.from(crypto.getRandomValues(new Uint8Array(18)), value => value.toString(16).padStart(2, "0")).join("");
let presenceTimer;
function sharingHeartbeat() {
  fetch(`${sharingBase}presence?client=${sharingClient}`, { cache: "no-store" }).catch(() => {});
}
function startSharingPresence() {
  clearInterval(presenceTimer);
  sharingHeartbeat();
  presenceTimer = setInterval(sharingHeartbeat, 25_000);
}
window.addEventListener("pagehide", () => {
  clearInterval(presenceTimer);
  navigator.sendBeacon(`${sharingBase}presence?client=${sharingClient}`);
});
window.addEventListener("pageshow", startSharingPresence);
startSharingPresence();
