// --- Downloaded Tab ---

const folderPathInput = document.getElementById("folder-path");
const btnSelectFolder = document.getElementById("btn-select-folder");
const btnAddPack = document.getElementById("btn-add-pack");
const btnAddFile = document.getElementById("btn-add-file");
const btnCancelDownloadedScan = document.getElementById("btn-cancel-downloaded-scan");
const btnRefresh = document.getElementById("btn-refresh");
const btnPlayRandom = document.getElementById("btn-play-random");
const downloadedStatus = document.getElementById("downloaded-status");
const downloadedProgress = document.getElementById("downloaded-progress");
const downloadedProgressBar = document.getElementById("downloaded-progress-bar");
const downloadedProgressLog = document.getElementById("downloaded-progress-log");
const downloadedContainer = document.getElementById("downloaded-container");
const downloadedCount = document.getElementById("downloaded-count");
const downloadedSearchInput = document.getElementById("downloaded-search-input");
const downloadedFilterActress = document.getElementById("downloaded-filter-actress");
const downloadedFilterTags = document.getElementById("downloaded-filter-tags");
const downloadedFilterTagsWrap = document.getElementById("downloaded-filter-tags-wrap");
const downloadedClearTagsBtn = document.getElementById("downloaded-clear-tags");
const downloadedSortBy = document.getElementById("downloaded-sort-by");
const downloadedSortDir = document.getElementById("downloaded-sort-dir");

let currentFolder = null; // currently selected folder path
let downloadedItems = []; // current downloaded items
let isScanning = false;
let downloadedAutomaticScanId = null;
const downloadedAutomaticProgress = new Map();
let allKnownTags = [];     // cached list of all tags across the library (shared with Results tab)

// Toolbar tags filter — shared control (see src/core/ui/tags.js) so the
// Downloaded and Results tabs behave identically.
const downloadedTagFilter = createTagFilterControl({
  selectEl: downloadedFilterTags,
  wrapEl: downloadedFilterTagsWrap,
  clearBtnEl: downloadedClearTagsBtn,
  onChange: () => {
    loadDownloadedItems();
  },
});

function isElectron() {
  return window.electronAPI && window.electronAPI.isElectron;
}

// Load saved folder from server (persisted in config.json)
async function loadSavedFolder() {
  try {
    const res = await fetch("/api/downloaded/folder");
    if (!res.ok) return;
    const { folderPath } = await res.json();
    if (folderPath) {
      folderPathInput.value = folderPath;
      currentFolder = folderPath;
      btnRefresh.disabled = isScanning;
      btnAddFile.disabled = isScanning;
      btnAddPack.disabled = isScanning;
    }
    // Restore the saved library and filters.
    loadAllKnownTags();
    loadDownloadedItems();
  } catch {}
}
loadSavedFolder();

// Select folder button
btnSelectFolder.addEventListener("click", async () => {
  let folder = null;
  if (isElectron() && window.electronAPI.selectFolder) {
    folder = await window.electronAPI.selectFolder();
  } else {
    // Fallback for non-Electron: prompt the user
    folder = prompt("Enter folder path:");
  }
  if (!folder) return;

  // Confirm
  if (!confirm(t('Scan folder "{folder}"?\n\nThis will purge existing standalone downloaded data and search pornolab for each video file. Existing packs will be skipped.', { folder }))) return;

  currentFolder = folder;
  folderPathInput.value = folder;
  // Save to server so it survives restart (config.json)
  await fetch("/api/downloaded/folder", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folderPath: folder }),
  });
  btnRefresh.disabled = false;
  btnAddFile.disabled = false;
  btnAddPack.disabled = false;

  await scanFolder(folder, "scan-folder");
});

// Refresh button — remove missing files and scan new files
btnRefresh.addEventListener("click", async () => {
  if (!currentFolder) return;
  await scanFolder(currentFolder, "scan-incremental");
});

btnAddFile.addEventListener("click", async () => {
  if (isScanning || !currentFolder) return;
  try {
    const filePath = isElectron() && window.electronAPI.selectVideoFile
      ? await window.electronAPI.selectVideoFile(currentFolder)
      : prompt(t("Enter video file path:"));
    if (filePath) await scanFolder(filePath, "add-file", confirm(t("Automatically search Pornolab for the corresponding topic?")));
  } catch (error) {
    showStatus(downloadedStatus, `Error: ${error.message}`, true);
  }
});

btnAddPack.addEventListener("click", async () => {
  if (isScanning || !currentFolder) return;
  try {
    const folder = isElectron() && window.electronAPI.selectFolder
      ? await window.electronAPI.selectFolder() : prompt(t("Enter pack folder path:"));
    if (folder) await scanFolder(folder, "add-pack", confirm(t("Automatically search Pornolab for the corresponding topic?")));
  } catch (error) { showStatus(downloadedStatus, `Error: ${error.message}`, true); }
});

btnCancelDownloadedScan.addEventListener("click", cancelDownloadedScan);

async function cancelDownloadedScan() {
  if (!isScanning) return;
  btnCancelDownloadedScan.disabled = true;
  showStatus(downloadedStatus, t("Cancelling…"), false);
  try {
    const response = await fetch("/api/downloaded/cancel-scan", { method: "POST" });
    if (!response.ok) throw new Error(`Request failed (${response.status})`);
  } catch (error) {
    showStatus(downloadedStatus, `Error: ${error.message}`, true);
    btnCancelDownloadedScan.disabled = !isScanning;
  }
}

// Folder scans, single-file imports and Torrent tasks share this lifecycle.
function beginDownloadedScan(mode) {
  isScanning = true;
  btnSelectFolder.disabled = true;
  btnAddFile.disabled = true;
  btnAddPack.disabled = true;
  btnRefresh.disabled = true;
  btnCancelDownloadedScan.hidden = false;
  btnCancelDownloadedScan.disabled = false;

  downloadedProgress.hidden = false;
  downloadedProgressLog.textContent = "";
  downloadedProgressBar.style.width = "0%";
  const isIncremental = mode === "scan-incremental";
  showStatus(downloadedStatus, isIncremental ? t("Refreshing...") : t("Scanning..."), false);
}

function downloadedUiMessage(message) {
  if (!message) return message;
  if (message.startsWith("Prepared: ")) return t("Prepared: {file}", { file: message.slice(10) });
  return t(message);
}

