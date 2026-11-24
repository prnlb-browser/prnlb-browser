// Pack files have their own saved metadata; the parent remains one library item.
let downloadedPackController = null;
let activeDownloadedPack = null;
let downloadedPackFiles = new Map();
let packEditingFileId = null;
const packDialog = document.getElementById("downloaded-pack-dialog");
const packFileBody = document.getElementById("downloaded-pack-files");
const packFileStatus = document.getElementById("pack-file-status");
const packImageHover = document.getElementById("pack-image-hover");
const packEditDialog = document.getElementById("pack-file-edit-dialog");
const packControls = {
  query: document.getElementById("pack-search"), visibility: document.getElementById("pack-visibility"),
  sort: document.getElementById("pack-sort"), direction: document.getElementById("pack-direction"),
};
const packTagFilter = createTagFilterControl({
  selectEl: document.getElementById("pack-filter-tags"), wrapEl: document.getElementById("pack-tags-wrap"),
  clearBtnEl: document.getElementById("pack-clear-tags"), onChange: () => renderDownloadedPackFiles(),
});

function filterPackFiles(files, options) {
  const query = (options.query || "").toLowerCase();
  const tags = options.tags || [];
  const selected = files.filter((file) => {
    if (options.visibility === "exclude" && file.hidden) return false;
    if (options.visibility === "only" && !file.hidden) return false;
    if (query && ![file.name, ...file.tags.map((tag) => tag.name)].join(" ").toLowerCase().includes(query)) return false;
    if (!tags.every((tag) => file.tags.some((entry) => entry.name.toLowerCase() === tag.toLowerCase()))) return false;
    return true;
  });
  const field = ["name", "sizeBytes", "durationSeconds", "resolution", "mtimeMs"].includes(options.sort) ? options.sort : "name";
  const value = (file) => field === "resolution" ? (file.width && file.height ? file.width * file.height : null) : file[field];
  return selected.sort((a, b) => {
    const av = value(a), bv = value(b);
    if (av == null) return bv == null ? a.name.localeCompare(b.name) : 1;
    if (bv == null) return -1;
    const comparison = typeof av === "number" ? av - bv : av.localeCompare(bv, undefined, { numeric: true });
    return comparison * (options.direction === "desc" ? -1 : 1) || a.name.localeCompare(b.name, undefined, { numeric: true });
  });
}

function packScreenshotSource(file) {
  return file.cachedImage ? `/api/downloaded/images/${encodeURIComponent(file.cachedImage)}` : "";
}

function renderDownloadedPackFiles() {
  const all = [...downloadedPackFiles.values()];
  const options = Object.fromEntries(Object.entries(packControls).map(([key, input]) => [key, input.value]));
  const files = filterPackFiles(all, { ...options, tags: packTagFilter.getActiveFilters() });
  document.getElementById("pack-file-summary").textContent = `${files.length} / ${all.length} ${t("file(s)")} · ${formatDownloadedListSize(files.reduce((total, file) => total + file.sizeBytes, 0))}`;
  packFileBody.innerHTML = files.map((file) => {
    const source = packScreenshotSource(file);
    return `<div class="downloaded-pack-file result-card${file.hidden ? " result-card--hidden" : ""}" data-pack-file-id="${file.id}">
      <div class="pack-preview">${source ? `<img src="${source}" alt="${esc(t("Screenshot for {file}", { file: file.name }))}" tabindex="0" loading="lazy">` : `<span>🎬</span>`}</div>
      <div class="result-info">
        <div class="result-title">${esc(file.name)}</div>
        <div class="result-meta"><div class="result-meta-row result-meta-row--details">
          <span><span class="label">${esc(t("Duration:"))}</span> <span class="value">${esc(file.duration || t("Unknown length"))}</span></span>
          <span><span class="label">${esc(t("Size:"))}</span> <span class="value">${esc(file.size)}</span></span>
          ${file.width && file.height ? `<span><span class="label">${esc(t("Resolution:"))}</span> <span class="value">${file.width} × ${file.height}</span></span>` : ""}
        </div></div>
        <div class="result-actions">
          <div class="result-actions-menu-wrapper"><button class="btn btn-small btn-menu-trigger" data-pack-action="menu">⋯</button>
            <div class="popup-menu" data-popup-menu>
              <button class="popup-menu-item" data-pack-action="edit">${esc(t("✏️ Edit"))}</button>
              <button class="popup-menu-item danger" data-pack-action="delete">${esc(t("🗑 Delete File"))}</button>
            </div>
          </div>
          <button class="btn btn-small" data-pack-action="play">${esc(t("▶ Play"))}</button>
          <button class="btn btn-small btn-hide" data-pack-action="hide">${esc(t(file.hidden ? "👁 Show" : "🙈 Hide"))}</button>
        </div>
        <div class="item-tags" data-item-tags>${renderTagChips(file.tags)}<button class="btn btn-small btn-tag-add" data-pack-action="tags" title="${esc(t("Add or assign tag"))}">${esc(t("+ Add tag"))}</button></div>
      </div>
    </div>`;
  }).join("") || `<p>${esc(t("No matching files"))}</p>`;
}

