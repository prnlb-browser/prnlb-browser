const btnRefreshResults = document.getElementById("btn-refresh-results");
const resultCount = document.getElementById("results-count");
const searchInput = document.getElementById("search-input");
const filterForum = document.getElementById("filter-forum");
const filterActress = document.getElementById("filter-actress");
const filterHidden = document.getElementById("filter-hidden");
const resultsContainer = document.getElementById("results-container");
const resultsFilterTags = document.getElementById("results-filter-tags");
const resultsFilterTagsWrap = document.getElementById("results-filter-tags-wrap");
const resultsClearTagsBtn = document.getElementById("results-clear-tags");
const resultsSortBy = document.getElementById("results-sort-by");
const resultsSortDir = document.getElementById("results-sort-dir");
// --- Results ---

let allResultsKnownTags = []; // cached tag vocabulary (shared with Downloaded tab)
// Toolbar tags filter — shared control (see src/core/ui/tags.js) so the
// Results tab behaves identically to the Downloaded tab.
const resultsTagFilter = createTagFilterControl({
  selectEl: resultsFilterTags,
  wrapEl: resultsFilterTagsWrap,
  clearBtnEl: resultsClearTagsBtn,
  onChange: () => loadResults(),
});

async function loadAllResultsKnownTags() {
  try {
    const res = await fetch("/api/results/tags");
    if (!res.ok) return;
    const data = await res.json();
    const tags = Array.isArray(data.tags) ? data.tags : [];
    allResultsKnownTags = tags.map((t) => (typeof t === "string" ? { name: t, color: null } : { name: String(t.name || ""), color: t.color || null }));
    resultsTagFilter.setKnownTags(allResultsKnownTags);
  } catch (err) {
    console.error("Failed to load known tags:", err);
  }
}

async function persistResultTags(topicUrl, tags) {
  try {
    const res = await fetch("/api/results/tags", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topicUrl, tags }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data.tags) ? data.tags : [];
  } catch (err) {
    console.error("Failed to update tags:", err);
    return null;
  }
}

// Remove a single tag from a card in-place without a full re-fetch, and
// roll back on failure.
async function removeTagFromResultCard(card, tagName) {
  if (!card) return;
  const topicUrl = card.dataset.url;
  if (!topicUrl) return;
  const current = decodeTagsDataAttr(card.dataset.tags);
  const next = current.filter((t) => tagNameLower(t) !== tagName.toLowerCase());
  if (next.length === current.length) return;
  const chip = card.querySelector(`.tag-chip[data-tag-name="${cssEscape(tagName)}"]`);
  if (chip) chip.style.opacity = "0.4";
  const updated = await persistResultTags(topicUrl, next);
  if (updated === null) {
    if (chip) chip.style.opacity = "1";
    return;
  }
  card.dataset.tags = JSON.stringify(updated);
  if (chip) chip.remove();
  loadAllResultsKnownTags();
  // Refresh if the removed tag was part of an active filter — the item may
  // no longer satisfy the filter and should disappear from the view.
  if (resultsTagFilter.getActiveFilters().length) loadResults();
}

async function loadForums() {
  try {
    const res = await fetch("/api/forums");
    if (!res.ok) return;
    const forums = await res.json();
    // Keep first "All forums" option
    while (filterForum.options.length > 1) filterForum.remove(1);
    forums.forEach((f) => {
      const opt = document.createElement("option");
      opt.value = f;
      opt.textContent = f;
      filterForum.appendChild(opt);
    });
  } catch {}
}

// Navigation from an Actress card opens exactly the list represented by its count.
function showResultsForActress(id) {
  searchInput.value = "";
  filterForum.value = "";
  resultsTagFilter.clear();
  filterHidden.value = "exclude";
  filterActress.value = `actress:${id}`;
  switchToTab("results");
}

let resultsLoadRequest = 0;
const resultsPerPage = 50;
const resultsMore = document.getElementById("results-more");
const resultsTab = document.getElementById("tab-results");
const loadedResultUrls = new Set();
let resultsTotal = 0;
let resultsNextPage = 1;
let resultsLoading = false;
let resultsQuery = "";
const resultsObserver = new IntersectionObserver(entries => {
  if (entries.some(entry => entry.isIntersecting)) loadResults(true);
}, { root: resultsTab, rootMargin: "0px 0px 600px" });