function handleDownloadedScanProgress(data) {
  data = { ...data, message: downloadedUiMessage(data.message) };
  if (data.phase === "captchaNeeded" && data.captcha) {
    downloadedProgressLog.textContent += `\n⚠️ ${data.message}\n`;
    downloadedProgressLog.scrollTop = downloadedProgressLog.scrollHeight;
    showCaptchaModal(data.captcha.imageBase64, data.captcha.captchaId);
  } else if (data.phase === "processing" || data.phase === "itemDone") {
    if (data.phase === "itemDone") {
      downloadedProgressLog.textContent += `✅ ${data.message}\n`;
    } else {
      downloadedProgressLog.textContent += `🔍 ${data.message}\n`;
    }
    downloadedProgressLog.scrollTop = downloadedProgressLog.scrollHeight;
    if (data.total) {
      const pct = Math.round((data.current / data.total) * 100);
      downloadedProgressBar.style.width = pct + "%";
    }
  } else if (data.phase === "done") {
    downloadedProgressLog.textContent += `\n✅ ${data.message}\n`;
    downloadedProgressBar.style.width = "100%";
    showStatus(downloadedStatus, data.message, false);
    // Refresh the known-tag cache so the toolbar filter mirrors the
    // latest set of tags encountered during the scan.
    loadAllKnownTags();
    loadDownloadedItems();
    return true;
  } else if (data.phase === "cancelled") {
    downloadedProgressLog.textContent += `\n⏹ ${t("Cancelled")}\n`;
    showStatus(downloadedStatus, t("Cancelled"), false);
    loadAllKnownTags();
    loadDownloadedItems();
    return true;
  } else if (data.phase === "error") {
    downloadedProgressLog.textContent += `\n❌ ${data.message}\n`;
    showStatus(downloadedStatus, `Error: ${data.message}`, true);
    return true;
  } else {
    downloadedProgressLog.textContent += `${data.message || data.phase}\n`;
    downloadedProgressLog.scrollTop = downloadedProgressLog.scrollHeight;
  }
  return false;
}

function endDownloadedScan() {
  isScanning = false;
  downloadedAutomaticScanId = null;
  btnSelectFolder.disabled = false;
  btnAddFile.disabled = !currentFolder;
  btnAddPack.disabled = !currentFolder;
  btnRefresh.disabled = !currentFolder;
  btnCancelDownloadedScan.hidden = true;
  btnCancelDownloadedScan.disabled = true;
}

// Torrent tasks run the same server-side incremental scan. Replay their progress
// through the same handler, without issuing a second scan request from the UI.
function syncTorrentDownloadedRefreshes(tasks) {
  if (isScanning && !downloadedAutomaticScanId) return; // A manual scan is still finishing.
  const refreshes = tasks.filter((task) => task.downloadedRefresh?.events.length)
    .sort((left, right) => left.downloadedRefresh.startedAt - right.downloadedRefresh.startedAt);
  for (const task of refreshes) {
    const refresh = task.downloadedRefresh;
    const previous = downloadedAutomaticProgress.get(task.id);
    const lastSequence = refresh.events.at(-1).sequence;
    if (previous?.finished && previous.sequence >= lastSequence) continue;
    if (downloadedAutomaticScanId !== task.id) {
      beginDownloadedScan("scan-incremental");
      downloadedAutomaticScanId = task.id;
    }
    for (const event of refresh.events) {
      if (event.sequence > (previous?.sequence ?? 0)) handleDownloadedScanProgress(event);
    }
    downloadedAutomaticProgress.set(task.id, { sequence: lastSequence, finished: !!refresh.finishedAt });
    if (refresh.finishedAt && downloadedAutomaticScanId === task.id) {
      if (task.stage === "cancelled") {
        showStatus(downloadedStatus, t("Cancelled"), false);
        loadDownloadedItems();
        loadAllKnownTags();
      }
      endDownloadedScan();
    }
  }
  const retained = new Set(tasks.map((task) => task.id));
  if (downloadedAutomaticScanId && !retained.has(downloadedAutomaticScanId)) endDownloadedScan();
  for (const id of downloadedAutomaticProgress.keys()) {
    if (!retained.has(id)) downloadedAutomaticProgress.delete(id);
  }
}

function askDownloadedFolderStrategy(folder) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "downloaded-folder-strategy";
    dialog.innerHTML = `<form method="dialog" class="modal-content">
      <div class="modal-header"><h3>${t("Add new video folder")}</h3></div>
      <div class="modal-body">
        <p class="downloaded-folder-name"></p>
        <p>${t("Add this folder as one pack, or add its videos as separate topics?")}</p>
        <label><input type="checkbox" name="remember"> ${t("Do not ask for others during this refresh")}</label>
      </div>
      <div class="modal-footer">
        <button class="btn" value="cancel">${t("Cancel")}</button>
        <button class="btn" value="separate">${t("Separate topics")}</button>
        <button class="btn btn-primary" value="pack">${t("Add as pack")}</button>
      </div>
    </form>`;
    dialog.querySelector(".downloaded-folder-name").textContent = folder.folderPath;
    dialog.addEventListener("close", () => {
      const strategy = dialog.returnValue;
      const remember = dialog.querySelector('[name="remember"]').checked;
      dialog.remove();
      resolve(strategy === "pack" || strategy === "separate" ? { strategy, remember } : null);
    }, { once: true });
    document.body.appendChild(dialog);
    dialog.showModal();
  });
}

async function chooseDownloadedRefreshPacks(folders, ask = askDownloadedFolderStrategy) {
  const packs = [];
  let remembered = null;
  for (const folder of folders) {
    // relativePath uses the server platform's separator, which can differ from the browser's.
    if (packs.some((pack) => folder.folderPath.startsWith(pack.folderPath +
      (pack.folderPath.includes("\\") ? "\\" : "/")))) continue;
    const choice = remembered || await ask(folder);
    if (!choice) return null;
    if (choice.remember) remembered = choice;
    if (choice.strategy === "pack") packs.push(folder);
  }
  return packs.map((folder) => folder.folderPath);
}

