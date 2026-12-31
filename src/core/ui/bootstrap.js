// --- State ---
let config = null;
let isRunning = false;

// --- Hidden topics (persisted in DB via API) ---
// Keep toggled items available to an open preview even after they leave the page.
const hiddenSet = new Set();

async function toggleHidden(topicUrl) {
  try {
    const res = await fetch("/api/results/item/hide", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topicUrl }),
    });
    if (!res.ok) throw new Error("Failed to toggle hidden");
    const data = await res.json();
    if (data.hidden) {
      hiddenSet.add(topicUrl);
    } else {
      hiddenSet.delete(topicUrl);
    }
    return !!data.hidden;
  } catch (err) {
    console.error("toggleHidden error:", err);
    return hiddenSet.has(topicUrl);
  }
}

// --- DOM refs ---
const tabs = document.querySelectorAll(".tab");
const tabContents = document.querySelectorAll(".tab-content");
// Captcha DOM refs
const captchaModal = document.getElementById("captcha-modal");
const captchaModalClose = document.getElementById("captcha-close");
const captchaImage = document.getElementById("captcha-image");
const captchaCodeInput = document.getElementById("captcha-code-input");
const captchaSubmit = document.getElementById("captcha-submit");
const captchaStatus = document.getElementById("captcha-status");

// --- Captcha Modal ---

let captchaActiveId = null;
let captchaCloseTimer = null;
const captchaQueue = [];
const submittedCaptchaIds = new Set();

function showCaptchaModal(imageBase64, captchaId) {
  if (!captchaId || submittedCaptchaIds.has(captchaId)) return;
  if (!captchaModal.hidden && captchaActiveId) {
    if (captchaActiveId !== captchaId && !captchaQueue.some((item) => item.captchaId === captchaId)) {
      captchaQueue.push({ imageBase64, captchaId });
    }
    return;
  }
  captchaActiveId = captchaId;
  captchaImage.src = imageBase64;
  captchaCodeInput.value = "";
  captchaStatus.textContent = "";
  captchaSubmit.disabled = false;
  captchaModal.hidden = false;
  setTimeout(() => { if (captchaActiveId === captchaId) captchaCodeInput.focus(); }, 100);
}

function closeCaptchaModal() {
  if (captchaCloseTimer) clearTimeout(captchaCloseTimer);
  captchaCloseTimer = null;
  captchaModal.hidden = true;
  captchaImage.src = "";
  captchaCodeInput.value = "";
  captchaStatus.textContent = "";
  captchaActiveId = null;
  const next = captchaQueue.shift();
  if (next) showCaptchaModal(next.imageBase64, next.captchaId);
}

captchaModalClose.addEventListener("click", closeCaptchaModal);
captchaModal.addEventListener("click", (e) => {
  if (e.target === captchaModal) closeCaptchaModal();
});

async function submitCaptchaCode() {
  if (captchaSubmit.disabled || !captchaActiveId) return;
  const submittedId = captchaActiveId;
  const code = captchaCodeInput.value.trim();
  if (!code) {
    captchaStatus.textContent = t("Please enter the captcha code");
    captchaStatus.style.color = "#ff6b6b";
    return;
  }

  captchaStatus.textContent = t("Submitting...");
  captchaStatus.style.color = "#aaa";
  captchaSubmit.disabled = true;

  try {
    const res = await fetch("/api/captcha", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ captchaId: submittedId, code }),
    });
    const data = await res.json();
    if (captchaActiveId !== submittedId) return;
    if (data.success) {
      submittedCaptchaIds.add(submittedId);
      captchaStatus.textContent = t("Code submitted! Waiting for login...");
      captchaStatus.style.color = "#51cf66";
      captchaCloseTimer = setTimeout(() => {
        if (captchaActiveId === submittedId) closeCaptchaModal();
      }, 1500);
    } else {
      captchaStatus.textContent = t("Failed to submit code — challenge expired");
      captchaStatus.style.color = "#ff6b6b";
    }
  } catch (err) {
    if (captchaActiveId !== submittedId) return;
    captchaStatus.textContent = `Error: ${err.message}`;
    captchaStatus.style.color = "#ff6b6b";
  } finally {
    if (captchaActiveId === submittedId && !submittedCaptchaIds.has(submittedId)) captchaSubmit.disabled = false;
  }
}

captchaSubmit.addEventListener("click", submitCaptchaCode);
captchaCodeInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") submitCaptchaCode();
});

// --- Tabs ---
const tabScrollPositions = new Map();
// Shared by tab-button clicks and any code that needs to jump to a tab
// programmatically (e.g. the actress card's quick-action buttons).
function switchToTab(tabName, { resume = false } = {}) {
  const tabBtn = document.querySelector(`.tab[data-tab="${tabName}"]`);
  const tabContent = document.getElementById(`tab-${tabName}`);
  if (!tabBtn || !tabContent) return;
  const previousContent = document.querySelector(".tab-content.active");
  if (previousContent) tabScrollPositions.set(previousContent.id, previousContent.scrollTop);
  tabs.forEach((t) => t.classList.remove("active"));
  tabContents.forEach((tc) => tc.classList.remove("active"));
  tabBtn.classList.add("active");
  tabContent.classList.add("active");
  tabContent.scrollTop = tabScrollPositions.get(tabContent.id) || 0;
  if (tabName === "config") { refreshUsageStats(); loadConfigTags(); }
  if (tabName === "results") {
    // A normal tab return can reuse the scrolled list. Actress shortcuts start a new query.
    if (!resume || !tabContent.scrollTop) {
      loadForums();
      loadAllResultsKnownTags();
      loadResults();
    }
  }
  if (tabName === "downloaded") { loadAllKnownTags(); }
  if (tabName === "actress") { loadActresses(); }
  if (tabName === "search") {
    if (searchForumOptions.length === 0) loadSearchForumOptions();
  }
}

tabs.forEach((tab) => {
  tab.addEventListener("click", () => switchToTab(tab.dataset.tab, { resume: true }));
});