function observeMoreResults() {
  resultsObserver.disconnect();
  resultsMore.textContent = "";
  if (resultsNextPage && loadedResultUrls.size < resultsTotal) {
    resultsMore.textContent = t("Loading...");
    resultsObserver.observe(resultsMore);
  }
}

function removeLoadedResult(card) {
  if ((resultsLoading && !resultsNextPage) || !card.isConnected || !loadedResultUrls.delete(card.dataset.url)) return loadResults();
  card.remove();
  resultsTotal--;
  // Resume at the partial page and skip cards that are already visible.
  resultsNextPage = Math.floor(loadedResultUrls.size / resultsPerPage) + 1;
  resultCount.textContent = resultCount.textContent.replace(/^\d+/, String(resultsTotal));
  if (!resultsTotal) resultsContainer.innerHTML = `<div class="empty-state">${esc(t("No topics found."))}</div>`;
  // Invalidate a pending append whose offsets predate the removal.
  resultsLoadRequest++;
  resultsLoading = false;
  observeMoreResults();
}

async function loadResults(append = false) {
  // DOM listeners pass an Event when starting a fresh query.
  append = append === true;
  if (append && (!resultsNextPage || resultsLoading || loadedResultUrls.size >= resultsTotal)) return;
  const request = ++resultsLoadRequest;
  resultsLoading = true;
  resultsObserver.disconnect();
  try {
    const q = append ? new URLSearchParams(resultsQuery).get("q") : searchInput.value.trim();
    const forum = filterForum.value;
    const activeTagFilters = resultsTagFilter.getActiveFilters();
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (forum) params.set("forum", forum);
    for (const tag of activeTagFilters) params.append("tag", tag);
    const actressMode = filterActress.value;
    if (actressMode) params.set("actress", actressMode);
    params.set("hidden", filterHidden.value);
    if (resultsSortBy) params.set("sortBy", resultsSortBy.value);
    if (resultsSortDir) params.set("sortDir", resultsSortDir.value);
    if (append) {
      if (params.toString() !== resultsQuery) return loadResults();
    } else {
      resultsNextPage = 0;
      resultsQuery = params.toString();
      resultsMore.textContent = "";
      resultsTab.scrollTop = 0;
    }
    const page = append ? resultsNextPage : 1;
    params.set("page", page);
    params.set("perPage", resultsPerPage);
    const res = await fetch(`/api/results?${params}`);
    if (!res.ok) throw new Error(res.statusText || String(res.status));
    const data = await res.json();
    if (request !== resultsLoadRequest) return;
    if (!append) {
      loadedResultUrls.clear();
      resultsContainer.replaceChildren();
    }
    resultsTotal = data.total;
    resultsNextPage = data.currentPage < data.totalPages ? data.currentPage + 1 : 0;
    const filtered = data.items.filter(topic => !loadedResultUrls.has(topic.topicUrl));
    for (const topic of filtered) {
      if (topic.hidden) hiddenSet.add(topic.topicUrl);
      else hiddenSet.delete(topic.topicUrl);
    }

    resultCount.textContent = `${data.total} ${t("topics")}` + (q ? ` (${t("search")}: "${q}")` : ` ${t("in DB")}`);
    if (forum) resultCount.textContent += ` — ${forum}`;
    if (actressMode === "fav") {
      resultCount.textContent += ` — ${t("★ fav actresses")}`;
    } else if (actressMode.startsWith("actress:")) {
      const actress = actressItems.find((a) => a.id === parseInt(actressMode.slice("actress:".length), 10));
      if (actress) resultCount.textContent += ` — 🎭 ${actress.name}`;
    }
    if (activeTagFilters.length) resultCount.textContent += ` — 🏷️ ${activeTagFilters.join(", ")}`;
    if (!resultsTotal) {
      resultsContainer.innerHTML = `<div class="empty-state">${esc(t("No topics found."))}</div>`;
      return;
    }
    const html = filtered
      .map(
        (topic) => {
          const isHidden = hiddenSet.has(topic.topicUrl);
          const isFav = matchesFavActress(topic);
          const extraClass = isFav ? " result-card--fav" : "";
          const tagsData = encodeTagsDataAttr(topic.tags || []);
          const tagsHtml = renderTagChips(topic.tags || []);
          return `
      <div class="result-card${isHidden ? " result-card--hidden" : ""}${extraClass}" data-url="${esc(topic.topicUrl)}" data-title="${esc(topic.title)}" data-starring="${esc(topic.starring || "")}" data-production-date="${esc(topic.productionDate || "")}" data-duration="${esc(topic.duration || "")}" data-size="${esc(topic.size || "")}" data-post-image="${esc(topic.postImage || "")}" data-comments="${esc(topic.comments || "")}" data-tags="${tagsData}">
        ${topic.postImage ? `<img class="result-thumb" src="${esc(topic.postImage)}" alt="" loading="lazy" onerror="this.style.display='none'" />` : ""}
        <div class="result-info">
          <div class="result-title"><a href="${esc(topic.topicUrl)}" target="_blank">${isFav ? "★ " : ""}${esc(topic.title)}</a></div>
          <div class="result-meta">
            ${topic.sourceForum ? `<div class="result-meta-row result-meta-row--header"><span><span class="label">Forum:</span> <span class="value">${esc(topic.sourceForum)}</span></span></div>` : ""}
            <div class="result-meta-row result-meta-row--details">
              ${topic.starring ? `<span><span class="label">Cast:</span> <span class="value">${renderCastLinks(topic.starring)}</span></span>` : ""}
              ${topic.productionDate ? `<span><span class="label">Date:</span> <span class="value">${esc(topic.productionDate)}</span></span>` : ""}
              ${topic.duration ? `<span><span class="label">Duration:</span> <span class="value">${esc(topic.duration)}</span></span>` : ""}
              ${topic.size ? `<span><span class="label">Size:</span> <span class="value">${esc(topic.size)}</span></span>` : ""}
            </div>
          </div>
          ${topic.comments ? `<div class="item-comments"><span class="label">Comment:</span> ${esc(topic.comments)}</div>` : ""}
          <div class="result-actions">
            <div class="result-actions-menu-wrapper">
              <button class="btn btn-small btn-menu-trigger" data-action="menu">⋯</button>
              <div class="popup-menu" data-popup-menu>
                <button class="popup-menu-item" data-action="refresh-details">🔄 Refresh details</button>
                <button class="popup-menu-item" data-action="edit">✏️ Edit</button>
                <button class="popup-menu-item danger" data-action="delete">🗑 Delete</button>
              </div>
            </div>
            ${renderTorrentButton(topic)}
            ${topic.postImage ? `<button class="btn btn-small" data-action="screens">🖼 Screens</button>` : ""}
            <button class="btn btn-small btn-hide" data-action="toggle-hide">${isHidden ? t("👁 Show") : t("🙈 Hide")}</button>
          </div>
          <div class="item-tags" data-item-tags>
            ${tagsHtml}
            <button class="btn btn-small btn-tag-add" data-action="add-tag" title="Add or assign tag">+ Add tag</button>
          </div>
        </div>
        <button type="button" class="rate-badge" data-action="rate" data-rating="${topic.aiRating ?? ""}" title="Edit rating" aria-label="${esc(t("Edit rating"))}">${topic.aiRating == null ? "–" : `${Math.round(topic.aiRating)}%`}</button>
      </div>`;
        },
      )
      .join("");
    resultsContainer.insertAdjacentHTML("beforeend", html);
    for (const topic of filtered) loadedResultUrls.add(topic.topicUrl);
    observeMoreResults();
  } catch (err) {
    if (request !== resultsLoadRequest) return;
    const error = t("Error: {message}", { message: err.message });
    if (append) {
      resultsMore.textContent = error + " ";
      const retry = document.createElement("button");
      retry.className = "btn btn-small";
      retry.textContent = t("🔄 Refresh");
      retry.onclick = () => loadResults(true);
      resultsMore.append(retry);
    } else {
      resultCount.textContent = "";
      resultsContainer.innerHTML = `<div class="empty-state">${esc(error)}</div>`;
    }
  } finally {
    if (request === resultsLoadRequest) resultsLoading = false;
  }
}

