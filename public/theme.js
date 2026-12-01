// Light or dark, chosen with the switch in the header (.theme-toggle). Loaded in <head> as a
// classic script so the saved choice applies before the page is drawn (no flash). Without a
// saved choice the page follows the device (styles.css: prefers-color-scheme). Choosing the
// same mode as the device forgets the choice, so the page follows the device again.
(() => {
  const KEY = "tema";
  const root = document.documentElement;
  const system = () => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  let saved = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {}
  if (saved === "dark" || saved === "light") root.dataset.theme = saved;
  const current = () => root.dataset.theme || system();

  const label = () => {
    const next = current() === "dark" ? "claro" : "oscuro";
    document.querySelectorAll(".theme-toggle").forEach((b) => {
      // The menu item (phones) says it in words; the header button is an icon.
      if (b.classList.contains("theme-toggle-menu")) b.textContent = `Modo ${next}`;
      else {
        b.setAttribute("aria-label", `Cambiar a modo ${next}`);
        b.title = `Modo ${next}`;
      }
    });
  };

  document.addEventListener("click", (event) => {
    if (!event.target.closest?.(".theme-toggle")) return;
    const next = current() === "dark" ? "light" : "dark";
    try {
      if (next === system()) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch {}
    if (next === system()) delete root.dataset.theme;
    else root.dataset.theme = next;
    label();
  });
  document.addEventListener("DOMContentLoaded", label);
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", label);
})();
