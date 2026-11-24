// --- Helpers ---

// Canonical ordering for topic detail metadata labels.
// Labels are grouped into two visual rows: header (File/Forum) and details (Cast/Date/Duration/Size).
const META_FIELD_ORDER = ["File:", "Forum:", "Cast:", "Date:", "Duration:", "Size:"];
const META_FIELD_GROUP = { "File:": 0, "Forum:": 0, "Cast:": 1, "Date:": 1, "Duration:": 1, "Size:": 1 };
const META_GROUP_CLASS = ["result-meta-row result-meta-row--header", "result-meta-row result-meta-row--details"];

function metaFieldRank(label) {
  const idx = META_FIELD_ORDER.indexOf(canonicalUiText(label));
  return idx === -1 ? META_FIELD_ORDER.length : idx;
}

// Return the row element in metaDiv that holds the given label's group, creating it if needed.
// Rows are appended in canonical order (header before details).
function ensureMetaRow(metaDiv, label) {
  const groupIdx = META_FIELD_GROUP[canonicalUiText(label)] ?? 1;
  const rows = metaDiv.querySelectorAll(":scope > .result-meta-row");
  let row = rows[groupIdx];
  if (!row) {
    row = document.createElement("div");
    row.className = META_GROUP_CLASS[groupIdx];
    // Insert in canonical order: lower-group rows come first.
    let inserted = false;
    for (let i = 0; i < META_GROUP_CLASS.length; i++) {
      if (i === groupIdx) continue;
      const sibling = rows[i];
      if (sibling && i > groupIdx) {
        metaDiv.insertBefore(row, sibling);
        inserted = true;
        break;
      }
    }
    if (!inserted) metaDiv.appendChild(row);
  }
  return row;
}

// Insert a span in a meta container at the position determined by META_FIELD_ORDER.
// Cast/Date/Duration/Size go in the "details" row (separated from File/Forum by a line break).
function appendMetaField(metaDiv, newSpan, label) {
  const newRank = metaFieldRank(label);
  const targetRow = ensureMetaRow(metaDiv, label);
  const existingSpans = Array.from(targetRow.querySelectorAll("span"));
  let insertBefore = null;
  for (const span of existingSpans) {
    const labelEl = span.querySelector(".label");
    if (labelEl) {
      const rank = metaFieldRank(labelEl.textContent || "");
      if (rank > newRank) {
        insertBefore = span;
        break;
      }
    }
  }
  if (insertBefore) {
    targetRow.insertBefore(newSpan, insertBefore);
  } else {
    targetRow.appendChild(newSpan);
  }
}

// Render text/attribute content as HTML-safe. Strings end up inside both
// text nodes and double-quoted attribute values throughout the renderer
// (titles, URLs, JSON-encoded data-* attributes, …), so escape all four
// entities the HTML parser cares about. The previous implementation only
// escaped & < >, which left literal " characters inside attribute values
// and caused the HTML parser to truncate the attribute at the first
// embedded quote — see the data-tags / remove-tag chip regression.
function esc(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Name normalization and matching are shared with server counts in
// src/core/actress-matching.ts (compiled into the renderer bundle).

// Render a "Cast" value as clickable actress links, split on commas. Actual
// click handling (look up or create the actress) is wired up by a single
// delegated listener in src/actresses/client.js — this only builds markup.
function renderCastLinks(castValue) {
  if (!castValue) return "";
  return castValue
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map((name) => {
      const lookupName = stripCastAnnotation(name);
      return `<a href="#" class="cast-link" data-action="cast-link" data-actress-name="${esc(lookupName)}">${esc(name)}</a>`;
    })
    .join(", ");
}

// --- Actress filtering shared across Results / Downloaded tabs ---
// `actressItems` (the Actress table cache) is declared in src/actresses/client.js,
// which loads after this file in the bundle — safe to reference here since
// these are only called from event handlers, well after the whole script
// (and its `let actressItems = []` + loadActresses() call) has run.

// True if any favorited actress (starred in the Actress tab) appears in the
// item's title/cast text.
function matchesFavActress(item) {
  const items = typeof actressItems !== "undefined" ? actressItems : [];
  const favs = items.filter((a) => a.isFavorite);
  if (!favs.length) return false;
  const hay = castHaystack(item);
  return favs.some((a) => matchesActressText(hay, actressNamesFor(a)));
}

// filterValue is the raw <select> value: "" (all), "fav", or "actress:<id>".
function matchesActressFilter(item, filterValue) {
  if (!filterValue) return true;
  if (filterValue === "fav") return matchesFavActress(item);
  if (filterValue.startsWith("actress:")) {
    const id = parseInt(filterValue.slice("actress:".length), 10);
    const items = typeof actressItems !== "undefined" ? actressItems : [];
    const actress = items.find((a) => a.id === id);
    if (!actress) return false;
    const hay = castHaystack(item);
    return matchesActressText(hay, actressNamesFor(actress));
  }
  return false;
}

// Preserve special options and the selected actress while rebuilding group
// membership after loads, moves, renames, deletions, and Grouped setting changes.
function populateActressFilterOptions() {
  const selects = [document.getElementById("filter-actress"), document.getElementById("downloaded-filter-actress")];
  const items = typeof actressItems !== "undefined" ? [...actressItems] : [];
  items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }) || a.id - b.id);
  const groups = typeof actressGroups !== "undefined" ? actressGroups : [];
  const grouped = typeof actressGroupedView !== "undefined" && actressGroupedView;
  selects.forEach((select) => {
    if (!select) return;
    const previousValue = select.value;
    select.replaceChildren(...Array.from(select.options).slice(0, 2));
    const appendOption = (parent, actress) => {
      const option = document.createElement("option");
      option.value = `actress:${actress.id}`;
      option.textContent = actress.name;
      parent.appendChild(option);
    };
    if (grouped) {
      const assigned = new Set();
      groups.forEach((group) => {
        const members = items.filter((actress) => actress.groupId === group.id);
        if (!members.length) return;
        const optgroup = document.createElement("optgroup");
        optgroup.label = group.name;
        members.forEach((actress) => { appendOption(optgroup, actress); assigned.add(actress.id); });
        select.appendChild(optgroup);
      });
      // Retain entries if a group list is temporarily out of date.
      items.filter((actress) => !assigned.has(actress.id)).forEach((actress) => appendOption(select, actress));
    } else {
      items.forEach((actress) => appendOption(select, actress));
    }
    select.value = Array.from(select.options).some((option) => option.value === previousValue) ? previousValue : "";
  });
}

function showStatus(el, msg, isError) {
  el.textContent = msg;
  el.className = "status-msg " + (isError ? "error" : "success");
  setTimeout(() => {
    el.textContent = "";
    el.className = "status-msg";
  }, 3000);
}

// Shared by local picture pickers in Downloaded, pack files, and Actress.
async function readImageFile(file) {
  if (file.size > 15 * 1024 * 1024) throw new Error("Select an image up to 15 MB");
  return new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