btnRefreshResults.addEventListener("click", loadResults);
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") loadResults();
});
filterForum.addEventListener("change", loadResults);
filterActress.addEventListener("change", loadResults);
filterHidden.addEventListener("change", loadResults);
if (resultsSortBy) resultsSortBy.addEventListener("change", loadResults);
if (resultsSortDir) resultsSortDir.addEventListener("change", loadResults);

async function toggleResultCardHidden(card) {
  const topicUrl = card.dataset.url;
  const btn = card.querySelector("[data-action='toggle-hide']");
  const nowHidden = await toggleHidden(topicUrl);
  if (btn) btn.textContent = nowHidden ? t("👁 Show") : t("🙈 Hide");

  // The preview can restore a detached card.
  if (filterHidden.value === "exclude") {
    if (nowHidden) await removeLoadedResult(card);
    else if (!card.isConnected) await loadResults();
  }
}

function resultCarouselAction(card) {
  return {
    label: () => hiddenSet.has(card.dataset.url) ? "👁" : "🙈",
    title: () => hiddenSet.has(card.dataset.url) ? t("👁 Show") : t("🙈 Hide"),
    disabled: () => false,
    run: () => toggleResultCardHidden(card),
  };
}

// Event delegation for hide buttons
resultsContainer.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action='toggle-hide']");
  if (!btn) return;
  const card = btn.closest(".result-card");
  if (!card) return;
  const topicUrl = card.dataset.url;
  if (!topicUrl) return;

  await toggleResultCardHidden(card);
});

