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
    });
  });
  table.classList.add("is-sortable");
}

document.querySelectorAll("table").forEach(makeSortable);
