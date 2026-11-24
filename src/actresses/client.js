// --- Actress Tab ---

const actressContainer = document.getElementById("actress-container");
const actressCountEl = document.getElementById("actress-count");
const actressSearchInput = document.getElementById("actress-search-input");
const btnNewActress = document.getElementById("btn-new-actress");
const actressSortSelect = document.getElementById("actress-sort");
const actressGroupedToggle = document.getElementById("actress-grouped-toggle");
const btnNewActressGroup = document.getElementById("btn-new-actress-group");
const actressGroupModal = document.getElementById("actress-group-modal");
const actressGroupModalTitle = document.getElementById("actress-group-modal-title");
const actressGroupModalClose = document.getElementById("actress-group-modal-close");
const actressGroupNameInput = document.getElementById("actress-group-name");
const actressGroupModalStatus = document.getElementById("actress-group-modal-status");
const actressGroupCancelBtn = document.getElementById("actress-group-cancel");
const actressGroupSaveBtn = document.getElementById("actress-group-save");

let actressItems = []; // cached list of all actresses
let actressGroups = [];
let actressGroupedView = false;
let actressSortMode = "name";
let draggedActressId = null;
let suppressNextActressClick = false;
let actressGroupModalId = null;

// The cached image filename is a hash of the actress id, not the image
// content, so it stays identical across a lookup/edit that swaps in a
// different photo. Track a per-id cache-bust token, bumped whenever we know
// that actress's image file was just replaced, so re-rendered tiles fetch
// the new bytes instead of the browser's 24h-cached copy of the old ones.
const actressImageCacheBust = new Map();

function buildActressImageSrc(cachedFileName, id) {
  if (!cachedFileName) return null;
  const src = `/api/actresses/images/${encodeURIComponent(cachedFileName)}`;
  const bust = actressImageCacheBust.get(id);
  return bust ? `${src}?t=${bust}` : src;
}

function compareActressCards(a, b) {
  let difference = 0;
  if (actressSortMode === "favorites") {
    difference = Number(!!b.isFavorite) - Number(!!a.isFavorite);
  } else if (actressSortMode === "downloaded" || actressSortMode === "results") {
    difference = (actressEntryCounts.get(b.id)?.[actressSortMode] ?? 0)
      - (actressEntryCounts.get(a.id)?.[actressSortMode] ?? 0);
  }
  return difference || a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }) || a.id - b.id;
}

// Counts arrive after rendering. Move existing cards rather than replacing them,
// preserving images, handlers, and keyboard focus while updating count order.
function reorderActressTiles() {
  if (actressSortMode !== "downloaded" && actressSortMode !== "results") return;
  const grids = actressContainer.matches(".actress-grid")
    ? [actressContainer] : Array.from(actressContainer.querySelectorAll(".actress-grid"));
  const order = new Map([...actressItems].sort(compareActressCards).map((item, index) => [item.id, index]));
  const focused = document.activeElement;
  const restoreFocus = actressContainer.contains(focused);
  grids.forEach((grid) => {
    const tiles = Array.from(grid.querySelectorAll(".actress-tile"));
    const sorted = [...tiles].sort((a, b) => order.get(Number(a.dataset.id)) - order.get(Number(b.dataset.id)));
    if (sorted.some((tile, index) => tile !== tiles[index])) sorted.forEach((tile) => grid.appendChild(tile));
  });
  if (restoreFocus && document.activeElement !== focused) focused.focus({ preventScroll: true });
}

// The server owns the reusable count cache. This map is only the last rendered
// snapshot; every tab load revalidates it asynchronously with the server.
let actressEntryCounts = new Map();
let actressCountsRequest = 0;
let actressCountsRefreshTimer;

function updateActressCountLabels() {
  actressContainer.querySelectorAll("[data-actress-count]").forEach((label) => {
    const counts = actressEntryCounts.get(Number(label.dataset.id));
    label.textContent = counts ? String(counts[label.dataset.actressCount]) : "…";
  });
}

async function refreshActressCounts() {
  const request = ++actressCountsRequest;
  try {
    const response = await fetch("/api/actresses/counts");
    if (!response.ok) throw new Error("Failed to load actress counts");
    const counts = await response.json();
    if (request !== actressCountsRequest) return;
    actressEntryCounts = new Map(counts.map((item) => [item.id, item]));
    updateActressCountLabels();
    reorderActressTiles();
  } catch (error) {
    if (request !== actressCountsRequest) return;
    actressEntryCounts.clear();
    actressContainer.querySelectorAll("[data-actress-count]").forEach((label) => {
      label.textContent = "—";
    });
    console.error("Failed to load actress counts:", error);
  }
}

appDataEvents.addEventListener("change", () => {
  // Reject a response started before this change, even during the debounce.
  ++actressCountsRequest;
  if (actressEntryCounts.size > 0) {
    actressEntryCounts.clear();
    updateActressCountLabels();
  }
  clearTimeout(actressCountsRefreshTimer);
  if (document.getElementById("tab-actress").classList.contains("active")) {
    actressCountsRefreshTimer = setTimeout(refreshActressCounts, 150);
  }
});

async function loadActresses() {
  try {
    const [actressRes, groupRes, configRes] = await Promise.all([
      fetch("/api/actresses"), fetch("/api/actresses/groups"), fetch("/api/config"),
    ]);
    if (!actressRes.ok || !groupRes.ok || !configRes.ok) return;
    actressItems = await actressRes.json();
    actressGroups = await groupRes.json();
    const viewConfig = await configRes.json();
    actressGroupedView = viewConfig.actressGrouped ?? false;
    actressSortMode = viewConfig.actressSort ?? "name";
    actressSortSelect.value = actressSortMode;
    actressGroupedToggle.checked = actressGroupedView;
    renderActressTiles();
    populateActressFilterOptions();
    void refreshActressCounts();
  } catch (err) {
    console.error("Failed to load actresses:", err);
  }
}

