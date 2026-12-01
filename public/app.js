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
const sourceEl = document.getElementById("source");
const categoryEl = document.getElementById("category");
const fromEl = document.getElementById("from");
const toEl = document.getElementById("to");

let items = [];
let visible = [];
let page = 1;

function dateValue(value) {
  const [d, m, y] = (value || "").split("/").map(Number);
  return d && m && y ? Date.UTC(y, m - 1, d) : 0;
}

function normalize(text) {
  return (text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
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
  title.append(link(item.page, item.title));
  card.append(meta, title);

  if (item.hasSummary) card.append(el("p", "card-summary", item.summary));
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

function applyFilters() {
  const q = normalize(qEl.value.trim());
  const source = sourceEl.value;
  const category = categoryEl.value;
  const from = fromEl.value ? Date.parse(`${fromEl.value}T00:00:00Z`) : 0;
  const to = toEl.value ? Date.parse(`${toEl.value}T00:00:00Z`) : 0;
  visible = items.filter(
    (item) =>
      (!source || item.kind === source) &&
      (!category || item.category === category) &&
      (!from || item.time >= from) &&
      (!to || item.time <= to) &&
      (!q || q.split(/\s+/).every((word) => item.search.includes(word)))
  );
  page = 1;
  render();
}

function render() {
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
  statusEl.textContent = `${visible.length.toLocaleString("es-ES")} publicaciones`;
  for (const item of visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)) cardsEl.append(renderCard(item));
  paginationEl.hidden = pages <= 1;
  pageInfoEl.textContent = `Página ${page} de ${pages}`;
  prevBtn.disabled = page <= 1;
  nextBtn.disabled = page >= pages;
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
form.addEventListener("submit", (event) => event.preventDefault());
form.addEventListener("reset", () => setTimeout(applyFilters, 0));

load();
