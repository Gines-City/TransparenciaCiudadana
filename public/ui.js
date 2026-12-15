// Shared by every page: the "back to top" button appears once a long page has been scrolled.
const toTop = document.querySelector(".to-top");
if (toTop) {
  let shown = false;
  const update = () => {
    const show = window.scrollY > window.innerHeight * 1.5;
    if (show !== shown) toTop.classList.toggle("is-visible", (shown = show));
  };
  window.addEventListener("scroll", update, { passive: true });
  update();
}

// Sortable tables: every table with a one-row header can be sorted by any column. A column is
// sorted as dates, numbers or text, whichever most of its cells look like; a cell can give its
// own value in data-sort. Rows that span several columns (totals) stay at the bottom.
const MONTHS = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, sept: 9, oct: 10, nov: 11, dic: 12 };
const MONTH_NAMES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };

function asDate(s) {
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return +m[1] * 10000 + +m[2] * 100 + +m[3];
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) return (m[3].length === 2 ? 2000 + +m[3] : +m[3]) * 10000 + +m[2] * 100 + +m[1];
  m = s.toLowerCase().match(/^(\d{1,2})(?:\s+de)?\s+([a-záéíóú]+)\.?(?:\s+de)?\s+(\d{4})/);
  if (m) {
    const mo = MONTHS[m[2]] ?? MONTH_NAMES[m[2]];
    if (mo) return +m[3] * 10000 + mo * 100 + +m[1];
  }
  return null;
}