function actressMatchesSearch(actress) {
  const q = actressSearchInput ? actressSearchInput.value.trim().toLowerCase() : "";
  return !q || actress.name.toLowerCase().includes(q) || (actress.otherNames || []).some((n) => n.toLowerCase().includes(q));
}

function renderActressCard(a) {
  const src = buildActressImageSrc(a.cachedImage, a.id);
  const counts = actressEntryCounts.get(a.id);
  return `
      <div class="actress-tile" data-id="${a.id}" tabindex="0" draggable="${actressGroupedView}">
        <div class="actress-tile-thumb-wrap">
          ${src
            ? `<img class="actress-tile-thumb" src="${src}" alt="" draggable="false" loading="lazy" onerror="this.style.display='none'" />`
            : `<div class="actress-tile-placeholder">🎭</div>`}
          <button class="actress-tile-fav${a.isFavorite ? " actress-tile-fav--active" : ""}" data-action="toggle-favorite" data-id="${a.id}" title="${a.isFavorite ? t("Remove from favorites") : t("Add to favorites")}" type="button">${a.isFavorite ? "★" : "☆"}</button>
          <div class="actress-tile-quick-actions">
            <div class="actress-tile-count-action">
              <span class="actress-tile-entry-count" data-actress-count="downloaded" data-id="${a.id}" title="${t("Downloaded entries")}">${counts ? counts.downloaded : "…"}</span>
              <button class="actress-tile-quick-action" data-action="open-downloaded" data-id="${a.id}" title="${t("Open in Downloaded")}" type="button">📥</button>
            </div>
            <div class="actress-tile-count-action">
              <span class="actress-tile-entry-count" data-actress-count="results" data-id="${a.id}" title="${t("Results entries")}">${counts ? counts.results : "…"}</span>
              <button class="actress-tile-quick-action" data-action="open-results" data-id="${a.id}" title="${t("Open in Results")}" type="button">📊</button>
            </div>
            <button class="actress-tile-quick-action" data-action="run-search" data-id="${a.id}" title="${t("Search forums")}" type="button">🔍</button>
          </div>
        </div>
        <div class="actress-tile-name">${esc(a.name)}</div>
      </div>`;
}

function renderActressTiles() {
  closeActressContextMenu();
  const visible = actressItems.filter(actressMatchesSearch).sort(compareActressCards);

  actressCountEl.textContent = visible.length ? t("{count} actress(es)", { count: visible.length }) : "";

  if (actressItems.length === 0 && !actressGroupedView) {
    actressContainer.innerHTML = `<div class="empty-state">${esc(t('No actresses yet. Click "New actress" to add one.'))}</div>`;
    return;
  }
  if (visible.length === 0 && !actressGroupedView) {
    actressContainer.innerHTML = `<div class="empty-state">${esc(t("No actresses match the current search."))}</div>`;
    return;
  }

  if (!actressGroupedView) {
    actressContainer.className = "actress-grid";
    actressContainer.innerHTML = visible.map(renderActressCard).join("");
    return;
  }

  actressContainer.className = "actress-groups";
  actressContainer.innerHTML = actressGroups
    .map((group) => {
      const groupActresses = visible.filter((actress) => actress.groupId === group.id);
      const groupTotal = actressItems.filter((actress) => actress.groupId === group.id).length;
      const emptyText = groupTotal === 0 ? t("Drag actresses here") : t("No actresses match the current search in this group.");
      return `<section class="actress-group-section" data-group-id="${group.id}">
        <div class="actress-group-header">
          <div class="actress-group-title">${esc(group.name)}</div>
          <span class="actress-group-count">${groupTotal}</span>
          <button class="btn btn-small" data-action="edit-group" data-group-id="${group.id}" title="${t("Rename group")}" type="button">✏️</button>
          ${group.isDefault ? "" : `<button class="btn btn-small btn-danger" data-action="delete-group" data-group-id="${group.id}" title="${t("Delete group")}" type="button">🗑</button>`}
        </div>
        ${groupActresses.length ? `<div class="actress-grid">${groupActresses.map(renderActressCard).join("")}</div>` : `<div class="actress-group-empty">${esc(emptyText)}</div>`}
      </section>`;
    })
    .join("");
}