async function refreshPackTagOptions() {
  const response = await fetch("/api/downloaded/tags");
  if (!response.ok) return;
  const data = await response.json();
  allKnownTags = data.tags || [];
  packTagFilter.setKnownTags(allKnownTags);
}

async function openDownloadedPack(item) {
  downloadedPackController?.abort();
  const controller = new AbortController();
  downloadedPackController = controller;
  activeDownloadedPack = item;
  downloadedPackFiles = new Map();
  document.getElementById("downloaded-pack-title").textContent = item.title || item.fileName;
  packFileStatus.textContent = t("Loading files and previews…");
  renderDownloadedPackFiles();
  if (!packDialog.open) packDialog.showModal();
  refreshPackTagOptions().catch(() => {});
  try {
    const response = await fetch(`/api/downloaded/pack-files?id=${item.id}&stream=1`, { signal: controller.signal });
    if (!response.ok) throw new Error((await response.json()).error);
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n"); buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const event = JSON.parse(line.slice(6));
        if (event.phase === "file") downloadedPackFiles.set(event.file.id, event.file);
        if (event.phase === "error") throw new Error(event.message);
      }
      renderDownloadedPackFiles();
    }
    packFileStatus.textContent = "";
  } catch (error) { if (!controller.signal.aborted) packFileStatus.textContent = t(error.message); }
}

async function mutatePackFile(file, fields, method = "PATCH") {
  const response = await fetch("/api/downloaded/pack-file", {
    method, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ packId: activeDownloadedPack.id, fileId: file.id, ...fields }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Unable to update file");
  if (data.deleted) downloadedPackFiles.delete(file.id);
  else downloadedPackFiles.set(file.id, data.file);
  renderDownloadedPackFiles();
  return data.file;
}

function updatePackFileEditor(file, preserveDuration = false) {
  document.getElementById("pack-file-edit-name").value = file.name;
  document.getElementById("pack-file-edit-url").value = file.screenshotUrl || "";
  document.getElementById("pack-file-edit-upload").value = "";
  if (!preserveDuration) document.getElementById("pack-file-edit-duration").value = file.duration || "";
  document.getElementById("pack-file-edit-size").value = file.size;
  const preview = document.getElementById("pack-file-edit-preview");
  preview.src = packScreenshotSource(file); preview.hidden = !file.cachedImage;
  document.getElementById("pack-file-edit-placeholder").hidden = !!file.cachedImage;
}

function openPackFileEditor(file) {
  packEditingFileId = file.id;
  updatePackFileEditor(file);
  document.getElementById("pack-file-edit-status").textContent = "";
  packEditDialog.showModal();
}

function openPackFileTagDialog(file) {
  TagModal.open({
    key: file.id, tags: file.tags, knownTags: allKnownTags, host: packDialog,
    persist: async (tags) => {
      try { return (await mutatePackFile(downloadedPackFiles.get(file.id), { tags })).tags; }
      catch (error) {
        const status = document.getElementById("add-tag-status");
        status.textContent = t(error.message); status.className = "status-msg error";
        return null;
      }
    },
    onSaved: () => { refreshPackTagOptions().catch(() => {}); loadAllKnownTags(); },
  });
}

packFileBody.addEventListener("click", async (event) => {
  const row = event.target.closest("[data-pack-file-id]");
  if (!row) return;
  const file = downloadedPackFiles.get(Number(row.dataset.packFileId));
  const button = event.target.closest("[data-pack-action], [data-action='remove-tag']");
  if (!file || !button) return;
  const action = button.dataset.packAction;
  if (action === "menu") {
    event.stopPropagation();
    const menu = button.parentElement.querySelector(".popup-menu");
    const wasOpen = menu.classList.contains("open");
    document.querySelectorAll(".popup-menu.open").forEach((item) => item.classList.remove("open"));
    menu.classList.toggle("open", !wasOpen);
    return;
  }
  button.closest(".popup-menu")?.classList.remove("open");
  button.disabled = true;
  try {
    if (action === "play") {
      if (isElectron()) {
        const error = await window.electronAPI.openPath(file.filePath); if (error) throw new Error(error);
      } else window.open(`file://${file.filePath}`, "_blank");
    } else if (action === "hide") await mutatePackFile(file, { hidden: !file.hidden });
    else if (action === "edit") openPackFileEditor(file);
    else if (action === "tags") openPackFileTagDialog(file);
    else if (action === "delete") {
      if (confirm(t(config?.downloadedDeletion === "permanent"
        ? 'Delete "{file}" from disk? This cannot be undone.'
        : 'Move "{file}" to Trash / Recycle Bin?', { file: file.name }))) {
        await mutatePackFile(file, {}, "DELETE"); loadDownloadedItems();
      }
    } else if (button.dataset.action === "remove-tag") {
      await mutatePackFile(file, { tags: file.tags.filter((tag) => tag.name !== button.dataset.tagName) });
      await refreshPackTagOptions();
    }
  } catch (error) { packFileStatus.textContent = t(error.message); }
  finally { button.disabled = false; }
});

for (const input of Object.values(packControls)) input.addEventListener("input", renderDownloadedPackFiles);

async function applyPackFileImage() {
  const file = downloadedPackFiles.get(packEditingFileId);
  const upload = document.getElementById("pack-file-edit-upload").files[0];
  const url = document.getElementById("pack-file-edit-url").value.trim();
  let fields;
  if (upload) {
    const imageData = await readImageFile(upload);
    fields = { imageData };
  } else fields = url ? { screenshotUrl: url } : { resetScreenshot: true };
  const updated = await mutatePackFile(file, fields);
  updatePackFileEditor(updated, true);
  return updated;
}

async function withPackImageStatus(action, message) {
  const status = document.getElementById("pack-file-edit-status");
  const buttons = ["pack-file-edit-apply", "pack-file-edit-choose", "pack-file-edit-remove", "pack-file-edit-save"].map((id) => document.getElementById(id));
  buttons.forEach((button) => { button.disabled = true; });
  status.textContent = t("Saving..."); status.className = "status-msg";
  try {
    await action(); status.textContent = t(message); status.className = "status-msg success";
    return true;
  } catch (error) { status.textContent = t(error.message); status.className = "status-msg error"; return false; }
  finally { buttons.forEach((button) => { button.disabled = false; }); }
}

document.getElementById("pack-file-edit-apply").addEventListener("click", () => withPackImageStatus(applyPackFileImage, "Post image saved."));
document.getElementById("pack-file-edit-remove").addEventListener("click", () => withPackImageStatus(async () => {
  const file = await mutatePackFile(downloadedPackFiles.get(packEditingFileId), { removeScreenshot: true });
  updatePackFileEditor(file, true);
}, "Image removed"));
document.getElementById("pack-file-edit-choose").addEventListener("click", () => document.getElementById("pack-file-edit-upload").click());
document.getElementById("pack-file-edit-upload").addEventListener("change", (event) => {
  if (event.target.files.length) withPackImageStatus(applyPackFileImage, "Post image saved.");
});
document.getElementById("pack-file-edit-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const file = downloadedPackFiles.get(packEditingFileId);
  const changed = document.getElementById("pack-file-edit-upload").files.length
    || document.getElementById("pack-file-edit-url").value.trim() !== (file.screenshotUrl || "");
  const duration = document.getElementById("pack-file-edit-duration").value.trim();
  if (!await withPackImageStatus(async () => {
    if (duration !== (file.duration || "")) await mutatePackFile(file, { duration: duration || null });
    if (changed) await applyPackFileImage();
  }, "Item updated")) return;
  packEditDialog.close();
});
for (const id of ["pack-file-edit-cancel", "pack-file-edit-close"]) document.getElementById(id).addEventListener("click", () => packEditDialog.close());