async function scanFolder(folderPath, mode, searchTopic = true) {
  if (isScanning) return;
  beginDownloadedScan(mode);

  const endpoint = `/api/downloaded/${mode}`;

  try {
    let packFolders = [];
    if (mode === "scan-incremental") {
      const response = await fetch("/api/downloaded/refresh-folders", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderPath }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `Request failed (${response.status})`);
      }
      packFolders = await chooseDownloadedRefreshPacks((await response.json()).folders);
      if (packFolders === null) {
        showStatus(downloadedStatus, t("Cancelled"), false);
        return;
      }
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(mode === "add-file" ? { filePath: folderPath, searchTopic } : { folderPath, searchTopic, packFolders }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Request failed (${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    function processLines(text) {
      for (const line of text.split("\n")) {
        if (!line.startsWith("data: ")) continue;
        try {
          const data = JSON.parse(line.slice(6));

          if (handleDownloadedScanProgress(data)) return true;
        } catch {}
      }
      return false;
    }

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        if (buffer.trim()) processLines(buffer);
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      if (processLines(lines.join("\n"))) break;
    }

    // If the stream ended without a "done" event, try loading items as a fallback
    if (!downloadedItems.length) {
      await loadDownloadedItems();
    }
  } catch (err) {
    showStatus(downloadedStatus, `Error: ${err.message}`, true);
  } finally {
    endDownloadedScan();
    syncTorrentDownloadedRefreshes(torrentTasks);
  }
}

function showDownloadedForActress(id) {
  downloadedSearchInput.value = "";
  downloadedTagFilter.clear();
  downloadedFilterActress.value = `actress:${id}`;
  switchToTab("downloaded");
  void loadDownloadedItems();
}

let downloadedLoadRequest = 0;
async function loadDownloadedItems() {
  const request = ++downloadedLoadRequest;
  try {
    const params = new URLSearchParams();
    const q = downloadedSearchInput ? downloadedSearchInput.value.trim() : "";
    if (q) params.set("q", q);
    if (downloadedSortBy) params.set("sortBy", downloadedSortBy.value);
    if (downloadedSortDir) params.set("sortDir", downloadedSortDir.value);
    const activeTagFilters = downloadedTagFilter.getActiveFilters();
    if (activeTagFilters.length) params.set("tags", activeTagFilters.join(","));
    const qs = params.toString();
    const url = qs ? `/api/downloaded?${qs}` : "/api/downloaded";
    const res = await fetch(url);
    if (!res.ok || request !== downloadedLoadRequest) return;
    const items = await res.json();
    if (request !== downloadedLoadRequest) return;
    downloadedItems = items;
    renderDownloadedItems();
  } catch (err) {
    console.error("Failed to load downloaded items:", err);
  }
}

async function loadAllKnownTags() {
  try {
    const res = await fetch("/api/downloaded/tags");
    if (!res.ok) return;
    const data = await res.json();
    // Server returns [{name, color}, ...]; older code expected bare strings,
    // so coerce defensively for safety.
    const tags = Array.isArray(data.tags) ? data.tags : [];
    allKnownTags = tags.map((t) => (typeof t === "string" ? { name: t, color: null } : { name: String(t.name || ""), color: t.color || null }));
    downloadedTagFilter.setKnownTags(allKnownTags);
  } catch (err) {
    console.error("Failed to load known tags:", err);
  }
}

function formatDownloadedListSize(bytes) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${unit === 0 ? value : value.toFixed(2)} ${units[unit]}`;
}

function getVisibleDownloadedItems() {
  // Search and tags are filtered by the server; actress filtering is local.
  const mode = downloadedFilterActress ? downloadedFilterActress.value : "";
  return mode ? downloadedItems.filter((item) => matchesActressFilter(item, mode)) : downloadedItems;
}

function renderDownloadedItems() {
  const actressMode = downloadedFilterActress ? downloadedFilterActress.value : "";
  const visible = getVisibleDownloadedItems();
  btnPlayRandom.disabled = visible.length === 0;
  const activeTagFilters = downloadedTagFilter.getActiveFilters();
  const tagFiltered = activeTagFilters.length > 0;
  const totalLabel = downloadedItems.length === visible.length
    ? `${visible.length} file(s)`
    : `${visible.length} of ${downloadedItems.length} file(s)`;
  const knownSizes = visible.filter((item) => Number.isFinite(item.fileSizeBytes) && item.fileSizeBytes >= 0);
  const totalBytes = knownSizes.reduce((sum, item) => sum + item.fileSizeBytes, 0);
  const unknownSizes = visible.length - knownSizes.length;
  downloadedCount.textContent = `${totalLabel} — ${formatDownloadedListSize(totalBytes)}`;
  if (unknownSizes) {
    downloadedCount.textContent += ` ${t("(size unavailable for {count} file(s))", { count: unknownSizes })}`;
  }
  if (actressMode === "fav" && visible.length) {
    downloadedCount.textContent += ` — ${t("★ fav actresses")}`;
  } else if (actressMode.startsWith("actress:") && visible.length) {
    const actress = actressItems.find((a) => a.id === parseInt(actressMode.slice("actress:".length), 10));
    if (actress) downloadedCount.textContent += ` — 🎭 ${actress.name}`;
  }
  if (tagFiltered && visible.length) {
    downloadedCount.textContent += ` — 🏷️ ${activeTagFilters.join(", ")}`;
  }

  if (downloadedItems.length === 0) {
    downloadedContainer.innerHTML = `<div class="empty-state">${esc(t("No downloaded files found."))}</div>`;
    return;
  }
  if (visible.length === 0) {
    downloadedContainer.innerHTML = `<div class="empty-state">${esc(t("No items match the current filter."))}</div>`;
    return;
  }

  downloadedContainer.innerHTML = visible
    .map((item) => {
      const imgSrc = item.cachedImage ? `/api/downloaded/images/${encodeURIComponent(item.cachedImage)}` : null;
      const isFav = matchesFavActress(item);
      const favClass = isFav ? " result-card--fav" : "";
      const tagsData = encodeTagsDataAttr(item.tags || []);
      // Carry data attributes so the Edit modal can populate itself.
      const dataset = [
        `data-id="${item.id}"`,
        `data-file-path="${esc(item.filePath)}"`,
        `data-url="${esc(item.topicUrl || "")}"`,
        `data-title="${esc(item.title || "")}"`,
        `data-starring="${esc(item.starring || "")}"`,
        `data-production-date="${esc(item.productionDate || "")}"`,
        `data-duration="${esc(item.duration || "")}"`,
        `data-size="${esc(item.size || "")}"`,
        `data-post-image="${esc(item.postImage || "")}"`,
        `data-cached-image="${esc(item.cachedImage || "")}"`,
        `data-comments="${esc(item.comments || "")}"`,
        `data-tags="${tagsData}"`,
      ].join(" ");

      const tagsHtml = renderTagChips(item.tags || []);

      return `
      <div class="result-card${favClass}" ${dataset}>
        ${imgSrc
          ? `<div class="result-thumb-container"><img class="result-thumb" src="${imgSrc}" alt="" loading="lazy" onerror="this.style.display='none'" /></div>`
          : `<div class="result-thumb-container"><div class="result-thumb-placeholder">🎬</div></div>`}
        <div class="result-info">
          <div class="result-title">${item.title ? `<a href="${esc(item.topicUrl)}" target="_blank">${esc(item.title)}</a>` : `<span class="no-match">${esc(item.fileName)}</span>`}</div>
          <div class="result-meta">
            ${item.title ? `<div class="result-meta-row result-meta-row--header"><span><span class="label">File:</span> <span class="value">${esc(item.fileName)}</span></span></div>` : ""}
            <div class="result-meta-row result-meta-row--details">
              ${item.starring ? `<span><span class="label">Cast:</span> <span class="value">${renderCastLinks(item.starring)}</span></span>` : ""}
              ${item.productionDate ? `<span><span class="label">Date:</span> <span class="value">${esc(item.productionDate)}</span></span>` : ""}
              ${item.duration ? `<span><span class="label">Duration:</span> <span class="value">${esc(item.duration)}</span></span>` : ""}
              ${item.size ? `<span><span class="label">Size:</span> <span class="value">${esc(item.size)}</span></span>` : ""}
            </div>
          </div>
          ${item.comments ? `<div class="item-comments"><span class="label">Comment:</span> ${esc(item.comments)}</div>` : ""}
          <div class="result-actions">
            <div class="result-actions-menu-wrapper">
              <button class="btn btn-small btn-menu-trigger" data-action="menu">⋯</button>
              <div class="popup-menu" data-popup-menu>
                <button class="popup-menu-item" data-action="set-url">🔗 Set topic URL</button>
                <button class="popup-menu-item" data-action="refresh-item">🔄 Refresh details</button>
                <button class="popup-menu-item" data-action="edit">✏️ Edit</button>
                <button class="popup-menu-item danger" data-action="delete-record">🗑 Delete DB record</button>
                <button class="popup-menu-item danger" data-action="delete">🗑 ${item.kind === "pack" ? "Delete Pack Folder" : "Delete File"}</button>
              </div>
            </div>
            <button class="btn btn-small" data-action="play">▶ ${item.kind === "pack" ? "Play list" : "Play"}</button>
            <button class="btn btn-small" data-action="screens" ${item.topicUrl ? "" : 'style="display:none"'}>🖼 Screens</button>
            <button class="btn btn-small" data-action="show-in-finder">📂 Show in Finder</button>
          </div>
          <div class="item-tags" data-item-tags>
            ${tagsHtml}
            <button class="btn btn-small btn-tag-add" data-action="add-tag" title="Add or assign tag">+ Add tag</button>
          </div>
        </div>
        <button type="button" class="rate-badge" data-action="rate" data-rating="${item.aiRating ?? ""}" title="Edit rating" aria-label="${esc(t("Edit rating"))}">${item.aiRating == null ? "–" : `${Math.round(item.aiRating)}%`}</button>
      </div>`;
    })
    .join("");
}

async function playDownloadedCard(card) {
  const filePath = card.dataset.filePath;
  const item = downloadedItems.find((entry) => entry.filePath === filePath);
  if (item?.kind === "pack") { await openDownloadedPack(item); return; }
  if (isElectron() && window.electronAPI.openPath) {
    await window.electronAPI.openPath(filePath);
  } else {
    // Fallback in non-Electron context
    window.open(`file://${filePath}`, "_blank");
  }
}