// Event delegation for "Screens" button — opens carousel
resultsContainer.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action='screens']");
  if (!btn) return;
  const card = btn.closest(".result-card");
  if (!card) return;
  const topicUrl = card.dataset.url;
  if (!topicUrl) return;

  await openCardImageCarousel(card, resultsContainer, resultCarouselAction);
});

// Event delegation for "⋯" menu button — toggle popup menu
resultsContainer.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action='menu']");
  if (!btn) return;
  e.stopPropagation();
  // Close any other open menus
  document.querySelectorAll(".popup-menu.open").forEach((m) => m.classList.remove("open"));
  const menu = btn.parentElement.querySelector(".popup-menu");
  if (menu) menu.classList.toggle("open");
});

// Close popup menus when clicking anywhere else
document.addEventListener("click", () => {
  document.querySelectorAll(".popup-menu.open").forEach((m) => m.classList.remove("open"));
});

// Event delegation for popup menu items
resultsContainer.addEventListener("click", async (e) => {
  const item = e.target.closest(".popup-menu-item");
  if (!item) return;
  const action = item.dataset.action;
  const card = item.closest(".result-card");
  if (!card) return;
  const topicUrl = card.dataset.url;
  const title = card.dataset.title || "";
  if (!topicUrl) return;

  // Close the menu
  item.closest(".popup-menu")?.classList.remove("open");

  if (action === "refresh-details") {
    await refreshTopicDetails(topicUrl, title, card);
  } else if (action === "delete") {
    await deleteTopicFromDb(topicUrl, card);
  } else if (action === "edit") {
    openResultsEditModal(card);
  }
});

// Event delegation for "Add tag" / "remove tag" — uses the shared Add Tag
// modal (see src/core/ui/tags.js), targeting a topic by its topicUrl.
resultsContainer.addEventListener("click", (e) => {
  const addTagBtn = e.target.closest("[data-action='add-tag']");
  if (addTagBtn) {
    const card = addTagBtn.closest(".result-card");
    const topicUrl = card.dataset.url;
    if (!topicUrl) return;
    TagModal.open({
      key: topicUrl,
      tags: decodeTagsDataAttr(card.dataset.tags),
      knownTags: allResultsKnownTags,
      persist: (nextTags) => persistResultTags(topicUrl, nextTags),
      onSaved: (updatedTags) => {
        card.dataset.tags = JSON.stringify(updatedTags);
        const wrap = card.querySelector("[data-item-tags]");
        if (wrap) {
          wrap.innerHTML = `${renderTagChips(updatedTags)}<button class="btn btn-small btn-tag-add" data-action="add-tag" title="Add or assign tag">+ Add tag</button>`;
        }
        loadAllResultsKnownTags();
        if (resultsTagFilter.getActiveFilters().length) loadResults();
      },
    });
    return;
  }

  const removeTagBtn = e.target.closest("[data-action='remove-tag']");
  if (removeTagBtn) {
    e.stopPropagation();
    const card = removeTagBtn.closest(".result-card");
    const tagName = removeTagBtn.dataset.tagName || "";
    if (!tagName) return;
    removeTagFromResultCard(card, tagName);
  }
});