function asNumber(s) {
  const m = s.replace(/ /g, " ").match(/^[^\d-]{0,3}(-?\d[\d.,\s]*)/);
  if (!m) return null;
  let t = m[1].replace(/\s/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const cellText = (cell) => (cell?.dataset.sort ?? cell?.textContent ?? "").replace(/\s+/g, " ").trim();
const isEmpty = (s) => !s || s === "—" || s === "-";

function columnKind(rows, i) {
  const values = rows.map((r) => cellText(r.cells[i])).filter((s) => !isEmpty(s));
  if (!values.length) return "text";
  if (values.filter((v) => asDate(v) !== null).length >= values.length * 0.7) return "date";
  if (values.filter((v) => asNumber(v) !== null).length >= values.length * 0.7) return "number";
  return "text";
}

function makeSortable(table) {
  const head = table.tHead;
  const body = table.tBodies[0];
  if (!head || head.rows.length !== 1 || !body || body.rows.length < 3) return;
  if (body.querySelector("[rowspan]")) return;
  const headers = [...head.rows[0].cells];
  if (headers.some((th) => th.colSpan > 1)) return;
  const collator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
  headers.forEach((th, i) => {
    if (th.querySelector("button")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sort-button";
    button.append(...th.childNodes);
    th.append(button);
    button.addEventListener("click", () => {
      const rows = [...body.rows];
      const sortable = rows.filter((r) => ![...r.cells].some((c) => c.colSpan > 1));
      const fixed = rows.filter((r) => !sortable.includes(r));
      const kind = columnKind(sortable, i);
      const current = th.getAttribute("aria-sort");
      const desc = current ? current === "ascending" : kind !== "text";
      const key = (r) => {
        const s = cellText(r.cells[i]);
        if (isEmpty(s)) return null;
        return kind === "date" ? asDate(s) : kind === "number" ? asNumber(s) : s;
      };
      const keyed = sortable.map((r, n) => ({ r, n, k: key(r) }));
      keyed.sort((a, b) => {
        if (a.k === null || b.k === null) return a.k === null && b.k === null ? a.n - b.n : a.k === null ? 1 : -1;
        const c = kind === "text" ? collator.compare(a.k, b.k) : a.k - b.k;
        return (desc ? -c : c) || a.n - b.n;
      });
      headers.forEach((h) => h.removeAttribute("aria-sort"));
      th.setAttribute("aria-sort", desc ? "descending" : "ascending");
      body.append(...keyed.map((x) => x.r), ...fixed);
      // Tint the sorted column (styles.css: .is-sorted-col).
      table.querySelectorAll(".is-sorted-col").forEach((c) => c.classList.remove("is-sorted-col"));
      sortable.forEach((r) => r.cells[i]?.classList.add("is-sorted-col"));
    });
  });
  table.classList.add("is-sortable");
}

// Amount bars: a header cell with data-bars gets a thin bar under each number of its column,
// as long as the column's largest value. Tables whose headers share a data-bars name share
// the scale (a table split in two, "Ver las otras…").
function addCellBars() {
  const groups = new Map();
  document.querySelectorAll("th[data-bars]").forEach((th, n) => {
    const table = th.closest("table");
    if (!table) return;
    const name = th.dataset.bars || `bars-${n}`;
    const cells = [...table.tBodies].flatMap((b) => [...b.rows]).map((r) => r.cells[th.cellIndex]).filter((c) => c && c.colSpan === 1);
    groups.set(name, [...(groups.get(name) ?? []), ...cells]);
  });
  for (const cells of groups.values()) {
    const values = cells.map((c) => {
      const s = cellText(c);
      return isEmpty(s) ? null : asNumber(s);
    });
    const max = Math.max(0, ...values.filter((v) => v !== null));
    if (!max) continue;
    cells.forEach((cell, n) => {
      const v = values[n];
      if (!(v > 0)) return;
      const bar = document.createElement("span");
      bar.className = `cell-bar w-${Math.max(1, Math.min(100, Math.round((v / max) * 100)))}`;
      bar.setAttribute("aria-hidden", "true");
      cell.append(bar);
    });
  }
}

addCellBars();
document.querySelectorAll("table").forEach(makeSortable);

// Scrolling tables. A table that fits its box lets the box overflow so its header can stick
// under the site header while the page scrolls; a wider one scrolls sideways with its first
// column pinned, a shadow once scrolled and a fade on the side with more to see (and, when
// long, scrolls down inside a box of limited height, with its header stuck to the top).
const root = document.documentElement;
const siteHeader = document.querySelector(".site-header");
const resizer = "ResizeObserver" in window ? new ResizeObserver((entries) => entries.forEach((e) => e.target._update?.())) : null;
if (siteHeader) {
  const setHeader = () => root.style.setProperty("--header-h", `${siteHeader.offsetHeight}px`);
  siteHeader._update = setHeader;
  setHeader();
  resizer?.observe(siteHeader);
}
document.querySelectorAll(".table-scroll").forEach((box) => {
  const table = box.querySelector("table");
  if (!table) return;
  const update = () => {
    const fits = table.offsetWidth <= box.clientWidth + 1;
    box.classList.toggle("fits", fits);
    box.classList.toggle("is-scrolled", !fits && box.scrollLeft > 2);
    box.classList.toggle("more-right", !fits && box.scrollLeft + box.clientWidth < box.scrollWidth - 2);
    // A long, wide table scrolls inside its own box so its header can still stick.
    box.classList.toggle("is-tall", !fits && (table.tBodies[0]?.rows.length ?? 0) > 15);
  };
  box._update = table._update = update;
  box.addEventListener("scroll", update, { passive: true });
  resizer?.observe(box);
  resizer?.observe(table);
  update();
});

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const canObserve = "IntersectionObserver" in window;

// Charts: bars grow in, one after another, the first time a chart comes into view.
if (!reduceMotion && canObserve) {
  const grow = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.replace("is-pending", "is-growing");
        grow.unobserve(e.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px" }
  );
  document.querySelectorAll(".chart").forEach((chart) => {
    const marks = chart.querySelectorAll(".hbar-fill, .vchart-cols li");
    if (!marks.length) return;
    const step = Math.min(40, 600 / marks.length);
    marks.forEach((m, i) => m.style.setProperty("--delay", `${Math.round(i * step)}ms`));
    chart.classList.add("is-pending");
    grow.observe(chart);
  });
}

// Chart tooltips (data-tip) show on hover; on a touch screen a tap shows one and hides the rest.
let tipShown = null;
document.addEventListener("click", (event) => {
  const mark = event.target.closest?.(".chart [data-tip]");
  if (tipShown && tipShown !== mark) tipShown.classList.remove("show-tip");
  tipShown = mark && !mark.classList.contains("show-tip") ? mark : null;
  mark?.classList.toggle("show-tip", Boolean(tipShown));
});

// Headline numbers count up from zero when first seen ("1.234", "56", "12.345 €").
function countUp(el) {
  const text = el.textContent.trim();
  const m = text.match(/^(\d{1,3}(?:\.\d{3})+|\d+)(\s*€)?$/);
  if (!m) return;
  const target = Number(m[1].replace(/\./g, ""));
  if (target < 10) return;
  el.dataset.final = text;
  const dots = m[1].includes(".");
  const show = (n) => (dots ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".") : String(n)) + (m[2] ?? "");
  const start = performance.now();
  const duration = 900;
  const frame = (now) => {
    const t = Math.min(1, (now - start) / duration);
    el.textContent = show(Math.round(target * (1 - Math.pow(1 - t, 3))));
    if (t < 1) requestAnimationFrame(frame);
  };
  el.textContent = show(0);
  requestAnimationFrame(frame);
}

if (!reduceMotion && canObserve) {
  const counter = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      counter.unobserve(e.target);
      countUp(e.target);
    }
  });
  document.querySelectorAll(".tile-value").forEach((el) => counter.observe(el));
}

