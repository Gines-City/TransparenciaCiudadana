// The v2 design (src/layoutV2.ts): the side menu as a drawer on phones and tablets, and the
// keyboard shortcuts for the search ("/" or Ctrl/⌘+K).
const root = document.documentElement;
const side = document.getElementById("v2-side");
const scrim = document.querySelector(".v2-scrim");
const openers = document.querySelectorAll(".v2-menu");
const search = document.querySelector(".v2-search input");

const setOpen = (open) => {
  root.classList.toggle("v2-nav-open", open);
  openers.forEach((b) => b.setAttribute("aria-expanded", String(open)));
  if (scrim) scrim.hidden = !open;
  if (open) side?.querySelector("a[aria-current], a")?.focus({ preventScroll: true });
};

openers.forEach((b) => b.addEventListener("click", () => setOpen(!root.classList.contains("v2-nav-open"))));
document.querySelectorAll("[data-v2-close]").forEach((el) => el.addEventListener("click", () => setOpen(false)));
matchMedia("(min-width: 1080px)").addEventListener?.("change", (e) => e.matches && setOpen(false));

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && root.classList.contains("v2-nav-open")) {
    setOpen(false);
    openers[0]?.focus();
    return;
  }
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (!search || typing) return;
  if (e.key === "/" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) {
    e.preventDefault();
    search.focus();
    search.select();
  }
});

// The page already searched for something: show it in the top bar.
const q = new URLSearchParams(location.search).get("q");
if (search && q && location.pathname === "/buscar") search.value = q;

// Section tabs (phones and tablets): the current one in view.
document.querySelector(".v2-subnav a[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });

// Phones: a table with four or more columns and long text in its cells reads as one card per
// row, each value under its column's name (public/v2.css, .v2-cards-table). Number tables stay.
document.querySelectorAll(".v2-main table").forEach((table) => {
  const head = table.tHead?.rows[0];
  const body = table.tBodies[0];
  if (!head || !body || head.cells.length < 4 || table.querySelector("[rowspan], [colspan]")) return;
  const long = [...body.rows].slice(0, 20).some((row) => [...row.cells].some((cell) => cell.textContent.trim().length > 60));
  if (!long) return;
  const labels = [...head.cells].map((th) => th.textContent.trim());
  for (const row of body.rows)
    [...row.cells].forEach((cell, i) => {
      cell.dataset.label = labels[i] ?? "";
      if (cell.textContent.trim().length > 28) cell.dataset.wide = "";
    });
  table.classList.add("v2-cards-table");
});
