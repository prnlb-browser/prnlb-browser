// Shared by Results and Downloaded; saves into the rating also used by MCP.
function openRatingEditor(badge, endpoint, identity, reload) {
  const dialog = document.createElement("dialog");
  dialog.className = "rating-dialog";
  dialog.setAttribute("aria-labelledby", "rating-dialog-title");
  dialog.innerHTML = `<form class="modal-content">
    <div class="modal-header"><h3 id="rating-dialog-title">${esc(t("Edit rating"))}</h3></div>
    <div class="modal-body">
      <label>${esc(t("Rating (0–100)"))}<input name="rate" type="number" min="0" max="100" step="any" autofocus aria-describedby="rating-help"></label>
      <p id="rating-help">${esc(t("Leave blank to clear the rating."))}</p>
      <p class="rating-error" role="alert"></p>
    </div>
    <div class="modal-footer">
      <button type="button" class="btn" data-cancel>${esc(t("Cancel"))}</button>
      <button type="submit" class="btn btn-primary">${esc(t("💾 Save"))}</button>
    </div>
  </form>`;
  const form = dialog.querySelector("form");
  const input = form.elements.rate;
  input.value = badge.dataset.rating;
  let saving = false;
  dialog.querySelector("[data-cancel]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => { if (saving) event.preventDefault(); });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saving || !form.reportValidity()) return;
    const rate = input.value.trim() === "" ? null : Number(input.value);
    saving = true;
    const controls = Array.from(form.querySelectorAll("button, input"));
    controls.forEach((control) => { control.disabled = true; });
    const error = dialog.querySelector(".rating-error");
    error.textContent = "";
    try {
      const response = await fetch(endpoint, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...identity, rate }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || t("Unable to save rating"));
      badge.dataset.rating = data.rate ?? "";
      badge.textContent = data.rate == null ? "–" : `${Math.round(data.rate)}%`;
      dialog.close();
      await reload();
    } catch (err) {
      error.textContent = t("Unable to save rating") + ": " + err.message;
    } finally {
      saving = false;
      controls.forEach((control) => { control.disabled = false; });
    }
  });
  document.body.appendChild(dialog);
  dialog.showModal();
  input.select();
}