function downloadedCarouselAction(card) {
  const item = downloadedItems.find((entry) => entry.filePath === card.dataset.filePath);
  return {
    label: () => "▶",
    title: () => t(item?.kind === "pack" ? "▶ Play list" : "▶ Play"),
    disabled: () => !card.dataset.filePath,
    run: () => playDownloadedCard(card),
  };
}

// Event delegation for downloaded items
downloadedContainer.addEventListener("click", async (e) => {
  // Popup menu trigger
  const menuBtn = e.target.closest("[data-action='menu']");
  if (menuBtn) {
    e.stopPropagation();
    document.querySelectorAll(".popup-menu.open").forEach((m) => m.classList.remove("open"));
    const menu = menuBtn.parentElement.querySelector(".popup-menu");
    if (menu) menu.classList.toggle("open");
    return;
  }

  // Set topic URL
  const setUrlBtn = e.target.closest("[data-action='set-url']");
  if (setUrlBtn) {
    setUrlBtn.closest(".popup-menu")?.classList.remove("open");
    const card = setUrlBtn.closest(".result-card");
    openSetUrlModal(card);
    return;
  }

  // Refresh item
  const refreshBtn = e.target.closest("[data-action='refresh-item']");
  if (refreshBtn) {
    refreshBtn.closest(".popup-menu")?.classList.remove("open");
    const card = refreshBtn.closest(".result-card");
    const id = parseInt(card.dataset.id, 10);

    try {
      showStatus(downloadedStatus, t("Refreshing details..."), false);
      const res = await fetch("/api/downloaded/refresh-item", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const data = JSON.parse(line.slice(6));
          if (data.phase === "captchaNeeded" && data.captcha) {
            showCaptchaModal(data.captcha.imageBase64, data.captcha.captchaId);
          } else if (data.phase === "done") {
            showStatus(downloadedStatus, downloadedUiMessage(data.message), false);
            await loadDownloadedItems();
          } else if (data.phase === "cancelled") {
    downloadedProgressLog.textContent += `\n⏹ ${t("Cancelled")}\n`;
    showStatus(downloadedStatus, t("Cancelled"), false);
    loadAllKnownTags();
    loadDownloadedItems();
    return true;
  } else if (data.phase === "error") {
            showStatus(downloadedStatus, `Error: ${data.message}`, true);
          }
        }
      }
    } catch (err) {
      showStatus(downloadedStatus, `Error: ${err.message}`, true);
    }
    return;
  }

  // Delete the DB row, optionally deleting the file too.
  const deleteBtn = e.target.closest("[data-action='delete'], [data-action='delete-record']");
  if (deleteBtn) {
    deleteBtn.closest(".popup-menu")?.classList.remove("open");
    const card = deleteBtn.closest(".result-card");
    const id = parseInt(card.dataset.id, 10);
    const recordOnly = deleteBtn.dataset.action === "delete-record";
    if (!confirm(t(recordOnly
      ? "Delete this database record? The file will stay on disk and be added again on the next refresh."
      : downloadedItems.find((item) => item.id === id)?.kind === "pack"
        ? "Delete this pack folder, all its contents, and its database entry?"
        : "Delete this downloaded file and its database entry?") + (recordOnly ? "" : "\n\n" + t(config?.downloadedDeletion === "permanent"
        ? "Files will be permanently deleted. This cannot be undone."
        : "Files will be moved to Trash / Recycle Bin.")))) return;

    try {
      const res = await fetch(`/api/downloaded/${recordOnly ? "record" : "item"}?id=${id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t("Failed to delete item"));
      if (data.deleted) {
        card.style.transition = "opacity 0.3s, transform 0.3s";
        card.style.opacity = "0";
        card.style.transform = "translateX(-20px)";
        setTimeout(() => {
          card.remove();
          downloadedItems = downloadedItems.filter((i) => i.id !== id);
          // Re-render so the count and any filtering stays in sync.
          renderDownloadedItems();
        }, 300);
      }
    } catch (err) {
      showStatus(downloadedStatus, `Error: ${err.message}`, true);
    }
    return;
  }

  // Play
  const playBtn = e.target.closest("[data-action='play']");
  if (playBtn) {
    const card = playBtn.closest(".result-card");
    await playDownloadedCard(card);
    return;
  }

  // Screens
  const screensBtn = e.target.closest("[data-action='screens']");
  if (screensBtn) {
    const card = screensBtn.closest(".result-card");
    const topicUrl = card.dataset.url;
    if (!topicUrl) return;
    await openCardImageCarousel(card, downloadedContainer, downloadedCarouselAction);
    return;
  }

  // Show in Finder
  const finderBtn = e.target.closest("[data-action='show-in-finder']");
  if (finderBtn) {
    const card = finderBtn.closest(".result-card");
    const filePath = card.dataset.filePath;
    if (isElectron() && window.electronAPI.showItemInFolder) {
      await window.electronAPI.showItemInFolder(filePath);
    }
    return;
  }

  // Edit item
  const editBtn = e.target.closest("[data-action='edit']");
  if (editBtn) {
    editBtn.closest(".popup-menu")?.classList.remove("open");
    const card = editBtn.closest(".result-card");
    openEditModal(card);
    return;
  }

  // Add tag to an item — opens the shared Add Tag modal pre-populated for this card.
  const addTagBtn = e.target.closest("[data-action='add-tag']");
  if (addTagBtn) {
    const card = addTagBtn.closest(".result-card");
    const id = parseInt(card.dataset.id, 10);
    TagModal.open({
      key: id,
      tags: decodeTagsDataAttr(card.dataset.tags),
      knownTags: allKnownTags,
      persist: (nextTags) => persistTags(id, nextTags),
      onSaved: (updatedTags) => {
        updateItemTags(id, updatedTags);
        card.dataset.tags = JSON.stringify(updatedTags);
        const wrap = card.querySelector("[data-item-tags]");
        if (wrap) {
          wrap.innerHTML = `${renderTagChips(updatedTags)}<button class="btn btn-small btn-tag-add" data-action="add-tag" title="Add or assign tag">+ Add tag</button>`;
        }
        loadAllKnownTags();
        if (downloadedTagFilter.getActiveFilters().length) loadDownloadedItems();
      },
    });
    return;
  }

  // Remove a single tag chip ("X" button on the chip).
  const removeTagBtn = e.target.closest("[data-action='remove-tag']");
  if (removeTagBtn) {
    e.stopPropagation();
    const card = removeTagBtn.closest(".result-card");
    const tagName = removeTagBtn.dataset.tagName || "";
    if (!tagName) return;
    removeTagFromCard(card, tagName);
    return;
  }
});

// --- Downloaded: Edit modal ---

const editModal = document.getElementById("edit-modal");
const editIdInput = document.getElementById("edit-id");
const editTopicUrlInput = document.getElementById("edit-topic-url");
const editTitleInput = document.getElementById("edit-title");
const editCastInput = document.getElementById("edit-starring");
const editDateInput = document.getElementById("edit-production-date");
const editDurationInput = document.getElementById("edit-duration");
const editSizeInput = document.getElementById("edit-size");
const editCommentsInput = document.getElementById("edit-comments");
const editPostImageUrlInput = document.getElementById("edit-post-image-url");
const editPostImageImg = document.getElementById("edit-post-image-img");
const editPostImagePlaceholder = document.getElementById("edit-post-image-placeholder");
const editPostImageStatus = document.getElementById("edit-post-image-status");
const editApplyPostImage = document.getElementById("edit-apply-post-image");
const editClearPostImage = document.getElementById("edit-clear-post-image");
const editSaveBtn = document.getElementById("edit-save");
const editCancelBtn = document.getElementById("edit-cancel");
const editCloseBtn = document.getElementById("edit-close");
const editProgressLog = document.getElementById("edit-progress-log");

let editItem = null;     // last-known state of the card being edited
let editCachedImageStash = null; // cachedImage filename to keep if user cancels

function buildEditPostImageSrc(cachedFileName) {
  if (!cachedFileName) return null;
  return `/api/downloaded/images/${encodeURIComponent(cachedFileName)}`;
}

function openEditModal(card) {
  if (!card) return;
  editItem = {
    id: parseInt(card.dataset.id, 10),
    title: card.dataset.title || "",
    starring: card.dataset.starring || "",
    productionDate: card.dataset["productionDate"] || "",
    duration: card.dataset.duration || "",
    size: card.dataset.size || "",
    cachedImage: card.dataset.cachedImage || "",
    topicUrl: card.dataset.url || "",
    comments: card.dataset.comments || "",
  };
  editCachedImageStash = editItem.cachedImage;

  editIdInput.value = String(editItem.id);
  editTopicUrlInput.value = editItem.topicUrl;
  editTitleInput.value = editItem.title;
  editCastInput.value = editItem.starring;
  editDateInput.value = editItem.productionDate;
  editDurationInput.value = editItem.duration;
  editSizeInput.value = editItem.size;
  editCommentsInput.value = editItem.comments;
  editPostImageUrlInput.value = "";
  document.getElementById("edit-post-image-upload").value = "";

  const src = buildEditPostImageSrc(editItem.cachedImage);
  if (src) {
    editPostImageImg.src = src;
    editPostImageImg.style.display = "block";
    editPostImagePlaceholder.style.display = "none";
  } else {
    editPostImageImg.style.display = "none";
    editPostImagePlaceholder.style.display = "block";
    editPostImageImg.removeAttribute("src");
  }
  editPostImageStatus.textContent = "";
  editProgressLog.style.display = "none";
  editProgressLog.textContent = "";
  editSaveBtn.disabled = false;
  editCancelBtn.disabled = false;
  editModal.hidden = false;
}

function closeEditModal() {
  editModal.hidden = true;
  editItem = null;
  editCachedImageStash = null;
}

editCloseBtn.addEventListener("click", closeEditModal);
editCancelBtn.addEventListener("click", closeEditModal);
editModal.addEventListener("click", (e) => {
  if (e.target === editModal) closeEditModal();
});

editApplyPostImage.addEventListener("click", async () => {
  if (!editItem) return;
  const url = editPostImageUrlInput.value.trim();
  if (!url) {
    editPostImageStatus.textContent = t("Enter a URL first");
    editPostImageStatus.className = "status-msg error";
    return;
  }
  editPostImageStatus.textContent = t("Resolving & downloading...");
  editPostImageStatus.className = "status-msg";
  editApplyPostImage.disabled = true;
  editClearPostImage.disabled = true;
  try {
    const res = await fetch("/api/downloaded/item", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: editItem.id, postImageUrl: url }),
    });
    await streamEditSse(res, editApplyPostImage, editClearPostImage);
    await loadDownloadedItems();
    // After reload, find the card again and refresh the preview pane.
    const card = downloadedContainer.querySelector(`.result-card[data-id="${editItem.id}"]`);
    if (card) {
      editItem.cachedImage = card.dataset.cachedImage || "";
      editItem.postImage = card.dataset.postImage || "";
      const src = buildEditPostImageSrc(editItem.cachedImage);
      if (src) {
        editPostImageImg.src = src;
        editPostImageImg.style.display = "block";
        editPostImagePlaceholder.style.display = "none";
      } else {
        editPostImageImg.removeAttribute("src");
        editPostImageImg.style.display = "none";
        editPostImagePlaceholder.style.display = "block";
      }
    }
    if (editItem.cachedImage) {
      editPostImageStatus.textContent = t("✅ Image updated");
      editPostImageStatus.className = "status-msg success";
    } else if (editItem.postImage === url) {
      editPostImageStatus.textContent = t("⚠️ Couldn't resolve/download — URL saved without preview");
      editPostImageStatus.className = "status-msg error";
    } else {
      editPostImageStatus.textContent = t("⚠️ Couldn't resolve — original kept");
      editPostImageStatus.className = "status-msg error";
    }
  } catch (err) {
    editPostImageStatus.textContent = `Error: ${err.message}`;
    editPostImageStatus.className = "status-msg error";
  } finally {
    editApplyPostImage.disabled = false;
    editClearPostImage.disabled = false;
  }
});

document.getElementById("edit-choose-post-image").addEventListener("click", () => document.getElementById("edit-post-image-upload").click());
document.getElementById("edit-post-image-upload").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!editItem || !file) return;
  const itemId = editItem.id;
  const choose = document.getElementById("edit-choose-post-image");
  choose.disabled = editApplyPostImage.disabled = editClearPostImage.disabled = true;
  editPostImageStatus.textContent = t("Saving...");
  try {
    const imageData = await readImageFile(file);
    const response = await fetch("/api/downloaded/item", {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: itemId, imageData }),
    });
    if (!response.ok) throw new Error(`Request failed (${response.status})`);
    await streamEditSse(response, null, null);
    await loadDownloadedItems();
    if (editItem?.id !== itemId) return;
    const card = downloadedContainer.querySelector(`.result-card[data-id="${itemId}"]`);
    editItem.cachedImage = card?.dataset.cachedImage || "";
    editItem.postImage = ""; editPostImageUrlInput.value = "";
    editPostImageImg.src = buildEditPostImageSrc(editItem.cachedImage);
    editPostImageImg.style.display = editItem.cachedImage ? "block" : "none";
    editPostImagePlaceholder.style.display = editItem.cachedImage ? "none" : "block";
    editPostImageStatus.textContent = t("✅ Image updated"); editPostImageStatus.className = "status-msg success";
  } catch (error) { editPostImageStatus.textContent = error.message; editPostImageStatus.className = "status-msg error"; }
  finally { choose.disabled = editApplyPostImage.disabled = editClearPostImage.disabled = false; event.target.value = ""; }
});

editClearPostImage.addEventListener("click", async () => {
  if (!editItem) return;
  editPostImageUrlInput.value = "";
  try {
    const res = await fetch("/api/downloaded/item", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: editItem.id, postImageUrl: null }),
    });
    await streamEditSse(res, null, null);
    await loadDownloadedItems();
    editItem.cachedImage = "";
    editPostImageImg.removeAttribute("src");
    editPostImageImg.style.display = "none";
    editPostImagePlaceholder.style.display = "block";
    editPostImageStatus.textContent = t("Image cleared");
    editPostImageStatus.className = "status-msg success";
  } catch (err) {
    editPostImageStatus.textContent = `Error: ${err.message}`;
    editPostImageStatus.className = "status-msg error";
  }
});

editSaveBtn.addEventListener("click", async () => {
  if (!editItem) return;
  const fields = {};
  // topicUrl is intentionally NOT editable here — use "Set topic URL" or
  // "Refresh details" from the popup menu to change it.
  // size is not user-editable — it's set automatically from disk via Refresh.
  const textInputs = [
    ["title", editTitleInput],
    ["starring", editCastInput],
    ["productionDate", editDateInput],
    ["duration", editDurationInput],
    ["comments", editCommentsInput],
  ];
  for (const [key, input] of textInputs) {
    const v = input.value.trim();
    fields[key] = v || null;
  }
  fields["id"] = editItem.id;

  editSaveBtn.disabled = true;
  editCancelBtn.disabled = true;
  editProgressLog.style.display = "block";
  editProgressLog.textContent = "";

  try {
    const res = await fetch("/api/downloaded/item", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fields),
    });
    await streamEditSse(res, null, null);
    await loadDownloadedItems();
    showStatus(downloadedStatus, t("Item updated"), false);
    closeEditModal();
  } catch (err) {
    editProgressLog.textContent += `\n❌ ${err.message}\n`;
  } finally {
    editSaveBtn.disabled = false;
    editCancelBtn.disabled = false;
  }
});

// Shared SSE stream reader for the edit modal.
async function streamEditSse(res, applyBtn, clearBtn) {
  if (!res.body || !res.body.getReader) {
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let streamError = null;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      try {
        const data = JSON.parse(line.slice(6));
        if (data.phase === "captchaNeeded" && data.captcha) {
          showCaptchaModal(data.captcha.imageBase64, data.captcha.captchaId);
        } else if (data.phase === "processing") {
          if (editProgressLog) {
            editProgressLog.textContent += `🔍 ${data.message}\n`;
            editProgressLog.scrollTop = editProgressLog.scrollHeight;
          }
        } else if (data.phase === "cancelled") {
    downloadedProgressLog.textContent += `\n⏹ ${t("Cancelled")}\n`;
    showStatus(downloadedStatus, t("Cancelled"), false);
    loadAllKnownTags();
    loadDownloadedItems();
    return true;
  } else if (data.phase === "error") {
          streamError = data.message || "Update failed";
          if (editProgressLog) editProgressLog.textContent += `\n❌ ${data.message}\n`;
          if (applyBtn) applyBtn.disabled = false;
          if (clearBtn) clearBtn.disabled = false;
        } else if (data.phase === "done") {
          if (editProgressLog) editProgressLog.textContent += `\n✅ ${data.message}\n`;
        }
      } catch {}
    }
  }
  if (streamError) throw new Error(streamError);
}

// --- Downloaded: Set Topic URL modal ---

const setUrlModal = document.getElementById("set-url-modal");
const setUrlIdInput = document.getElementById("set-url-id");
const setUrlInput = document.getElementById("set-url-input");
const setUrlStatus = document.getElementById("set-url-status");
const setUrlLog = document.getElementById("set-url-log");
const setUrlApply = document.getElementById("set-url-apply");
const setUrlCancelBtn = document.getElementById("set-url-cancel");
const setUrlCloseBtn = document.getElementById("set-url-close");
let setUrlInFlight = false;

function openSetUrlModal(card) {
  if (!card) return;
  setUrlIdInput.value = String(parseInt(card.dataset.id, 10));
  setUrlInput.value = card.dataset.url || "";
  setUrlStatus.textContent = "";
  setUrlStatus.className = "status-msg";
  setUrlLog.style.display = "none";
  setUrlLog.textContent = "";
  setUrlApply.disabled = false;
  setUrlCancelBtn.disabled = false;
  setUrlModal.hidden = false;
  setTimeout(() => setUrlInput.focus(), 0);
}

function closeSetUrlModal() {
  if (setUrlInFlight) return;
  setUrlModal.hidden = true;
}

setUrlCloseBtn.addEventListener("click", closeSetUrlModal);
setUrlCancelBtn.addEventListener("click", closeSetUrlModal);
setUrlModal.addEventListener("click", (e) => {
  if (e.target === setUrlModal) closeSetUrlModal();
});
setUrlInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    setUrlApply.click();
  }
});

setUrlApply.addEventListener("click", async () => {
  const id = parseInt(setUrlIdInput.value, 10);
  const url = setUrlInput.value.trim();
  if (!id) {
    setUrlStatus.textContent = "Missing item id.";
    setUrlStatus.className = "status-msg error";
    return;
  }

  setUrlInFlight = true;
  setUrlApply.disabled = true;
  setUrlCancelBtn.disabled = true;
  setUrlLog.style.display = "block";
  setUrlLog.textContent = "";
  setUrlStatus.textContent = url ? "Fetching topic details..." : "Clearing topic URL...";
  setUrlStatus.className = "status-msg";

  try {
    const res = await fetch("/api/downloaded/topic-url", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, topicUrl: url }),
    });

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let succeeded = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        try {
          const data = JSON.parse(line.slice(6));
          if (data.phase === "captchaNeeded" && data.captcha) {
            showCaptchaModal(data.captcha.imageBase64, data.captcha.captchaId);
          } else if (data.phase === "processing") {
            setUrlLog.textContent += `🔍 ${data.message}\n`;
            setUrlLog.scrollTop = setUrlLog.scrollHeight;
          } else if (data.phase === "done") {
            succeeded = true;
            setUrlLog.textContent += `\n✅ ${data.message}\n`;
            setUrlStatus.textContent = url ? "Topic URL set — refreshing..." : "Topic URL cleared — refreshing...";
            setUrlStatus.className = "status-msg success";
            await loadDownloadedItems();
          } else if (data.phase === "cancelled") {
    downloadedProgressLog.textContent += `\n⏹ ${t("Cancelled")}\n`;
    showStatus(downloadedStatus, t("Cancelled"), false);
    loadAllKnownTags();
    loadDownloadedItems();
    return true;
  } else if (data.phase === "error") {
            setUrlLog.textContent += `\n❌ ${data.message}\n`;
            setUrlStatus.textContent = `Error: ${data.message}`;
            setUrlStatus.className = "status-msg error";
          }
        } catch {}
      }
    }

    if (succeeded) {
      setTimeout(() => {
        setUrlModal.hidden = true;
        setUrlInFlight = false;
        showStatus(downloadedStatus, url ? "Topic URL set!" : "Topic URL cleared!", false);
      }, 600);
    } else {
      setUrlInFlight = false;
    }
  } catch (err) {
    setUrlLog.textContent += `\n❌ ${err.message}\n`;
    setUrlStatus.textContent = `Error: ${err.message}`;
    setUrlStatus.className = "status-msg error";
    setUrlInFlight = false;
  } finally {
    setUrlApply.disabled = false;
    setUrlCancelBtn.disabled = false;
  }
});

if (downloadedSortDir) {
  downloadedSortDir.addEventListener("change", () => {
    loadDownloadedItems();
  });
}

// Eagerly load the known-tag list so the toolbar filter appears as soon
// as the user opens the Downloaded tab.
loadAllKnownTags();

// --- Downloaded: tag management ---

async function persistTags(id, tags) {
  try {
    const res = await fetch("/api/downloaded/tags", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, tags }),
    });
    if (!res.ok) {
      showStatus(downloadedStatus, `Error: failed to update tags (${res.status})`, true);
      return null;
    }
    const data = await res.json();
    return Array.isArray(data.tags) ? data.tags : [];
  } catch (err) {
    showStatus(downloadedStatus, `Error: ${err.message}`, true);
    return null;
  }
}

// Update the in-memory cache for an item so the next render reflects the change.
function updateItemTags(id, tags) {
  const item = downloadedItems.find((i) => i.id === id);
  if (item) item.tags = tags;
}

// Remove a single tag from a card in-place without a full re-fetch, and
// roll back on failure.
async function removeTagFromCard(card, tagName) {
  if (!card) return;
  const id = parseInt(card.dataset.id, 10);
  const current = decodeTagsDataAttr(card.dataset.tags);
  const next = current.filter((t) => tagNameLower(t) !== tagName.toLowerCase());
  if (next.length === current.length) return;
  const chip = card.querySelector(`.tag-chip[data-tag-name="${cssEscape(tagName)}"]`);
  if (chip) chip.style.opacity = "0.4";
  const updated = await persistTags(id, next);
  if (updated === null) {
    if (chip) chip.style.opacity = "1";
    return;
  }
  updateItemTags(id, updated);
  card.dataset.tags = JSON.stringify(updated);
  if (chip) chip.remove();
  loadAllKnownTags();
  // Refresh if the removed tag was part of an active filter — the item may
  // no longer satisfy the filter and should disappear from the view.
  if (downloadedTagFilter.getActiveFilters().length) loadDownloadedItems();
}

// --- Downloaded: filter / sort controls ---
if (downloadedSearchInput) {
  let searchDebounce = null;
  downloadedSearchInput.addEventListener("input", () => {
    if (searchDebounce) clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
      loadDownloadedItems();
    }, 200);
  });
  downloadedSearchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      loadDownloadedItems();
    }
  });
}
if (downloadedFilterActress) {
  downloadedFilterActress.addEventListener("change", () => {
    // Actress filter is purely client-side — just re-render.
    if (downloadedItems.length) renderDownloadedItems();
  });
}
if (downloadedSortBy) {
  downloadedSortBy.addEventListener("change", () => {
    loadDownloadedItems();
  });
}
if (downloadedSortDir) {
  downloadedSortDir.addEventListener("change", () => {
    loadDownloadedItems();
  });
}


// LAN controls use a separate endpoint so desktop configuration saves cannot
// accidentally expose the management API or overwrite sharing credentials.
function downloadedSharingMessage(message) {
  const prefix = "Could not start sharing: ";
  return message.startsWith(prefix)
    ? t("Could not start sharing: {message}", { message: message.slice(prefix.length) })
    : t(message);
}

async function loadDownloadedSharing(save = false) {
  const button = document.getElementById("sharing-save");
  const status = document.getElementById("sharing-status");
  button.disabled = true;
  try {
    const response = await fetch("/api/downloaded/sharing", save ? {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: document.getElementById("sharing-enabled").checked,
        port: Number(document.getElementById("sharing-port").value),
        username: document.getElementById("sharing-username").value,
        accessKey: document.getElementById("sharing-key").value }),
    } : undefined);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load sharing settings");
    document.getElementById("sharing-enabled").checked = data.enabled;
    document.getElementById("sharing-port").value = data.port;
    document.getElementById("sharing-username").value = data.username;
    document.getElementById("sharing-key").value = data.accessKey;
    const addresses = document.getElementById("sharing-addresses");
    addresses.value = data.urls.join("\n");
    addresses.rows = Math.max(1, data.urls.length);
    showStatus(status, downloadedSharingMessage(data.error || (data.running ? "Sharing is running." : "Sharing is off.")), !!data.error);
  } catch (error) {
    showStatus(status, downloadedSharingMessage(error.message), true);
  } finally { button.disabled = false; }
}
document.getElementById("sharing-save").addEventListener("click", () => loadDownloadedSharing(true));
document.getElementById("sharing-refresh").addEventListener("click", () => loadDownloadedSharing());
loadDownloadedSharing();

downloadedContainer.addEventListener("click", (event) => {
  const badge = event.target.closest('[data-action="rate"]');
  if (!badge) return;
  const card = badge.closest(".result-card");
  openRatingEditor(badge, "/api/downloaded/rating", { id: Number(card.dataset.id) }, loadDownloadedItems);
});

async function playRandomDownloadedItem() {
  const items = getVisibleDownloadedItems();
  if (!items.length || btnPlayRandom.disabled) return;
  btnPlayRandom.disabled = true;
  try {
    const item = items[Math.floor(Math.random() * items.length)];
    const filePath = item.kind === "pack" ? await randomDownloadedPackPath(item) : item.filePath;
    if (isElectron() && window.electronAPI.openPath) {
      const error = await window.electronAPI.openPath(filePath);
      if (error) throw new Error(error);
    } else {
      window.open(`file://${filePath}`, "_blank");
    }
  } catch (error) {
    showStatus(downloadedStatus, t("Unable to play random video") + ": " + t(error.message), true);
  } finally {
    btnPlayRandom.disabled = getVisibleDownloadedItems().length === 0;
  }
}
btnPlayRandom.addEventListener("click", playRandomDownloadedItem);
