// Publicaciones feed: board entries and BOP notices in one list, filtered in the browser.

const PAGE_SIZE = 12;
const NO_SUMMARY = "Resumen no disponible";

const statusEl = document.getElementById("status");
const cardsEl = document.getElementById("cards");
const paginationEl = document.getElementById("pagination");
const prevBtn = document.getElementById("prevPage");
const nextBtn = document.getElementById("nextPage");
const pageInfoEl = document.getElementById("pageInfo");
const form = document.getElementById("filters");
const qEl = document.getElementById("q");
const categoryEl = document.getElementById("category");
const fromEl = document.getElementById("from");
const toEl = document.getElementById("to");
const activeEl = document.getElementById("activeFilters");
const toggleEl = document.getElementById("filtersToggle");
const countEl = document.getElementById("filtersCount");
const quickDates = [...form.querySelectorAll(".quick-date")];

let items = [];
let visible = [];
let page = 1;
let words = [];
let categoryTotal = new Map();

const sourceValue = () => form.elements.source.value;
const SOURCE_NAMES = { tablon: "Tablón", bop: "BOP" };

function dateValue(value) {
  const [d, m, y] = (value || "").split("/").map(Number);
  return d && m && y ? Date.UTC(y, m - 1, d) : 0;
}

function normalize(text) {
  return (text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

// The words of the search, marked in a text without regard to accents or case.
function highlighted(text) {
  if (!words.length || !text) return [document.createTextNode(text || "")];
  // Normalised text, with each of its characters mapped back to the original.
  let flat = "";
  const origin = [];
  for (let i = 0; i < text.length; i++) {
    const n = normalize(text[i]);
    for (const c of n) {
      flat += c;
      origin.push(i);
    }
  }
  const ranges = [];
  for (const word of words) {
    let at = flat.indexOf(word);
    while (at !== -1) {
      ranges.push([origin[at], origin[at + word.length - 1] + 1]);
      at = flat.indexOf(word, at + word.length);
    }
  }
  if (!ranges.length) return [document.createTextNode(text)];
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  const nodes = [];
  let pos = 0;
  for (const [a, b] of merged) {
    if (a > pos) nodes.push(document.createTextNode(text.slice(pos, a)));
    const mark = document.createElement("mark");
    mark.textContent = text.slice(a, b);
    nodes.push(mark);
    pos = b;
  }
  if (pos < text.length) nodes.push(document.createTextNode(text.slice(pos)));
  return nodes;
}

function fromEntry(entry) {
  const summary = entry.resumen || "";
  const facts = entry.detalles?.datos ?? [];
  const puntos = entry.detalles?.puntos ?? [];
  const title = entry.titulo || entry.procedimiento || "Publicación";
  return {
    kind: "tablon",
    time: dateValue(entry.fechaPublicacion),
    fecha: entry.fechaPublicacion,
    title,
    subtitle: [entry.categoria, entry.titulo ? entry.procedimiento : ""].filter(Boolean).join(" · "),
    category: entry.categoria || "",
    summary,
    hasSummary: Boolean(summary) && !summary.startsWith(NO_SUMMARY),
    facts: facts.slice(0, 2),
    puntos: puntos.length,
    agenda: /convocatoria|sesi[oó]n|pleno|junta/i.test(entry.procedimiento || ""),
    page: `/p/${encodeURIComponent(entry.id)}`,
    official: entry.link,
    copy: entry.copiaUrl || null,
    withdrawn: Boolean(entry.retirado),
    search: normalize(
      [title, entry.procedimiento, entry.categoria, summary, ...facts.map((f) => `${f.etiqueta} ${f.valor}`), ...puntos.map((p) => p.texto), ...(entry.expedientes || [])].join(" ")
    )
  };
}

function fromBop(notice) {
  return {
    kind: "bop",
    time: dateValue(notice.fecha),
    fecha: notice.fecha,
    title: notice.titulo,
    subtitle: `BOP núm. ${notice.boletin} · ${notice.cve}`,
    category: "",
    summary: "",
    hasSummary: false,
    facts: [],
    puntos: 0,
    agenda: false,
    page: `/bop/${notice.cve}`,
    official: notice.url,
    copy: notice.copiaUrl || null,
    search: normalize([notice.titulo, notice.cve, ...(notice.expedientes || []), ...(notice.resoluciones || [])].join(" "))
  };
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Same rule as the server (src/pages.ts, newTabLinks): links that leave the site and the
// site's document pages and archived copies open in a new tab.
const opensInNewTab = (href) => {
  const url = new URL(href, location.href);
  return url.origin !== location.origin || /^\/(?:p|bop|archivo)\//.test(url.pathname);
};

function link(href, text, className, external) {
  const a = el("a", className, text);
  a.href = href;
  if (external || opensInNewTab(href)) {
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
  return a;
}

function renderCard(item) {
  const card = el("article", `card card-${item.kind}`);

  const meta = el("div", "doc-meta");
  meta.append(el("span", `chip chip-${item.kind}`, item.kind === "bop" ? "BOP" : "Tablón"), el("span", "", item.fecha || ""));
  if (item.subtitle) meta.append(el("span", "", item.subtitle));

  const title = el("h3");
  const titleLink = link(item.page, "");
  titleLink.append(...highlighted(item.title));
  title.append(titleLink);
  card.append(meta, title);

  if (item.hasSummary) {
    const summary = el("p", "card-summary");
    summary.append(...highlighted(item.summary));
    card.append(summary);
  }
  else if (item.kind === "tablon") {
    const reason = item.copy
      ? "Documento escaneado: no tiene texto que resumir. Puedes consultar la copia."
      : item.withdrawn
        ? "El Ayuntamiento lo retiró antes de que pudiéramos leerlo."
        : "Resumen pendiente.";
    card.append(el("p", "card-summary muted", reason));
  }

  if (item.facts.length) {
    const facts = el("dl", "card-facts");
    for (const fact of item.facts) {
      const row = el("div");
      row.append(el("dt", "", fact.etiqueta), el("dd", "", fact.valor));
      facts.append(row);
    }
    card.append(facts);
  }

  if (item.puntos > 0) {
    card.append(el("p", "card-agenda", `${item.puntos} ${item.puntos === 1 ? "asunto" : "asuntos"}${item.agenda ? " en el orden del día" : ""}`));
  }

  const links = el("div", "card-links");
  links.append(link(item.page, "Ver ficha", "button small"));
  if (item.official) links.append(link(item.official, "Original", "small-link", true));
  if (item.copy) links.append(link(item.copy, "Copia", "small-link", true));
  card.append(links);
  return card;
}

// Quick periods: the last 7 or 30 days, or this year, up to today (dates as the inputs write them).
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function periodStart(key) {
  const today = new Date();
  if (key === "year") return `${today.getFullYear()}-01-01`;
  const d = new Date(today);
  d.setDate(d.getDate() - Number(key) + 1);
  return isoDay(d);
}
const periodName = (key) => (key === "year" ? "Este año" : `Últimos ${key} días`);
const currentPeriod = () => quickDates.find((b) => fromEl.value === periodStart(b.dataset.days) && !toEl.value)?.dataset.days ?? null;

const dayName = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });

function applyFilters() {
  const q = normalize(qEl.value.trim());
  words = q ? q.split(/\s+/) : [];
  const source = sourceValue();
  const category = categoryEl.value;
  const from = fromEl.value ? Date.parse(`${fromEl.value}T00:00:00Z`) : 0;
  const to = toEl.value ? Date.parse(`${toEl.value}T00:00:00Z`) : 0;
  const others = items.filter(
    (item) =>
      (!source || item.kind === source) &&
      (!from || item.time >= from) &&
      (!to || item.time <= to) &&
      (!words.length || words.every((word) => item.search.includes(word)))
  );
  visible = category ? others.filter((item) => item.category === category) : others;
  updateCategoryCounts(others);
  updateActive();
  page = 1;
  render(true);
}

// Each category with how many publications the other filters leave in it.
function updateCategoryCounts(list) {
  const counts = new Map();
  for (const item of list) if (item.category) counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
  for (const option of categoryEl.options) {
    const n = option.value ? counts.get(option.value) ?? 0 : list.length;
    option.textContent = `${option.value || "Todas"} (${n.toLocaleString("es-ES")})`;
  }
}

// The filters in use, as chips that remove one each; the phone toggle shows how many.
function updateActive() {
  const chips = [];
  const chip = (text, clear) => {
    const button = el("button", "active-chip");
    button.type = "button";
    button.setAttribute("aria-label", `Quitar filtro: ${text}`);
    button.append(el("span", "", text), el("span", "x", "✕"));
    button.addEventListener("click", () => {
      clear();
      applyFilters();
      qEl.focus({ preventScroll: true });
    });
    chips.push(button);
  };
  if (qEl.value.trim()) chip(`«${qEl.value.trim()}»`, () => (qEl.value = ""));
  if (sourceValue()) chip(SOURCE_NAMES[sourceValue()], () => (form.querySelector('input[name="source"][value=""]').checked = true));
  if (categoryEl.value) chip(categoryEl.value, () => (categoryEl.value = ""));
  const period = currentPeriod();
  quickDates.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.days === period)));
  const clearDates = () => {
    fromEl.value = "";
    toEl.value = "";
  };
  if (period) chip(periodName(period), clearDates);
  else if (fromEl.value && toEl.value) chip(`${dayName(fromEl.value)} – ${dayName(toEl.value)}`, clearDates);
  else if (fromEl.value) chip(`Desde ${dayName(fromEl.value)}`, () => (fromEl.value = ""));
  else if (toEl.value) chip(`Hasta ${dayName(toEl.value)}`, () => (toEl.value = ""));
  if (chips.length > 1) {
    const all = el("button", "active-chip clear-all", "Quitar todos");
    all.type = "button";
    all.addEventListener("click", () => form.reset());
    chips.push(all);
  }
  activeEl.replaceChildren(...chips);
  activeEl.hidden = !chips.length;
  // The toggle counts the filters it hides (not the search box).
  const hidden = [sourceValue(), categoryEl.value, fromEl.value || toEl.value].filter(Boolean).length;
  countEl.textContent = String(hidden);
  countEl.hidden = !hidden;
}

