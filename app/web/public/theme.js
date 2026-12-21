// Sets light or dark before the page draws, so it doesn't flash. The choice is kept in this browser only:
// "light", "dark", or nothing to follow the system. Part of the FET web app (AGPL-3.0).
(function () {
  var media = window.matchMedia("(prefers-color-scheme: dark)");
  function apply() {
    var t = null;
    try { t = localStorage.getItem("theme"); } catch (e) {}
    var dark = t === "dark" || (t !== "light" && media.matches);
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  }
  apply();
  media.addEventListener("change", apply);
  window.addEventListener("storage", apply);
  window.__applyTheme = apply;
})();
