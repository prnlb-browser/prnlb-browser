// Shared Torrent actions for Results and Search; settings and history live in Config.
let torrentTasks = [];
const torrentPendingTopics = new Set();
const torrentSeenCompletions = new Set();
const torrentShownCaptchas = new Set();
const torrentTaskContainer = document.getElementById("torrent-tasks");

function torrentTopicKey(url) {
  try { return new URL(url, "https://pornolab.net/forum/").searchParams.get("t") || url; }
  catch { return url; }
}
function torrentTopicBusy(url) {
  const key = torrentTopicKey(url);
  return torrentPendingTopics.has(key) || torrentTasks.some((task) => !task.finishedAt && torrentTopicKey(task.topicUrl) === key);
}
function renderTorrentButton(topic) {
  if (!topic.torrentUrl) return "";
  const busy = torrentTopicBusy(topic.topicUrl);
  return `<a class="btn btn-small torrent-action-link" href="${esc(topic.torrentUrl)}" target="_blank" data-torrent-topic="${esc(topic.topicUrl)}" data-torrent-title="${esc(topic.title)}" aria-disabled="${busy}">${busy ? t("Running…") : t("⬇ Torrent")}</a>`;
}
function openTorrentPanel() {
  switchToTab("config");
  document.getElementById("torrent-action-panel").scrollIntoView({ behavior: "smooth", block: "start" });
}
function updateTorrentButtons() {
  document.querySelectorAll(".torrent-action-link").forEach((link) => {
    const busy = torrentTopicBusy(link.dataset.torrentTopic);
    link.setAttribute("aria-disabled", String(busy));
    link.textContent = busy ? t("Running…") : t("⬇ Torrent");
  });
}
function updateTorrentElapsed() {
  torrentTasks.forEach((task) => {
    const time = document.getElementById(`torrent-elapsed-${task.id}`);
    if (!time) return;
    const seconds = Math.max(0, Math.floor(((task.finishedAt || Date.now()) - task.startedAt) / 1000));
    time.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  });
}
function renderTorrentTasks() {
  const active = torrentTasks.filter((task) => !task.finishedAt).length;
  const badge = document.getElementById("torrent-task-badge");
  badge.textContent = `⏳ ${active}`;
  badge.hidden = active === 0;
  const ids = new Set(torrentTasks.map((task) => task.id));
  torrentTaskContainer.querySelectorAll(".torrent-task").forEach((row) => { if (!ids.has(row.dataset.id)) row.remove(); });
  const empty = torrentTaskContainer.querySelector(".empty-state");
  if (torrentTasks.length && empty) empty.remove();
  if (!torrentTasks.length && !empty) torrentTaskContainer.innerHTML = `<p class="empty-state">${esc(t("No Torrent tasks yet."))}</p>`;
  const stages = { downloading: "Downloading torrent", running: "Running script", refreshing: "Refreshing Downloaded",
    completed: "Completed", failed: "Failed", cancelled: "Cancelled" };
  torrentTasks.forEach((task) => {
    let row = document.getElementById(`torrent-task-${task.id}`);
    if (!row) {
      row = document.createElement("article");
      row.className = "torrent-task";
      row.id = `torrent-task-${task.id}`;
      row.dataset.id = task.id;
      row.innerHTML = `<strong class="torrent-task-title"></strong><div class="torrent-task-status" role="status"></div>
        <div class="torrent-task-controls"><span id="torrent-elapsed-${task.id}"></span><button type="button" class="btn btn-small" data-task-action></button></div>
        <p class="torrent-task-error"></p><details><summary>${esc(t("Script output"))}</summary><pre class="torrent-task-output"></pre></details>`;
      torrentTaskContainer.appendChild(row);
    }
    row.classList.toggle("is-active", !task.finishedAt);
    row.querySelector(".torrent-task-title").textContent = task.title;
    row.querySelector(".torrent-task-status").textContent = t(task.cancelling ? "Cancelling…" : stages[task.stage]) + (task.exitCode !== undefined ? ` · ${t("Exit code")}: ${task.exitCode ?? "signal"}` : "");
    const button = row.querySelector("[data-task-action]");
    button.textContent = t(task.finishedAt ? "Dismiss" : "Cancel");
    button.disabled = !!task.cancelling;
    button.dataset.taskAction = task.finishedAt ? "dismiss" : "cancel";
    const error = row.querySelector(".torrent-task-error");
    error.textContent = task.error || "";
    error.hidden = !task.error;
    const output = row.querySelector("pre");
    const atBottom = output.scrollHeight - output.scrollTop - output.clientHeight < 32;
    if (output.textContent !== task.output) output.textContent = task.output;
    if (atBottom) output.scrollTop = output.scrollHeight;
    if (task.captcha && !torrentShownCaptchas.has(task.captcha.captchaId)) {
      torrentShownCaptchas.add(task.captcha.captchaId);
      showCaptchaModal(task.captcha.imageBase64, task.captcha.captchaId);
    }
    if (task.finishedAt && !torrentSeenCompletions.has(task.id)) {
      torrentSeenCompletions.add(task.id);
      if (task.stage === "completed" && !task.downloadedRefresh) { loadDownloadedItems(); loadAllKnownTags(); }
    }
  });
  syncTorrentDownloadedRefreshes(torrentTasks);
  updateTorrentElapsed();
  updateTorrentButtons();
}