let lastCount = null;
function render(refresh = false) {
  cardsEl.replaceChildren();
  if (!visible.length) {
    statusEl.hidden = false;
    statusEl.textContent = items.length ? "Ninguna publicación coincide con los filtros." : "Todavía no hay publicaciones.";
    paginationEl.hidden = true;
    return;
  }
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  page = Math.min(Math.max(1, page), pages);
  statusEl.hidden = false;
  statusEl.textContent = `${visible.length.toLocaleString("es-ES")} ${visible.length === 1 ? "publicación" : "publicaciones"}`;
  if (refresh && lastCount !== null && lastCount !== visible.length) replay(statusEl, "is-changed");
  lastCount = visible.length;
  for (const item of visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)) cardsEl.append(renderCard(item));
  replay(cardsEl, "is-refreshing");
  paginationEl.hidden = pages <= 1;
  pageInfoEl.textContent = `Página ${page} de ${pages}`;
  prevBtn.disabled = page <= 1;
  nextBtn.disabled = page >= pages;
}

// Restart a CSS animation (styles.css) by removing and adding its class.
function replay(node, className) {
  node.classList.remove(className);
  void node.offsetWidth;
  node.classList.add(className);
}

async function load() {
  try {
    const [entries, bop] = await Promise.all(
      ["/api/entries", "/api/bop"].map(async (url) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(url);
        return response.json();
      })
    );
    items = [...entries.map(fromEntry), ...bop.map(fromBop)].sort((a, b) => b.time - a.time || (a.kind === "tablon" ? -1 : 1));
    for (const category of [...new Set(entries.map((e) => e.categoria).filter(Boolean))].sort()) {
      categoryEl.append(new Option(category, category));
    }
    visible = items;
    updateCategoryCounts(items);
    lastCount = items.length;
    render();
  } catch {
    statusEl.textContent = "No se pudo cargar la información en este momento.";
  }
}

prevBtn.addEventListener("click", () => {
  page -= 1;
  render();
  cardsEl.scrollIntoView({ behavior: "smooth", block: "start" });
});
nextBtn.addEventListener("click", () => {
  page += 1;
  render();
  cardsEl.scrollIntoView({ behavior: "smooth", block: "start" });
});
form.addEventListener("input", applyFilters);
quickDates.forEach((button) =>
  button.addEventListener("click", () => {
    const on = button.getAttribute("aria-pressed") === "true";
    fromEl.value = on ? "" : periodStart(button.dataset.days);
    toEl.value = "";
    applyFilters();
  })
);
toggleEl.addEventListener("click", () => {
  const open = !form.classList.contains("is-open");
  form.classList.toggle("is-open", open);
  toggleEl.setAttribute("aria-expanded", String(open));
});
form.addEventListener("submit", (event) => event.preventDefault());
form.addEventListener("reset", () => setTimeout(applyFilters, 0));

load();