async function refreshTopicDetails(topicUrl, title, card) {
  if (!confirm(t('Refresh details for "{title}"?', { title }))) return;

  try {
    const res = await fetch("/api/results/refresh-details", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topicUrl }),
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
        if (data.phase === "done") {
          // Update the card's meta fields in-place
          const infoDiv = card.querySelector(".result-info");
          if (infoDiv && data.data) {
            const metaDiv = infoDiv.querySelector(".result-meta");
            if (metaDiv) {
              const d = data.details;
              // Update or add starring
              updateMetaField(metaDiv, "Cast:", d.starring);
              // Update or add productionDate
              updateMetaField(metaDiv, "Date:", d.productionDate);
              // Update or add duration
              updateMetaField(metaDiv, "Duration:", d.duration);
              // Size is preserved automatically since we don't touch it
            }
            if ("postImage" in data.data) updateResultCardPostImage(card, data.data.postImage);
          }
        } else if (data.phase === "error") {
          alert(t("Error: {message}", { message: data.message }));
        }
      }
    }
  } catch (err) {
    alert(t("Failed to reload details: {message}", { message: err.message }));
  }
}

function updateMetaField(metaDiv, label, value) {
  // Find existing span with this label
  const spans = metaDiv.querySelectorAll("span");
  let found = false;
  for (const span of spans) {
    const labelEl = span.querySelector(".label");
    if (labelEl && labelEl.textContent === t(label)) {
      if (value) {
        const valEl = span.querySelector(".value");
        if (valEl) {
          // Cast values are rendered as clickable actress links; everything
          // else is plain text.
          if (label === "Cast:") valEl.innerHTML = renderCastLinks(value);
          else valEl.textContent = value;
        }
        found = true;
      } else {
        // Remove the span if value is now null
        span.remove();
        found = true;
      }
      break;
    }
  }
  // If not found and value exists, add it at the correct position
  if (!found && value) {
    const newSpan = document.createElement("span");
    const valueHtml = label === "Cast:" ? renderCastLinks(value) : esc(value);
    newSpan.innerHTML = `<span class="label">${t(label)}</span> <span class="value">${valueHtml}</span>`;
    appendMetaField(metaDiv, newSpan, label);
  }
}

// --- Results: Edit modal ---

const resultsEditModal = document.getElementById("results-edit-modal");
const resultsEditUrlInput = document.getElementById("results-edit-url");
const resultsEditTopicUrlInput = document.getElementById("results-edit-topic-url");
const resultsEditPostImageInput = document.getElementById("results-edit-post-image");
const resultsEditTitleInput = document.getElementById("results-edit-title");
const resultsEditStarringInput = document.getElementById("results-edit-starring");
const resultsEditDateInput = document.getElementById("results-edit-production-date");
const resultsEditDurationInput = document.getElementById("results-edit-duration");
const resultsEditSizeInput = document.getElementById("results-edit-size");
const resultsEditCommentsInput = document.getElementById("results-edit-comments");
const resultsEditStatus = document.getElementById("results-edit-status");
const resultsEditSaveBtn = document.getElementById("results-edit-save");
const resultsEditCancelBtn = document.getElementById("results-edit-cancel");
const resultsEditCloseBtn = document.getElementById("results-edit-close");

function openResultsEditModal(card) {
  if (!card) return;
  resultsEditUrlInput.value = card.dataset.url || "";
  resultsEditTopicUrlInput.value = card.dataset.url || "";
  resultsEditPostImageInput.value = card.dataset.postImage || "";
  resultsEditTitleInput.value = card.dataset.title || "";
  resultsEditStarringInput.value = card.dataset.starring || "";
  resultsEditDateInput.value = card.dataset["productionDate"] || "";
  resultsEditDurationInput.value = card.dataset.duration || "";
  resultsEditSizeInput.value = card.dataset.size || "";
  resultsEditCommentsInput.value = card.dataset.comments || "";
  resultsEditStatus.textContent = "";
  resultsEditStatus.className = "status-msg";
  resultsEditSaveBtn.disabled = false;
  resultsEditCancelBtn.disabled = false;
  resultsEditModal.hidden = false;
}

function closeResultsEditModal() {
  resultsEditModal.hidden = true;
}

resultsEditCloseBtn.addEventListener("click", closeResultsEditModal);
resultsEditCancelBtn.addEventListener("click", closeResultsEditModal);
resultsEditModal.addEventListener("click", (e) => {
  if (e.target === resultsEditModal) closeResultsEditModal();
});