function showPackHover(image) {
  if (!image.matches(".pack-preview img")) return;
  packImageHover.querySelector("img").src = image.src;
  packImageHover.showPopover();
  const rect = image.getBoundingClientRect();
  const width = Math.min(innerWidth * 0.75, 900), height = Math.min(innerHeight * 0.8, 700);
  packImageHover.style.left = `${Math.max(8, Math.min(rect.right + 12, innerWidth - width - 8))}px`;
  packImageHover.style.top = `${Math.max(8, Math.min(rect.top, innerHeight - height - 8))}px`;
}
packFileBody.addEventListener("mouseover", (event) => showPackHover(event.target));
packFileBody.addEventListener("focusin", (event) => showPackHover(event.target));
packFileBody.addEventListener("mouseout", () => packImageHover.hidePopover());
packFileBody.addEventListener("focusout", () => packImageHover.hidePopover());
packDialog.addEventListener("scroll", () => packImageHover.hidePopover());
document.getElementById("downloaded-pack-close").addEventListener("click", () => packDialog.close());
packDialog.addEventListener("cancel", (event) => {
  if (!document.getElementById("add-tag-modal").hidden) { event.preventDefault(); TagModal.close(); }
});
packDialog.addEventListener("close", () => { downloadedPackController?.abort(); packImageHover.hidePopover(); TagModal.close(); });

// Random library playback selects a video inside a pack, excluding hidden files.
async function randomDownloadedPackPath(item) {
  const response = await fetch(`/api/downloaded/pack-files?id=${item.id}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Unable to load pack files");
  const files = data.files.filter((file) => !file.hidden);
  if (!files.length) throw new Error("No visible videos in this pack");
  return files[Math.floor(Math.random() * files.length)].filePath;
}