async function toggleActressFavorite(id) {
  try {
    const res = await fetch("/api/actresses/item/favorite", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (!res.ok) return;
    const data = await res.json();
    const item = actressItems.find((a) => a.id === id);
    if (item) item.isFavorite = data.isFavorite;
    renderActressTiles();
  } catch (err) {
    console.error("Failed to toggle favorite:", err);
  }
}

async function createActressGroup() {
  openActressGroupModal(null);
}

function openActressGroupModal(group) {
  actressGroupModalId = group ? group.id : null;
  actressGroupModalTitle.textContent = group ? t("Rename group") : t("➕ New group");
  actressGroupNameInput.value = group ? group.name : "";
  actressGroupModalStatus.textContent = "";
  actressGroupModalStatus.className = "status-msg";
  actressGroupModal.hidden = false;
  setTimeout(() => actressGroupNameInput.focus(), 0);
}

function closeActressGroupModal() {
  actressGroupModal.hidden = true;
  actressGroupModalId = null;
}

async function saveActressGroup() {
  const name = actressGroupNameInput.value.trim();
  if (!name) {
    actressGroupModalStatus.textContent = t("Group name is required");
    actressGroupModalStatus.className = "status-msg error";
    actressGroupNameInput.focus();
    return;
  }
  actressGroupSaveBtn.disabled = true;
  actressGroupCancelBtn.disabled = true;
  actressGroupModalStatus.textContent = t("Saving...");
  actressGroupModalStatus.className = "status-msg";
  try {
    const res = await fetch("/api/actresses/groups", {
      method: actressGroupModalId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(actressGroupModalId ? { id: actressGroupModalId, name } : { name }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || "Failed to save group");
    }
    await loadActresses();
    closeActressGroupModal();
  } catch (err) {
    actressGroupModalStatus.textContent = `Error: ${err.message}`;
    actressGroupModalStatus.className = "status-msg error";
  } finally {
    actressGroupSaveBtn.disabled = false;
    actressGroupCancelBtn.disabled = false;
  }
}

function renameActressGroup(id) {
  const group = actressGroups.find((candidate) => candidate.id === id);
  if (!group) return;
  openActressGroupModal(group);
}

async function deleteActressGroup(id) {
  const group = actressGroups.find((candidate) => candidate.id === id);
  if (!group || group.isDefault) return;
  if (!confirm(t("Delete this group? Actresses in it will be moved to the default group."))) return;
  try {
    const res = await fetch(`/api/actresses/groups?id=${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || "Failed to delete group");
    }
    await loadActresses();
  } catch (err) {
    alert(err.message);
  }
}

async function moveActressToGroup(id, groupId) {
  const actress = actressItems.find((item) => item.id === id);
  if (!actress || actress.groupId === groupId) return;
  try {
    const res = await fetch("/api/actresses/item", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, groupId }),
    });
    if (!res.ok) throw new Error("Failed to move actress");
    actress.groupId = groupId;
    renderActressTiles();
    populateActressFilterOptions();
  } catch (err) {
    console.error("Failed to move actress:", err);
    alert(t("Failed to move actress"));
  }
}

// Keep the menu outside the scrolling tab so it is never clipped by the list.
const actressContextMenu = document.createElement("div");
actressContextMenu.className = "actress-context-menu";
actressContextMenu.setAttribute("role", "menu");
actressContextMenu.hidden = true;
document.body.appendChild(actressContextMenu);
let actressContextTarget = null;

function closeActressContextMenu(restoreFocus = false) {
  actressContextMenu.hidden = true;
  if (restoreFocus && actressContextTarget?.isConnected) actressContextTarget.focus({ preventScroll: true });
  actressContextTarget = null;
}

function openActressMoveSubmenu() {
  const submenu = actressContextMenu.querySelector(".actress-move-submenu");
  submenu.hidden = false;
  actressContextMenu.querySelector("[aria-haspopup]").setAttribute("aria-expanded", "true");
  const menuRect = actressContextMenu.getBoundingClientRect();
  actressContextMenu.classList.toggle("actress-context-menu--left", menuRect.right + submenu.offsetWidth > window.innerWidth - 8);
  submenu.style.top = `${Math.min(0, window.innerHeight - 8 - menuRect.top - submenu.offsetHeight)}px`;
}

actressContainer.addEventListener("contextmenu", (event) => {
  const tile = event.target.closest(".actress-tile");
  if (!tile) return;
  const actress = actressItems.find((item) => item.id === Number(tile.dataset.id));
  if (!actress) return;
  event.preventDefault();
  closeActressContextMenu();
  actressContextTarget = tile;
  actressContextMenu.dataset.actressId = String(actress.id);
  actressContextMenu.classList.remove("actress-context-menu--left");
  actressContextMenu.innerHTML = `<button type="button" role="menuitem" aria-haspopup="menu" aria-expanded="false">${esc(t("Move to…"))}<span aria-hidden="true">▸</span></button>
    <div class="actress-move-submenu" role="menu" aria-label="${esc(t("Move to…"))}" hidden>${actressGroups.map((group) =>
      `<button type="button" role="menuitem" data-move-group="${group.id}" ${group.id === actress.groupId ? 'disabled aria-current="true"' : ""}><span>${esc(group.name)}</span>${group.id === actress.groupId ? '<span aria-hidden="true">✓</span>' : ""}</button>`).join("")}</div>`;
  actressContextMenu.hidden = false;
  const rect = tile.getBoundingClientRect();
  const x = event.clientX || rect.left;
  const y = event.clientY || rect.top;
  actressContextMenu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - actressContextMenu.offsetWidth - 8))}px`;
  actressContextMenu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - actressContextMenu.offsetHeight - 8))}px`;
  const trigger = actressContextMenu.querySelector("[aria-haspopup]");
  trigger.addEventListener("pointerenter", openActressMoveSubmenu);
  trigger.focus({ preventScroll: true });
});

actressContextMenu.addEventListener("click", (event) => {
  const groupButton = event.target.closest("[data-move-group]");
  if (groupButton && !groupButton.disabled) {
    const id = Number(actressContextMenu.dataset.actressId);
    const groupId = Number(groupButton.dataset.moveGroup);
    closeActressContextMenu(true);
    moveActressToGroup(id, groupId);
  } else if (event.target.closest("[aria-haspopup]")) {
    openActressMoveSubmenu();
  }
});

actressContextMenu.addEventListener("keydown", (event) => {
  if (event.key === "ArrowRight") {
    event.preventDefault();
    openActressMoveSubmenu();
    actressContextMenu.querySelector("[data-move-group]:not(:disabled)")?.focus();
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    actressContextMenu.querySelector(".actress-move-submenu").hidden = true;
    const trigger = actressContextMenu.querySelector("[aria-haspopup]");
    trigger.setAttribute("aria-expanded", "false");
    trigger.focus();
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    openActressMoveSubmenu();
    const buttons = [...actressContextMenu.querySelectorAll("[data-move-group]:not(:disabled)")];
    const index = buttons.indexOf(document.activeElement);
    buttons[(index + (event.key === "ArrowDown" ? 1 : buttons.length - 1)) % buttons.length]?.focus();
  } else if (event.key === "Escape" || event.key === "Tab") {
    closeActressContextMenu(event.key === "Escape");
  }
});
document.addEventListener("pointerdown", (event) => {
  if (!actressContextMenu.contains(event.target)) closeActressContextMenu();
});
document.addEventListener("scroll", (event) => {
  if (!actressContextMenu.contains(event.target)) closeActressContextMenu();
}, true);
window.addEventListener("resize", () => closeActressContextMenu());

// Native page edge scrolling no longer reaches this tab's independent scroll area.
const actressScrollPane = document.getElementById("tab-actress");
let actressDragScrollFrame = null;
let actressDragPointer = null;
let actressDragScrollTime = null;

function stopActressDragScroll() {
  if (actressDragScrollFrame !== null) cancelAnimationFrame(actressDragScrollFrame);
  actressDragScrollFrame = null;
  actressDragPointer = null;
  actressDragScrollTime = null;
}

function scrollDuringActressDrag(time) {
  actressDragScrollFrame = null;
  if (draggedActressId === null || !actressDragPointer) return;
  const rect = actressScrollPane.getBoundingClientRect();
  const { x, y } = actressDragPointer;
  const elapsed = Math.min(32, actressDragScrollTime === null ? 16 : time - actressDragScrollTime);
  actressDragScrollTime = time;
  if (x >= rect.left && x <= rect.right && y >= rect.top - 32 && y <= rect.bottom + 32) {
    const edge = Math.min(56, rect.height / 3);
    const speed = y < rect.top + edge ? -Math.min(1, (rect.top + edge - y) / edge)
      : y > rect.bottom - edge ? Math.min(1, (y - rect.bottom + edge) / edge) : 0;
    actressScrollPane.scrollTop += speed * elapsed * 0.7;
  }
  actressDragScrollFrame = requestAnimationFrame(scrollDuringActressDrag);
}

document.addEventListener("dragover", (event) => {
  if (draggedActressId === null) return;
  actressDragPointer = { x: event.clientX, y: event.clientY };
  if (actressDragScrollFrame === null) actressDragScrollFrame = requestAnimationFrame(scrollDuringActressDrag);
});
function finishActressDrag() {
  stopActressDragScroll();
  actressContainer.querySelectorAll(".actress-tile--dragging, .actress-group-section--drag-over").forEach((element) => {
    element.classList.remove("actress-tile--dragging", "actress-group-section--drag-over");
  });
  draggedActressId = null;
  setTimeout(() => { suppressNextActressClick = false; }, 0);
}

document.addEventListener("drop", finishActressDrag);
document.addEventListener("dragend", finishActressDrag);
document.addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) stopActressDragScroll();
});

btnNewActressGroup.addEventListener("click", createActressGroup);
actressGroupSaveBtn.addEventListener("click", saveActressGroup);
actressGroupCancelBtn.addEventListener("click", closeActressGroupModal);
actressGroupModalClose.addEventListener("click", closeActressGroupModal);
actressGroupModal.addEventListener("click", (e) => {
  if (e.target === actressGroupModal) closeActressGroupModal();
});
actressGroupNameInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    saveActressGroup();
  }
});
actressSortSelect.addEventListener("change", async () => {
  const previous = actressSortMode;
  actressSortMode = actressSortSelect.value;
  actressSortSelect.disabled = true;
  renderActressTiles();
  try {
    await saveConfigPatch({ actressSort: actressSortMode });
    if (config) config.actressSort = actressSortMode;
  } catch (error) {
    actressSortMode = previous;
    actressSortSelect.value = previous;
    renderActressTiles();
    alert(error.message);
  } finally {
    actressSortSelect.disabled = false;
  }
});

actressGroupedToggle.addEventListener("change", async () => {
  const previous = actressGroupedView;
  actressGroupedView = actressGroupedToggle.checked;
  actressGroupedToggle.disabled = true;
  renderActressTiles();
  populateActressFilterOptions();
  try {
    await saveConfigPatch({ actressGrouped: actressGroupedView });
    if (config) config.actressGrouped = actressGroupedView;
  } catch (err) {
    actressGroupedView = previous;
    actressGroupedToggle.checked = previous;
    renderActressTiles();
    populateActressFilterOptions();
    alert(err.message);
  } finally {
    actressGroupedToggle.disabled = false;
  }
});

actressContainer.addEventListener("click", (e) => {
  if (suppressNextActressClick) {
    suppressNextActressClick = false;
    return;
  }
  const editGroupBtn = e.target.closest("[data-action='edit-group']");
  if (editGroupBtn) {
    e.stopPropagation();
    renameActressGroup(parseInt(editGroupBtn.dataset.groupId, 10));
    return;
  }
  const deleteGroupBtn = e.target.closest("[data-action='delete-group']");
  if (deleteGroupBtn) {
    e.stopPropagation();
    deleteActressGroup(parseInt(deleteGroupBtn.dataset.groupId, 10));
    return;
  }
  const favBtn = e.target.closest("[data-action='toggle-favorite']");
  if (favBtn) {
    e.stopPropagation();
    toggleActressFavorite(parseInt(favBtn.dataset.id, 10));
    return;
  }
  const quickBtn = e.target.closest(
    "[data-action='open-downloaded'], [data-action='open-results'], [data-action='run-search']",
  );
  if (quickBtn) {
    e.stopPropagation();
    const actress = actressItems.find((a) => a.id === parseInt(quickBtn.dataset.id, 10));
    if (!actress) return;
    if (quickBtn.dataset.action === "open-downloaded") openActressInDownloaded(actress);
    else if (quickBtn.dataset.action === "open-results") openActressInResults(actress);
    else if (quickBtn.dataset.action === "run-search") searchForActress(actress);
    return;
  }
  const tile = e.target.closest(".actress-tile");
  if (!tile) return;
  const id = parseInt(tile.dataset.id, 10);
  const actress = actressItems.find((a) => a.id === id);
  if (actress) openActressModal(actress);
});

actressContainer.addEventListener("dragstart", (e) => {
  const tile = e.target.closest(".actress-tile[draggable='true']");
  if (!tile) return;
  closeActressContextMenu();
  draggedActressId = parseInt(tile.dataset.id, 10);
  suppressNextActressClick = true;
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", String(draggedActressId));
  e.dataTransfer.setDragImage(tile, tile.offsetWidth / 2, 24);
  tile.classList.add("actress-tile--dragging");
});

actressContainer.addEventListener("dragover", (e) => {
  if (!actressGroupedView || draggedActressId === null) return;
  const section = e.target.closest(".actress-group-section");
  if (!section) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  section.classList.add("actress-group-section--drag-over");
});

actressContainer.addEventListener("dragleave", (e) => {
  const section = e.target.closest(".actress-group-section");
  if (section && !section.contains(e.relatedTarget)) section.classList.remove("actress-group-section--drag-over");
});

actressContainer.addEventListener("drop", (e) => {
  if (!actressGroupedView) return;
  const section = e.target.closest(".actress-group-section");
  if (!section) return;
  e.preventDefault();
  section.classList.remove("actress-group-section--drag-over");
  const id = draggedActressId ?? parseInt(e.dataTransfer.getData("text/plain"), 10);
  const groupId = parseInt(section.dataset.groupId, 10);
  if (Number.isInteger(id) && Number.isInteger(groupId)) moveActressToGroup(id, groupId);
});

if (actressSearchInput) {
  let actressSearchDebounce = null;
  actressSearchInput.addEventListener("input", () => {
    if (actressSearchDebounce) clearTimeout(actressSearchDebounce);
    actressSearchDebounce = setTimeout(renderActressTiles, 150);
  });
}

btnNewActress.addEventListener("click", () => openActressModal(null));

// --- Actress: New/Edit modal ---

const actressModal = document.getElementById("actress-modal");
const actressModalTitle = document.getElementById("actress-modal-title");
const actressIdInput = document.getElementById("actress-id");
const actressNameInput = document.getElementById("actress-name");
const actressOtherNamesList = document.getElementById("actress-other-names-list");
const actressOtherNameInput = document.getElementById("actress-other-name-input");
const actressAddOtherNameBtn = document.getElementById("actress-add-other-name");
const actressModalFavoriteBtn = document.getElementById("actress-modal-favorite");
const actressPrimaryNameActions = document.getElementById("actress-primary-name-actions");
const actressImageWrap = document.getElementById("actress-image-wrap");
const actressImageImg = document.getElementById("actress-image-img");
const actressImagePlaceholder = document.getElementById("actress-image-placeholder");
const actressImageUrlInput = document.getElementById("actress-image-url");
const actressApplyImageBtn = document.getElementById("actress-apply-image");
const actressChooseImageBtn = document.getElementById("actress-choose-image");
const actressImageUpload = document.getElementById("actress-image-upload");
const actressClearImageBtn = document.getElementById("actress-clear-image");
const actressImageStatus = document.getElementById("actress-image-status");
const actressModalStatus = document.getElementById("actress-modal-status");
const actressSaveBtn = document.getElementById("actress-save");
const actressCancelBtn = document.getElementById("actress-cancel");
const actressCloseBtn = document.getElementById("actress-modal-close");
const actressDeleteBtn = document.getElementById("actress-delete");

let actressModalId = null; // null while the actress hasn't been persisted yet
let actressModalOtherNames = [];
let actressModalIsFavorite = false;
let actressModalCachedImage = null;
let actressModalPostImage = null; // source URL behind the current cachedImage
let actressModalPendingImageUrl = null; // remote URL previewed from web search, not yet resolved/downloaded
let actressModalPendingImageData = null; // local file previewed until Save
let actressModalWasNewRecord = false; // true if this session's record was auto-created (no id when opened)
let actressModalOriginalPostImage = null; // server postImage at open time, to revert to on cancel
let actressModalOriginalCachedImage = null;
let actressModalSession = 0;

function renderActressModalFavorite() {
  actressModalFavoriteBtn.textContent = actressModalIsFavorite ? "★" : "☆";
  actressModalFavoriteBtn.classList.toggle("actress-tile-fav--active", actressModalIsFavorite);
  const label = t(actressModalIsFavorite ? "Remove from favorites" : "Add to favorites");
  actressModalFavoriteBtn.title = label;
  actressModalFavoriteBtn.setAttribute("aria-label", label);
  actressModalFavoriteBtn.setAttribute("aria-pressed", String(actressModalIsFavorite));
}

actressModalFavoriteBtn.addEventListener("click", () => {
  actressModalIsFavorite = !actressModalIsFavorite;
  renderActressModalFavorite();
});

function actressNameActionsHtml() {
  return [["downloaded", "📥", "Open in Downloaded"], ["results", "📊", "Open in Results"], ["search", "🔍", "Search forums"]]
    .map(([destination, icon, label]) => `<button class="btn btn-small" type="button" data-name-destination="${destination}" title="${esc(t(label))}" aria-label="${esc(t(label))}">${icon}</button>`).join("");
}

async function searchActressModalName(name, destination) {
  name = name.trim();
  if (!name) return;
  await discardActressModalChanges();
  if (destination === "downloaded") {
    downloadedSearchInput.value = name;
    if (downloadedFilterActress) downloadedFilterActress.value = "";
    switchToTab("downloaded");
    await loadDownloadedItems();
  } else if (destination === "results") {
    searchInput.value = name;
    if (filterActress) filterActress.value = "";
    switchToTab("results");
  } else if (destination === "search") {
    switchToTab("search");
    searchQuery.value = name;
    await performSearch();
  }
}

actressPrimaryNameActions.innerHTML = actressNameActionsHtml();
actressPrimaryNameActions.addEventListener("click", (event) => {
  const button = event.target.closest("[data-name-destination]");
  if (button) searchActressModalName(actressNameInput.value, button.dataset.nameDestination);
});

function renderActressOtherNames() {
  actressOtherNamesList.innerHTML = "";
  actressModalOtherNames.forEach((name, i) => {
    const div = document.createElement("div");
    div.className = "actress-alias-row";
    div.innerHTML = `<div class="actress-name-actions">${actressNameActionsHtml()}</div><span>${esc(name)}</span><button class="btn btn-small btn-danger" data-remove-other-name="${i}" type="button">✕</button>`;
    div.querySelectorAll("[data-name-destination]").forEach((button) => {
      button.addEventListener("click", () => searchActressModalName(name, button.dataset.nameDestination));
    });
    div.querySelector("[data-remove-other-name]").addEventListener("click", () => {
      actressModalOtherNames.splice(i, 1);
      renderActressOtherNames();
    });
    actressOtherNamesList.appendChild(div);
  });
}

actressAddOtherNameBtn.addEventListener("click", () => {
  const name = actressOtherNameInput.value.trim();
  if (!name) return;
  if (actressModalOtherNames.some((n) => n.toLowerCase() === name.toLowerCase())) {
    actressOtherNameInput.value = "";
    return;
  }
  actressModalOtherNames.push(name);
  actressOtherNameInput.value = "";
  renderActressOtherNames();
});
actressOtherNameInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    actressAddOtherNameBtn.click();
  }
});

function updateActressImagePreview() {
  if (actressModalPendingImageData) {
    actressImageImg.src = actressModalPendingImageData;
    actressImageImg.style.display = "block";
    actressImagePlaceholder.style.display = "none";
    return;
  }
  // A web search result that hasn't been resolved/downloaded yet takes
  // priority: preview it straight from the internet until Save or
  // Download/Resolve pulls down a local copy.
  if (actressModalPendingImageUrl) {
    actressImageImg.src = actressModalPendingImageUrl;
    actressImageImg.style.display = "block";
    actressImagePlaceholder.style.display = "none";
    return;
  }
  const src = buildActressImageSrc(actressModalCachedImage);
  if (src) {
    // The cached filename is a hash of the actress id, not the image
    // content, so it can stay identical across a lookup that replaces the
    // picture. Bust the cache (both the <img> no-op-on-same-src behavior
    // and the server's Cache-Control header) so the new image actually shows.
    actressImageImg.src = `${src}?t=${Date.now()}`;
    actressImageImg.style.display = "block";
    actressImagePlaceholder.style.display = "none";
  } else {
    actressImageImg.removeAttribute("src");
    actressImageImg.style.display = "none";
    actressImagePlaceholder.style.display = "block";
  }
}

// Opens the modal for a known actress (edit), or a blank/prefilled draft
// (create) when `actress` is null. `prefillName` seeds the Name field when
// creating from an unresolved Cast link.
function openActressModal(actress, prefillName) {
  actressModalSession++;
  actressChooseImageBtn.disabled = actressApplyImageBtn.disabled = actressClearImageBtn.disabled = false;
  actressModalPendingImageData = null;
  actressImageUpload.value = "";
  actressModalId = actress ? actress.id : null;
  actressModalIsFavorite = actress?.isFavorite ?? false;
  renderActressModalFavorite();
  actressModalOtherNames = actress ? actress.otherNames.slice() : [];
  actressModalCachedImage = actress ? actress.cachedImage : null;
  actressModalPostImage = actress ? actress.postImage : null;
  actressModalPendingImageUrl = null;
  actressModalWasNewRecord = !actress;
  actressModalOriginalPostImage = actress ? actress.postImage : null;
  actressModalOriginalCachedImage = actress ? actress.cachedImage : null;

  actressIdInput.value = actressModalId ? String(actressModalId) : "";
  actressModalTitle.textContent = actress ? t("🎭 Actress") : t("🎭 New actress");
  actressDeleteBtn.hidden = !actress;
  actressNameInput.value = actress ? actress.name : prefillName || "";
  actressImageUrlInput.value = "";
  renderActressOtherNames();
  updateActressImagePreview();
  actressImageStatus.textContent = "";
  actressImageStatus.className = "status-msg";
  actressModalStatus.textContent = "";
  actressModalStatus.className = "status-msg";
  actressSaveBtn.disabled = false;
  actressCancelBtn.disabled = false;
  actressModal.hidden = false;
  setTimeout(() => actressNameInput.focus(), 0);
}

function closeActressModal() {
  actressModalSession++;
  actressModalPendingImageData = null;
  actressImageUpload.value = "";
  actressModal.hidden = true;
  actressModalId = null;
  actressModalOtherNames = [];
  actressModalCachedImage = null;
  actressModalPostImage = null;
  actressModalPendingImageUrl = null;
  actressModalWasNewRecord = false;
  actressModalOriginalPostImage = null;
  actressModalOriginalCachedImage = null;
}

// Web search / "Apply URL" / "Clear" all PATCH the record straight away
// (see applyActressImageUrl / actressClearImageBtn below), instead of
// waiting for Save. So cancelling the dialog has to actively undo that:
// either delete the record if it only exists because this session
// auto-created it, or revert its image back to what it was when opened.
// Note: the cached filename is a hash of the actress id, so it stays
// identical across a lookup that swaps in a different photo — compare
// postImage (the source URL) instead, since that's what actually changes.
async function discardActressModalChanges() {
  if (actressModalWasNewRecord && actressModalId) {
    try {
      await fetch(`/api/actresses/item?id=${actressModalId}`, { method: "DELETE" });
    } catch {
      // best-effort cleanup; nothing more we can do here
    }
    await loadActresses();
  } else if (actressModalId && (actressModalPostImage !== actressModalOriginalPostImage
    || actressModalCachedImage !== actressModalOriginalCachedImage)) {
    try {
      const fields = { id: actressModalId, postImageUrl: actressModalOriginalPostImage };
      // An uploaded picture has no source URL. Its unique cache file remains
      // available even after Download/Resolve or Remove image changes the record.
      if (!actressModalOriginalPostImage && actressModalOriginalCachedImage) {
        const original = await fetch(buildActressImageSrc(actressModalOriginalCachedImage));
        if (!original.ok) throw new Error("Failed to restore original picture");
        fields.imageData = await readImageFile(await original.blob());
        delete fields.postImageUrl;
      }
      await fetch("/api/actresses/item", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      actressImageCacheBust.set(actressModalId, Date.now());
    } catch {
      // best-effort revert; nothing more we can do here
    }
    await loadActresses();
  }
  closeActressModal();
}

actressCloseBtn.addEventListener("click", discardActressModalChanges);
actressCancelBtn.addEventListener("click", discardActressModalChanges);
actressModal.addEventListener("click", (e) => {
  if (e.target === actressModal) discardActressModalChanges();
});

async function createActressRecord(name, otherNames, postImageUrl, imageData) {
  const body = { name, otherNames, isFavorite: actressModalIsFavorite };
  if (imageData) body.imageData = imageData;
  else if (postImageUrl) body.postImageUrl = postImageUrl;
  const res = await fetch("/api/actresses", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) return null;
  return await res.json();
}

async function applyActressImageUrl(url) {
  if (!url) {
    actressImageStatus.textContent = t("Enter a URL first");
    actressImageStatus.className = "status-msg error";
    return;
  }
  const name = actressNameInput.value.trim();
  if (!name) {
    actressImageStatus.textContent = t("Enter a name first");
    actressImageStatus.className = "status-msg error";
    return;
  }

  actressImageStatus.textContent = t("Resolving & downloading...");
  actressImageStatus.className = "status-msg";
  actressApplyImageBtn.disabled = true;
  actressClearImageBtn.disabled = true;
  actressChooseImageBtn.disabled = true;
  try {
    if (!actressModalId) {
      // Not yet persisted — create the bare record now so the image PATCH
      // below has an id to attach to, then switch this dialog into edit mode.
      const created = await createActressRecord(name, actressModalOtherNames);
      if (!created) throw new Error("Failed to create actress");
      actressModalId = created.id;
      actressIdInput.value = String(actressModalId);
      actressModalTitle.textContent = t("🎭 Actress");
      actressDeleteBtn.hidden = false;
    }
    const res = await fetch("/api/actresses/item", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: actressModalId, postImageUrl: url }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    actressModalCachedImage = data.cachedImage || null;
    actressModalPostImage = data.postImage || null;
    actressModalPendingImageUrl = null; // now backed by a local cached copy
    actressModalPendingImageData = null;
    actressImageCacheBust.set(actressModalId, Date.now());
    updateActressImagePreview();
    actressImageStatus.textContent = actressModalCachedImage ? t("✅ Image updated") : t("⚠️ Couldn't resolve — original kept");
    actressImageStatus.className = "status-msg " + (actressModalCachedImage ? "success" : "error");
    await loadActresses();
  } catch (err) {
    actressImageStatus.textContent = `Error: ${err.message}`;
    actressImageStatus.className = "status-msg error";
  } finally {
    actressApplyImageBtn.disabled = false;
    actressClearImageBtn.disabled = false;
    actressChooseImageBtn.disabled = false;
  }
}

actressApplyImageBtn.addEventListener("click", () => applyActressImageUrl(actressImageUrlInput.value.trim()));

actressChooseImageBtn.addEventListener("click", () => actressImageUpload.click());
actressImageUpload.addEventListener("change", async () => {
  const file = actressImageUpload.files[0];
  if (!file) return;
  actressChooseImageBtn.disabled = actressApplyImageBtn.disabled = actressClearImageBtn.disabled = true;
  actressSaveBtn.disabled = actressCancelBtn.disabled = true;
  const session = actressModalSession;
  try {
    const imageData = await readImageFile(file);
    if (actressModal.hidden || actressModalSession !== session) return;
    actressModalPendingImageData = imageData;
    actressModalPendingImageUrl = null;
    actressImageUrlInput.value = "";
    updateActressImagePreview();
    actressImageStatus.textContent = t("Picture selected. Save to apply.");
    actressImageStatus.className = "status-msg success";
  } catch (error) {
    if (actressModalSession !== session) return;
    actressImageStatus.textContent = error.message;
    actressImageStatus.className = "status-msg error";
  } finally {
    if (actressModalSession === session) {
      actressChooseImageBtn.disabled = actressApplyImageBtn.disabled = actressClearImageBtn.disabled = false;
      actressSaveBtn.disabled = actressCancelBtn.disabled = false;
      actressImageUpload.value = "";
    }
  }
});

actressClearImageBtn.addEventListener("click", async () => {
  actressModalPendingImageData = null;
  actressImageUrlInput.value = "";
  actressModalPendingImageUrl = null;
  if (!actressModalId) {
    actressModalCachedImage = null;
    actressModalPostImage = null;
    updateActressImagePreview();
    return;
  }
  try {
    const res = await fetch("/api/actresses/item", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: actressModalId, postImageUrl: null }),
    });
    if (!res.ok) throw new Error("Failed to clear image");
    actressModalCachedImage = null;
    actressModalPostImage = null;
    actressImageCacheBust.set(actressModalId, Date.now());
    updateActressImagePreview();
    actressImageStatus.textContent = t("Image cleared");
    actressImageStatus.className = "status-msg success";
    await loadActresses();
  } catch (err) {
    actressImageStatus.textContent = `Error: ${err.message}`;
    actressImageStatus.className = "status-msg error";
  }
});

actressSaveBtn.addEventListener("click", async () => {
  const name = actressNameInput.value.trim();
  if (!name) {
    actressModalStatus.textContent = t("Name is required");
    actressModalStatus.className = "status-msg error";
    return;
  }

  actressSaveBtn.disabled = true;
  actressCancelBtn.disabled = true;
  actressModalStatus.textContent = t("Saving...");
  actressModalStatus.className = "status-msg";
  try {
    if (actressModalId) {
      const fields = { id: actressModalId, name, otherNames: actressModalOtherNames, isFavorite: actressModalIsFavorite };
      // A web-search photo is only previewed from the internet until now —
      // saving is what actually resolves and downloads a local copy of it.
      if (actressModalPendingImageData) fields.imageData = actressModalPendingImageData;
      else if (actressModalPendingImageUrl) fields.postImageUrl = actressModalPendingImageUrl;
      const res = await fetch("/api/actresses/item", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Save failed");
      if (fields.postImageUrl || fields.imageData) actressImageCacheBust.set(actressModalId, Date.now());
    } else {
      const created = await createActressRecord(name, actressModalOtherNames, actressModalPendingImageUrl, actressModalPendingImageData);
      if (!created) throw new Error("Save failed");
    }
    await loadActresses();
    closeActressModal();
  } catch (err) {
    actressModalStatus.textContent = `Error: ${err.message}`;
    actressModalStatus.className = "status-msg error";
  } finally {
    actressSaveBtn.disabled = false;
    actressCancelBtn.disabled = false;
  }
});

actressDeleteBtn.addEventListener("click", async () => {
  if (!actressModalId) return;
  if (!confirm(t("Delete this actress? This cannot be undone."))) return;
  try {
    const res = await fetch(`/api/actresses/item?id=${actressModalId}`, { method: "DELETE" });
    const data = await res.json();
    if (data.deleted) {
      await loadActresses();
      closeActressModal();
    }
  } catch (err) {
    actressModalStatus.textContent = `Error: ${err.message}`;
    actressModalStatus.className = "status-msg error";
  }
});

// --- Actress: External lookup (Boobpedia, IAFD, etc.) ---
// Each source gets its own globe button; clicking one queries that provider
// directly using the current Name field and applies the top match.

const actressLookupButtons = [
  { el: document.getElementById("actress-lookup-open"), provider: "boobpedia", label: "Boobpedia" },
  { el: document.getElementById("actress-lookup-open-iafd"), provider: "iafd", label: "IAFD" },
];

// Merges fetched details into the modal fields. The fetched name always
// becomes the primary name (even if it differs from what's currently in the
// field); the name it replaces is folded into "other names" alongside any
// aliases the provider returned, so no name is lost.
async function applyActressLookupDetails(details, providerId) {
  const previousName = actressNameInput.value.trim();
  if (details.name) actressNameInput.value = details.name;

  const namesToMerge = [...(details.otherNames || [])];
  if (previousName && details.name && previousName.toLowerCase() !== details.name.toLowerCase()) {
    namesToMerge.push(previousName);
  }
  for (const alias of namesToMerge) {
    const lower = alias.toLowerCase();
    if (lower === (details.name || "").toLowerCase()) continue;
    if (!actressModalOtherNames.some((n) => n.toLowerCase() === lower)) {
      actressModalOtherNames.push(alias);
    }
  }
  renderActressOtherNames();
  if (details.imageUrl) {
    actressImageUrlInput.value = details.imageUrl;
    actressModalPendingImageUrl = details.imageUrl;
    actressModalPendingImageData = null;
    if (providerId === "iafd") {
      // IAFD can block direct renderer image loads. Use the downloader's
      // browser fallback immediately, just as Download / Resolve does.
      await applyActressImageUrl(details.imageUrl);
    } else {
      updateActressImagePreview();
      actressImageStatus.textContent = "Previewing from the web — Save or Download/Resolve to store a local copy";
      actressImageStatus.className = "status-msg";
    }
  }
}

async function runActressLookup(providerId, providerLabel) {
  const query = actressNameInput.value.trim();
  if (!query) {
    actressModalStatus.textContent = t("Enter a name first");
    actressModalStatus.className = "status-msg error";
    return;
  }
  actressLookupButtons.forEach(({ el }) => { if (el) el.disabled = true; });
  actressModalStatus.textContent = t("Fetching from {provider}...", { provider: providerLabel });
  actressModalStatus.className = "status-msg";
  try {
    const searchRes = await fetch(
      `/api/actresses/lookup/search?provider=${providerId}&query=${encodeURIComponent(query)}`,
    );
    const searchData = await searchRes.json().catch(() => ({}));
    if (!searchRes.ok) throw new Error(searchData.error || "Search failed");
    const match = (searchData.matches || [])[0];
    if (!match) throw new Error("No matches found");

    const detailsRes = await fetch(
      `/api/actresses/lookup/details?provider=${providerId}&title=${encodeURIComponent(match.title)}`,
    );
    const details = await detailsRes.json().catch(() => ({}));
    if (!detailsRes.ok) throw new Error(details.error || "Failed to fetch details");

    await applyActressLookupDetails(details, providerId);
    const sourceLink = details.sourceUrl
      ? ` — <a href="${esc(details.sourceUrl)}" target="_blank" rel="noopener noreferrer">view page</a>`
      : "";
    actressModalStatus.innerHTML = `✅ Fetched from ${esc(providerLabel)}${sourceLink}`;
    actressModalStatus.className = "status-msg success";
  } catch (err) {
    actressModalStatus.textContent = `Error: ${err.message}`;
    actressModalStatus.className = "status-msg error";
  } finally {
    actressLookupButtons.forEach(({ el }) => { if (el) el.disabled = false; });
  }
}

actressLookupButtons.forEach(({ el, provider, label }) => {
  if (!el) return;
  el.addEventListener("click", () => runActressLookup(provider, label));
});

// --- Actress card quick actions: jump to another tab pre-filtered/searched
// for this actress. ---

function openActressInDownloaded(actress) {
  showDownloadedForActress(actress.id);
}

function openActressInResults(actress) {
  showResultsForActress(actress.id);
}

function searchForActress(actress) {
  switchToTab("search");
  searchQuery.value = actress.name;
  performSearch();
}

// --- Cast links: open (or create) the linked actress from any tab ---

async function openActressByName(name) {
  switchToTab("actress");
  await loadActresses();
  try {
    const res = await fetch(`/api/actresses/find?name=${encodeURIComponent(name)}`);
    const data = res.ok ? await res.json() : { actress: null };
    if (data.actress) {
      openActressModal(data.actress);
    } else {
      openActressModal(null, name);
    }
  } catch {
    openActressModal(null, name);
  }
}

document.addEventListener("click", (e) => {
  const link = e.target.closest("[data-action='cast-link']");
  if (!link) return;
  e.preventDefault();
  const name = link.dataset.actressName || "";
  if (!name) return;
  openActressByName(name);
});
