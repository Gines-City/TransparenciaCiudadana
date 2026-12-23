// Charts drawn in HTML so their text stays real, readable text at every screen width.
// Bar lengths use the percentage classes in styles.css (w-/h-/l-/b-0…100) because the
// Content Security Policy does not allow inline styles. Every chart keeps its data
// table under "Ver datos" and a tooltip per mark (data-tip, drawn by styles.css; public/ui.js
// shows it on tap). Bars grow in when the chart is first scrolled into view (public/ui.js).

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// Share of the axis as a whole percentage; anything above zero gets at least 1 %.
function share(value: number, max: number): number {
  if (!(value > 0) || !(max > 0)) return 0;
  return Math.max(1, Math.min(100, Math.round((value / max) * 100)));
}

export type HBarRow = { label: string; value: number; peer?: number; tip?: string; own?: boolean }; // own: this town, in a comparison with others

export type HBarOptions = {
  format: (v: number) => string;
  seriesName?: string; // shown above the value column when there is a comparison
  peerName?: string; // legend text for the comparison tick
  peerShort?: string; // column heading for the comparison values
  table: string; // the "Ver datos" block
};

// Horizontal bars: label, bar (with an optional comparison tick) and the value(s).
// On a phone the label sits on its own line above the bar.
export function hbars(title: string, rows: HBarRow[], o: HBarOptions): string {
  if (!rows.length) return "";
  const compare = rows.some((r) => r.peer !== undefined);
  const max = Math.max(...rows.map((r) => Math.max(r.value, r.peer ?? 0))) || 1;
  const head = compare
    ? `<li class="hbar hbar-head" aria-hidden="true"><span class="hbar-label"></span><span class="hbar-track"></span><span class="hbar-value">${escape(o.seriesName ?? "")}</span><span class="hbar-peer-value">${escape(o.peerShort ?? "Media")}</span></li>`
    : "";
  const items = rows
    .map((r) => {
      const tick = compare && (r.peer ?? 0) > 0 ? `<span class="hbar-tick l-${share(r.peer!, max)}"></span>` : "";
      const peerValue = compare
        ? `<span class="hbar-peer-value"><span class="sr-only">${escape(o.peerShort ?? "Media")}: </span>${(r.peer ?? 0) > 0 ? escape(o.format(r.peer!)) : "—"}</span>`
        : "";
      return `<li class="hbar${r.own ? " hbar-own" : ""}" data-tip="${escape(r.tip ?? `${r.label}: ${o.format(r.value)}`)}"><span class="hbar-label">${escape(r.label)}</span><span class="hbar-track" aria-hidden="true"><span class="hbar-fill w-${share(r.value, max)}"></span>${tick}</span><span class="hbar-value">${escape(o.format(r.value))}</span>${peerValue}</li>`;
    })
    .join("");
  const legend = compare
    ? `<ul class="legend" aria-hidden="true"><li><span class="key key-bar"></span>${escape(o.seriesName ?? "")}</li><li><span class="key key-peer"></span>${escape(o.peerName ?? "")}</li></ul>`
    : "";
  return `<figure class="chart"><figcaption>${escape(title)}</figcaption>${legend}<ul class="hbars${compare ? " has-peer" : ""}">${head}${items}</ul>${o.table}</figure>`;
}

export type ColumnDatum = { label: string; values: number[] };

export type ColumnOptions = {
  names: string[]; // one per series; with two, the first is drawn as an outline (planned)
  format: (v: number) => string; // tooltip and value labels
  axisFormat: (v: number) => string;
  niceMax: (v: number) => number;
  table: string;
  valueFormat?: (v: number) => string; // value written above a bar (default: format)
  labelIndexes?: number[]; // columns whose value is written above the bar (default: the last)
  // Labelled spans under the columns (e.g. who governed): column indexes, inclusive.
  // party: class key of the governing party, drawn in its colour.
  bands?: { start: number; end: number; label: string; title: string; party?: string }[];
};

