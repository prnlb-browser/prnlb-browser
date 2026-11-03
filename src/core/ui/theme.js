// Appearance is shared across every tab and stored alongside the locale preference.
function getTheme() {
  try {
    return window.localStorage.getItem("prnlb-theme") === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
}

applyTheme(getTheme());
const themePicker = document.getElementById("cfg-theme");
if (themePicker) {
  themePicker.value = getTheme();
  themePicker.addEventListener("change", () => {
    applyTheme(themePicker.value);
    try {
      window.localStorage.setItem("prnlb-theme", themePicker.value);
    } catch {
      // Keep the selected appearance for this session if storage is unavailable.
    }
  });
}
