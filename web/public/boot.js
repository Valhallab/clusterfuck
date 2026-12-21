// Applies the saved theme, accent and language before the first paint, so the page never flashes
// in the wrong theme. A plain blocking script served by us (the CSP forbids inline scripts). It only
// replays what the application saved (web/src/styles/appearance.ts): no colour maths here.
(() => {
  const root = document.documentElement;
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem("cf.appearance") || "null");
  } catch {
    // Unreadable or blocked storage: fall back to the system theme and the default accent.
  }
  const choice = saved && typeof saved === "object" ? saved.theme : null;
  const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const theme = choice === "light" || choice === "dark" ? choice : systemDark ? "dark" : "light";
  root.dataset.theme = theme;
  const vars = saved && typeof saved === "object" ? saved.vars : null;
  if (vars && typeof vars === "object") {
    for (const name of ["--accent", "--accent-hi", "--accent-ink"]) {
      if (/^#[0-9A-Fa-f]{6}$/.test(vars[name])) root.style.setProperty(name, vars[name]);
    }
  }
  // Language: the saved choice, or the first supported one the browser prefers (see i18n/languages.ts).
  const supported = ["en", "fr"];
  const wanted = saved && typeof saved === "object" ? saved.language : null;
  const preferred = navigator.languages || [navigator.language || ""];
  root.lang =
    (supported.includes(wanted) && wanted) ||
    preferred
      .map((tag) => String(tag).toLowerCase().split("-")[0])
      .find((tag) => supported.includes(tag)) ||
    "en";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dark" ? "#111215" : "#E3E4E8");
})();
