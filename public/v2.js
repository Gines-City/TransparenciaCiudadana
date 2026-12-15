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

// Document pages: "Copiar enlace", where the browser lets the page write to the clipboard.
document.querySelectorAll("[data-copy]").forEach((button) => {
  if (!navigator.clipboard) return;
  button.hidden = false;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      button.textContent = "Enlace copiado";
      setTimeout(() => (button.textContent = "Copiar enlace"), 2000);
    } catch {}
  });
});

// Search box: results while typing (/api/sugerencias), grouped by kind. Arrows move through them,
// Enter opens the chosen one (or the full results page), Escape closes the list.
(() => {
  const form = document.querySelector(".v2-search");
  const input = form && form.querySelector("input[name=q]");
  const box = form && form.querySelector(".v2-suggest");
  if (!input || !box || !window.fetch) return;
  const cache = new Map();
  let timer = 0;
  let controller = null;
  let active = -1;
  let shownFor = "";

  const options = () => [...box.querySelectorAll("[role=option]")];
  const close = () => {
    box.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  };
  const setActive = (i) => {
    const list = options();
    if (!list.length) return;
    active = (i + list.length) % list.length;
    list.forEach((el, n) => el.setAttribute("aria-selected", n === active ? "true" : "false"));
    input.setAttribute("aria-activedescendant", list[active].id);
    list[active].scrollIntoView({ block: "nearest" });
  };
  // The title as text nodes, with the query words in <mark> (positions are code points).
  const titled = (text, marks) => {
    const chars = Array.from(text);
    const span = document.createElement("span");
    span.className = "v2-suggest-title";
    let at = 0;
    for (const [start, end] of marks || []) {
      if (start < at) continue;
      span.append(chars.slice(at, start).join(""));
      const mark = document.createElement("mark");
      mark.textContent = chars.slice(start, end).join("");
      span.append(mark);
      at = end;
    }
    span.append(chars.slice(at).join(""));
    return span;
  };
  const fullSearch = (q) => `/buscar?q=${encodeURIComponent(q)}`;

  const render = (data) => {
    box.replaceChildren();
    active = -1;
    let n = 0;
    const option = (href, content, extraClass) => {
      const a = document.createElement("a");
      a.href = href;
      a.id = `v2-sug-${n++}`;
      a.className = `v2-suggest-item${extraClass ? ` ${extraClass}` : ""}`;
      a.setAttribute("role", "option");
      a.setAttribute("aria-selected", "false");
      a.tabIndex = -1;
      a.append(...content);
      return a;
    };
    if (!data.total) {
      const empty = document.createElement("p");
      empty.className = "v2-suggest-empty";
      empty.textContent = `Nada con «${data.q}». Prueba con otras palabras o con un número de expediente.`;
      box.append(empty);
    }
    for (const group of data.grupos) {
      const section = document.createElement("div");
      section.className = "v2-suggest-group";
      section.setAttribute("role", "group");
      const head = document.createElement("p");
      head.className = "v2-suggest-head";
      head.id = `v2-sug-g-${group.tipo}`;
      head.textContent = group.total > group.resultados.length ? `${group.etiqueta} · ${group.total}` : group.etiqueta;
      section.setAttribute("aria-labelledby", head.id);
      section.append(head);
      for (const r of group.resultados) {
        const detail = document.createElement("span");
        detail.className = "v2-suggest-detail";
        detail.textContent = r.detalle;
        section.append(option(r.url, r.detalle ? [titled(r.titulo, r.marcas), detail] : [titled(r.titulo, r.marcas)]));
      }
      box.append(section);
    }
    if (data.total) {
      const all = document.createElement("span");
      all.textContent = data.total === 1 ? "Ver el resultado en la página de búsqueda" : `Ver los ${data.total.toLocaleString("es-ES")} resultados`;
      box.append(option(fullSearch(data.q), [all], "v2-suggest-all"));
    }
    shownFor = data.q;
    box.hidden = false;
    input.setAttribute("aria-expanded", "true");
  };

  const lookup = async (q) => {
    if (cache.has(q)) return render(cache.get(q));
    if (controller) controller.abort();
    controller = new AbortController();
    try {
      const response = await fetch(`/api/sugerencias?q=${encodeURIComponent(q)}`, { signal: controller.signal });
      if (!response.ok) return;
      const data = await response.json();
      cache.set(q, data);
      if (input.value.trim() === q) render(data);
    } catch {}
  };

  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) return close();
    timer = setTimeout(() => lookup(q), 150);
  });
  input.addEventListener("focus", () => {
    const q = input.value.trim();
    if (q.length >= 2 && q === shownFor && box.childElementCount) {
      box.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (box.hidden) return;
      event.preventDefault();
      setActive(active + (event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Enter" && !box.hidden && active >= 0) {
      event.preventDefault();
      window.location.href = options()[active].href;
    } else if (event.key === "Escape" && !box.hidden) {
      event.stopPropagation();
      close();
    }
  });
  // Keep the list open while it is being clicked; close it when the focus leaves the form.
  box.addEventListener("mousedown", (event) => event.preventDefault());
  input.addEventListener("blur", () => setTimeout(close, 120));
})();