// Status line at the top of the footer (/api/pendiente): what the readers still have to read or
// copy, with a progress bar, or "Todo al día"; and, apart, what they could not read or copy.
const statusBox = document.getElementById("site-status");
if (statusBox) {
  const ago = (iso) => {
    const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (!(min >= 0)) return "";
    if (min < 2) return "hace un momento";
    if (min < 60) return `hace ${min} min`;
    const h = Math.round(min / 60);
    return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`;
  };
  const node = (tag, className, text) => {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const docs = (n) => `${n.toLocaleString("es-ES")} ${n === 1 ? "documento" : "documentos"}`;
  // Each group; a failed one also lists its documents, linked to the official original.
  const list = (items) => {
    const ul = node("ul");
    for (const item of items) {
      const li = node("li");
      li.append(node("span", "muted", `${item.fuente}: `), document.createTextNode(item.texto));
      if (item.docs?.length) {
        const docsBox = node("details", "site-status-docs");
        docsBox.append(node("summary", "", item.docs.length < item.n ? `ver los ${item.docs.length} primeros` : "ver cuáles"));
        const ol = node("ol");
        for (const d of item.docs) {
          const a = node("a", "", d.titulo);
          a.href = d.enlace;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          const entry = node("li");
          entry.append(a);
          ol.append(entry);
        }
        docsBox.append(ol);
        li.append(docsBox);
      }
      ul.append(li);
    }
    return ul;
  };
  fetch("/api/pendiente")
    .then((r) => (r.ok ? r.json() : null))
    .then((s) => {
      if (!s) return;
      const when = s.revisado ? ` · revisado ${ago(s.revisado)}` : "";
      const failed = s.fallido ?? 0;
      const pendingItems = s.items.filter((i) => (i.estado ?? "pendiente") === "pendiente");
      const failedItems = s.items.filter((i) => i.estado === "fallido");
      statusBox.classList.toggle("is-busy", !s.alDia);

      const line = node("p", "site-status-line");
      line.append(node("span", "site-status-dot"));
      if (s.alDia) {
        line.append(node("strong", "", "Todo al día:"), node("span", "muted", `no queda nada pendiente de leer ni copiar${when}.`));
        statusBox.append(line);
      } else {
        const share = s.total ? Math.max(0, s.total - s.pendiente) / s.total : 0;
        line.append(
          node("strong", "", `${docs(s.pendiente)} ${s.pendiente === 1 ? "pendiente" : "pendientes"}`),
          node("span", "muted", `de leer o copiar (${Math.floor(share * 1000) / 10} % al día)${when}.`)
        );
        const bar = node("span", "site-status-bar");
        bar.setAttribute("aria-hidden", "true");
        const fill = node("span", "site-status-fill");
        fill.style.setProperty("--done", share.toFixed(4));
        bar.append(fill);
        statusBox.append(line, bar);
      }

      if (failed) {
        const fail = node("p", "site-status-line site-status-failed");
        fail.append(
          node("span", "site-status-dot"),
          node("strong", "", `${docs(failed)} no se ${failed === 1 ? "pudo" : "pudieron"} leer o copiar:`),
          node("span", "muted", "se intentó varias veces o el original ya no está.")
        );
        statusBox.append(fail);
      }

      if (pendingItems.length || failedItems.length) {
        const more = node("details", "site-status-more");
        more.append(node("summary", "", "Ver el detalle"));
        if (pendingItems.length) more.append(node("p", "site-status-group", "Pendiente"), list(pendingItems));
        if (failedItems.length) more.append(node("p", "site-status-group", "No se pudo"), list(failedItems));
        statusBox.append(more);
      }
      statusBox.hidden = false;
    })
    .catch(() => {});
}

// Floating tooltip for the warning signs next to contract amounts (.limit-flag, src/limits.ts):
// placed against the window, so a table scrolling inside its box does not clip it. Shown on
// hover and keyboard focus; a tap shows or hides it.
const flags = document.querySelectorAll(".limit-flag[data-tip]");
if (flags.length) {
  const tip = document.createElement("div");
  tip.className = "float-tip";
  tip.setAttribute("aria-hidden", "true");
  document.body.append(tip);
  let owner = null;
  const show = (flag) => {
    owner = flag;
    tip.textContent = flag.dataset.tip;
    tip.classList.add("is-shown");
    const r = flag.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const left = Math.max(12, Math.min(innerWidth - t.width - 12, r.left + r.width / 2 - t.width / 2));
    const above = r.top - t.height - 8;
    tip.style.setProperty("left", `${left}px`);
    tip.style.setProperty("top", `${above >= 8 ? above : r.bottom + 8}px`);
  };
  const hide = () => {
    owner = null;
    tip.classList.remove("is-shown");
  };
  flags.forEach((flag) => {
    flag.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && show(flag));
    flag.addEventListener("pointerleave", (e) => e.pointerType === "mouse" && hide());
    flag.addEventListener("focus", () => show(flag));
    flag.addEventListener("blur", hide);
    // A tap focuses the sign (showing it) before the click, so whether it was already open is
    // decided when the finger comes down.
    let wasOpen = false;
    flag.addEventListener("pointerdown", () => (wasOpen = owner === flag));
    flag.addEventListener("click", (e) => {
      e.preventDefault();
      if (wasOpen) hide();
      else show(flag);
      wasOpen = false;
    });
  });
  addEventListener("scroll", hide, { passive: true, capture: true });
  addEventListener("resize", hide);
}

// Printing (src/pages.ts, printHead): the "Imprimir" button under the title opens the browser's
// print dialog (where "Guardar como PDF" is too). Before any print, from the button or the
// browser's menu: today's date in the printed header, and charts drawn in full, not waiting to
// grow in when scrolled into view.
document.querySelectorAll("[data-print]").forEach((button) => {
  button.closest(".print-action")?.removeAttribute("hidden");
  button.addEventListener("click", () => window.print());
});
window.addEventListener("beforeprint", () => {
  const today = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric" }).format(new Date());
  document.querySelectorAll("[data-print-date]").forEach((el) => (el.textContent = today));
  document.querySelectorAll("[data-final]").forEach((el) => (el.textContent = el.dataset.final));
  document.querySelectorAll(".chart.is-pending, .chart.is-growing").forEach((chart) => chart.classList.remove("is-pending", "is-growing"));
  // The folded technical details of "Procedencia" go on paper too; folded again afterwards.
  document.querySelectorAll(".provenance-more:not([open])").forEach((box) => {
    box.open = true;
    window.addEventListener("afterprint", () => (box.open = false), { once: true });
  });
});