resultsEditSaveBtn.addEventListener("click", async () => {
  const topicUrl = resultsEditUrlInput.value;
  if (!topicUrl) return;

  const fields = { topicUrl };
  const textInputs = [
    ["title", resultsEditTitleInput],
    ["starring", resultsEditStarringInput],
    ["productionDate", resultsEditDateInput],
    ["duration", resultsEditDurationInput],
    ["size", resultsEditSizeInput],
    ["postImage", resultsEditPostImageInput],
    ["comments", resultsEditCommentsInput],
  ];
  for (const [key, input] of textInputs) {
    fields[key] = input.value.trim() || null;
  }

  resultsEditSaveBtn.disabled = true;
  resultsEditCancelBtn.disabled = true;
  resultsEditStatus.textContent = t("Saving...");
  resultsEditStatus.className = "status-msg";

  try {
    const res = await fetch("/api/results/item", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fields),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    if (data.item) applyResultsEditToCard(topicUrl, data.item);
    closeResultsEditModal();
  } catch (err) {
    resultsEditStatus.textContent = t("Error: {message}", { message: err.message });
    resultsEditStatus.className = "status-msg error";
  } finally {
    resultsEditSaveBtn.disabled = false;
    resultsEditCancelBtn.disabled = false;
  }
});

// Patch a result card in-place after a successful edit save, reusing the
// same meta-field helpers as refreshTopicDetails().
function applyResultsEditToCard(topicUrl, item) {
  const card = resultsContainer.querySelector(`.result-card[data-url="${cssEscape(topicUrl)}"]`);
  if (!card) return;

  card.dataset.title = item.title || "";
  card.dataset.starring = item.starring || "";
  card.dataset["productionDate"] = item.productionDate || "";
  card.dataset.duration = item.duration || "";
  card.dataset.size = item.size || "";
  card.dataset.postImage = item.postImage || "";
  card.dataset.comments = item.comments || "";

  const titleLink = card.querySelector(".result-title a");
  if (titleLink) {
    const wasFav = titleLink.textContent.startsWith("★ ");
    titleLink.textContent = (wasFav ? "★ " : "") + item.title;
  }

  const metaDiv = card.querySelector(".result-meta");
  if (metaDiv) {
    updateMetaField(metaDiv, "Cast:", item.starring);
    updateMetaField(metaDiv, "Date:", item.productionDate);
    updateMetaField(metaDiv, "Duration:", item.duration);
    updateMetaField(metaDiv, "Size:", item.size);
  }

  let comments = card.querySelector(".item-comments");
  if (item.comments) {
    if (!comments) {
      comments = document.createElement("div");
      comments.className = "item-comments";
      card.querySelector(".result-info")?.insertBefore(comments, card.querySelector(".result-actions"));
    }
    comments.innerHTML = `<span class="label">Comment:</span> ${esc(item.comments)}`;
  } else if (comments) {
    comments.remove();
  }

  updateResultCardPostImage(card, item.postImage);
}

function updateResultCardPostImage(card, postImage) {
  card.dataset.postImage = postImage || "";
  const previous = card.querySelector(".result-thumb");
  // Replace the image node so a failed old preview's display:none and pending
  // error event cannot hide the newly saved image.
  if (postImage) {
    const thumb = document.createElement("img");
    thumb.className = "result-thumb";
    thumb.alt = "";
    thumb.loading = "lazy";
    thumb.onerror = function () { this.style.display = "none"; };
    thumb.src = postImage;
    if (previous) previous.replaceWith(thumb);
    else card.insertBefore(thumb, card.querySelector(".result-info"));
  } else if (previous) {
    previous.remove();
  }

  const actions = card.querySelector(".result-actions");
  const screens = actions?.querySelector("[data-action='screens']");
  if (postImage && actions && !screens) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-small";
    button.dataset.action = "screens";
    button.textContent = t("🖼 Screens");
    actions.insertBefore(button, actions.querySelector("[data-action='toggle-hide']"));
  } else if (!postImage && screens) {
    screens.remove();
  }
}

async function deleteTopicFromDb(topicUrl, card) {
  if (!confirm(t("Delete this topic from the database? This cannot be undone."))) return;

  try {
    const res = await fetch(`/api/results/item?url=${encodeURIComponent(topicUrl)}`, {
      method: "DELETE",
    });
    const data = await res.json();
    if (data.deleted) {
      hiddenSet.delete(topicUrl);
      await removeLoadedResult(card);
    } else {
      alert(t("Topic not found in database."));
    }
  } catch (err) {
    alert(t("Failed to delete: {message}", { message: err.message }));
  }
}

resultsContainer.addEventListener("click", (event) => {
  const badge = event.target.closest('[data-action="rate"]');
  if (!badge) return;
  const card = badge.closest(".result-card");
  openRatingEditor(badge, "/api/results/rating", { topicUrl: card.dataset.url }, loadResults);
});