// Capture the click before tab-specific handlers. Disabled mode retains the original link.
document.addEventListener("click", async (event) => {
  const link = event.target.closest(".torrent-action-link");
  if (!link) return;
  if (torrentTopicBusy(link.dataset.torrentTopic)) { event.preventDefault(); openTorrentPanel(); return; }
  if (!config?.torrentAction?.enabled) return;
  event.preventDefault();
  const key = torrentTopicKey(link.dataset.torrentTopic);
  torrentPendingTopics.add(key);
  updateTorrentButtons();
  try {
    const res = await fetch("/api/config/torrent-tasks", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ torrentUrl: link.getAttribute("href"), topicUrl: link.dataset.torrentTopic, title: link.dataset.torrentTitle }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Unable to start task");
    torrentTasks = [data, ...torrentTasks.filter((task) => task.id !== data.id)];
    showStatus(document.getElementById("config-torrent-status"), t("Torrent task started."), false);
    renderTorrentTasks();
  } catch (error) {
    showStatus(document.getElementById("config-torrent-status"), error.message, true);
    openTorrentPanel();
  } finally { torrentPendingTopics.delete(key); updateTorrentButtons(); }
}, true);

document.getElementById("torrent-task-badge").addEventListener("click", (event) => {
  event.stopPropagation(); openTorrentPanel();
});
torrentTaskContainer.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-task-action]");
  if (!button) return;
  const id = button.closest(".torrent-task").dataset.id;
  const cancel = button.dataset.taskAction === "cancel";
  button.disabled = true;
  try {
    const res = await fetch(`/api/config/torrent-tasks/${encodeURIComponent(id)}${cancel ? "/cancel" : ""}`, { method: cancel ? "POST" : "DELETE" });
    if (!res.ok) throw new Error((await res.json()).error);
    if (!cancel) { torrentTasks = torrentTasks.filter((task) => task.id !== id); renderTorrentTasks(); }
  } catch (error) { showStatus(document.getElementById("config-torrent-status"), error.message, true); button.disabled = false; }
});
const torrentEvents = new EventSource("/api/config/torrent-tasks/events");
torrentEvents.onmessage = (event) => {
  const data = JSON.parse(event.data);
  if (data.tasks) { torrentTasks = data.tasks; renderTorrentTasks(); }
};
torrentEvents.onopen = () => { document.getElementById("torrent-tasks-connection").textContent = ""; };
torrentEvents.onerror = () => { document.getElementById("torrent-tasks-connection").textContent = t("Reconnecting to Torrent tasks…"); };
setInterval(updateTorrentElapsed, 1000);