// Vertical columns over time. Axis labels are thinned to fit, counting back from the
// latest (always labelled): the step is estimated separately for a phone (about 250px of
// plot) and a desktop (about 800px). A parenthetical note in a label ("2026 (previsto)")
// is dropped on phones; the data table keeps the full label. A provisional figure ("2025*",
// "2026 (previsto)") is drawn hatched.
export function vcolumns(title: string, data: ColumnDatum[], o: ColumnOptions): string {
  if (!data.length) return "";
  const n = data.length;
  const max = o.niceMax(Math.max(...data.flatMap((d) => d.values)));
  const labelled = o.labelIndexes ?? [n - 1];
  const two = o.names.length > 1;
  const parts = data.map((d) => {
    const m = d.label.match(/^(.*?)(\s*\(.*\))$/);
    return m ? { main: m[1], note: m[2] } : { main: d.label, note: "" };
  });
  const longest = (withNote: boolean) => Math.max(...parts.map((p) => (p.main + (withNote ? p.note : "")).length));
  const step = (plot: number, chars: number) => Math.max(1, Math.ceil((chars * 7 + 10) / (plot / n)));
  const phoneStep = step(250, longest(false));
  const deskStep = step(800, longest(true));
  const valueText = o.valueFormat ?? o.format;
  // Measured on the narrowest plot where the label shows: 500 px, or a phone's 250 px for the last
  // one, which there is aligned to the right edge of its column.
  const touches = (text: string, last: boolean) => {
    const width = text.length * 8.5;
    const reach = (plot: number) => plot / n - (two ? Math.min(25, (plot / n) * 0.34 + 1) : Math.min(15, (plot / n) * 0.3));
    return width / 2 > reach(500) || (last && width > 250 / n / 2 + reach(250));
  };
  const cols = data
    .map((d, i) => {
      const fromEnd = n - 1 - i;
      const estimate = /\*$/.test(parts[i].main) || /previst|avance|provisional|estimad|en curso/i.test(parts[i].note);
      // Tooltips near an edge open towards the middle so they stay inside the chart.
      const tipSide = i < n / 3 ? "tip-start" : i >= (2 * n) / 3 ? "tip-end" : "";
      const classes = [fromEnd % phoneStep ? "m-hide" : "", fromEnd % deskStep ? "d-hide" : "", estimate ? "is-estimate" : "", tipSide].filter(Boolean).join(" ");
      const bars = d.values
        .map((v, j) => `<span class="vbar${two && j === 0 ? " vbar-outline" : ""} h-${share(v, max)}"></span>`)
        .join("");
      const shown = [...d.values].reverse().find((v) => v > 0) ?? 0;
      // A label wide enough to touch the next column's bars rises above them; any other sits on its own bar.
      const near = touches(valueText(shown), i === n - 1) ? [...(i > 0 ? data[i - 1].values : []), ...(i < n - 1 ? data[i + 1].values : [])] : [];
      const top = Math.max(...d.values, ...near);
      const value =
        labelled.includes(i) && shown > 0
          ? `<span class="vbar-value b-${share(top, max)}${i === n - 1 ? "" : " vbar-value-extra"}">${escape(valueText(shown))}</span>`
          : "";
      const tip = `${d.label}: ${d.values.map((v, j) => (two ? `${o.names[j]} ${o.format(v)}` : o.format(v))).join(" · ")}`;
      const label = `${escape(parts[i].main)}${parts[i].note ? `<span class="label-note">${escape(parts[i].note)}</span>` : ""}`;
      return `<li${classes ? ` class="${classes}"` : ""} data-tip="${escape(tip)}"><span class="vbar-plot">${bars}${value}</span><span class="vbar-label">${label}</span></li>`;
    })
    .join("");
  const legend = two
    ? `<ul class="legend" aria-hidden="true"><li><span class="key key-outline"></span>${escape(o.names[0])}</li><li><span class="key key-bar"></span>${escape(o.names[1])}</li></ul>`
    : "";
  const bands = o.bands?.some((b) => b.label)
    ? `<ol class="vchart-bands">${o.bands
        .map((b) => `<li class="gs-${Math.min(40, b.end - b.start + 1)}${b.label ? "" : " is-empty"}${b.party ? ` band-${b.party}` : ""}"${b.title ? ` title="${escape(b.title)}"` : ""}><span>${escape(b.label)}</span></li>`)
        .join("")}</ol>`
    : "";
  return `<figure class="chart"><figcaption>${escape(title)}</figcaption>${legend}<div class="vchart" aria-hidden="true"><div class="vchart-axis"><span class="at-top">${escape(o.axisFormat(max))}</span><span class="at-mid">${escape(o.axisFormat(max / 2))}</span><span class="at-base">${escape(o.axisFormat(0))}</span></div><ol class="vchart-cols${two ? " paired" : ""}">${cols}</ol>${bands}</div>${o.table}</figure>`;
}
