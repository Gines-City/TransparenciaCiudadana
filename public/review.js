// The review pages (/admin/dijeron, /admin/curiosidades; src/reviewShell.ts): decisions without
// reloading, undo, bulk discard, filters that apply on change and keyboard shortcuts.
// The token is the one /admin keeps in this tab (admin.js), asked for if Access is not in front.
const KEY = "adminToken";
const base = document.body.dataset.base;
const view = new URLSearchParams(location.search).get("ver") || "pendientes";
const list = document.querySelector(".rv-list");
const toast = document.querySelector(".rv-toast");
const bulkBar = document.querySelector(".rv-bulk");
const STATE_OF = { publicada: "publicadas", descartada: "descartadas", pendiente: "pendientes" };
const NAME = { publicada: "Publicada", descartada: "Descartada", pendiente: "Vuelve a pendientes" };
let undo = null;
let toastTimer;

const cards = () => [...list.querySelectorAll(".rv-card")];
const current = () => list.querySelector(".rv-card.is-current");

async function post(body) {
  const send = () =>
    fetch(`${base}/revisar`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(sessionStorage.getItem(KEY) ? { authorization: `Bearer ${sessionStorage.getItem(KEY)}` } : {}) },
      body: JSON.stringify(body)
    });
  let r = await send();
  if (r.status === 401) {
    const t = prompt("Token de administración");
    if (!t) return false;
    sessionStorage.setItem(KEY, t);
    r = await send();
  }
  if (!r.ok) {
    showToast(`No se pudo guardar (${r.status}).`);
    return false;
  }
  return true;
}

function count(state, delta) {
  const el = document.querySelector(`[data-count="${state}"]`);
  if (el) el.textContent = String(Math.max(0, Number(el.textContent) + delta));
}

function showToast(text, onUndo) {
  undo = onUndo ?? null;
  toast.querySelector("span").textContent = text;
  toast.querySelector("[data-undo]").hidden = !onUndo;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.hidden = true), 7000);
}

function focusCard(card) {
  for (const c of cards()) c.classList.toggle("is-current", c === card);
  if (!card) return;
  if (!card.contains(document.activeElement)) card.focus({ preventScroll: true });
  card.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function emptyCheck() {
  if (cards().length) return;
  const more = document.createElement("div");
  more.className = "panel rv-empty";
  const done = document.createElement("p");
  done.className = "rv-done";
  done.textContent = "✓ Página revisada.";
  const link = document.createElement("a");
  link.className = "button small";
  link.href = location.href;
  link.textContent = "Cargar las siguientes";
  const p = document.createElement("p");
  p.append(link);
  more.append(done, p);
  list.append(more);
}

// Takes the card out of this view (with its place kept, for undo) or marks it in place.
function leave(card) {
  const place = { parent: card.parentNode, next: card.nextElementSibling };
  const next = card.nextElementSibling?.classList.contains("rv-card") ? card.nextElementSibling : card.previousElementSibling;
  card.classList.add("is-leaving");
  setTimeout(() => {
    card.remove();
    card.classList.remove("is-leaving", "is-current");
    if (next?.classList.contains("rv-card")) focusCard(next);
    emptyCheck();
    updateBulk();
  }, 180);
  return () => {
    list.querySelector(".rv-empty")?.remove();
    place.parent.insertBefore(card, place.next?.isConnected ? place.next : null);
    focusCard(card);
  };
}

async function decide(card, estado) {
  if (!card || card.dataset.busy) return;
  card.dataset.busy = "1";
  const body = {
    id: card.dataset.id,
    estado,
    nota: card.querySelector("input[name=nota]")?.value ?? "",
    confirmados: [...card.querySelectorAll("input[name=c]:checked")].map((i) => i.value),
    partidas: [...card.querySelectorAll("input[name=p]:checked")].map((i) => Number(i.value))
  };
  const ok = await post(body);
  delete card.dataset.busy;
  if (!ok) return;
  const to = STATE_OF[estado];
  if (to === view) {
    card.classList.add("is-saved");
    setTimeout(() => card.classList.remove("is-saved"), 900);
    return showToast("Guardado.");
  }
  count(view, -1);
  count(to, 1);
  const restore = leave(card);
  // Undo puts a pending item back to pending; a decision on a reviewed one is undone by hand.
  showToast(
    NAME[estado] + ".",
    view === "pendientes"
      ? async () => {
          if (!(await post({ id: body.id, estado: "pendiente" }))) return;
          count(view, 1);
          count(to, -1);
          restore();
          showToast("Deshecho.");
        }
      : null
  );
}

// --- Selection and bulk discard ---------------------------------------------------------
const selected = () => cards().filter((c) => c.querySelector(".rv-select")?.checked);
function updateBulk() {
  const n = selected().length;
  bulkBar.hidden = !n || view === "descartadas";
  bulkBar.querySelector(".rv-bulk-n").textContent = `${n} ${n === 1 ? "seleccionada" : "seleccionadas"}`;
  for (const c of cards()) c.classList.toggle("is-selected", c.querySelector(".rv-select")?.checked);
}

async function bulkDiscard() {
  const chosen = selected();
  if (!chosen.length) return;
  if (!confirm(`¿Descartar ${chosen.length}?`)) return;
  const ids = chosen.map((c) => c.dataset.id);
  if (!(await post({ ids, estado: "descartada" }))) return;
  count(view, -ids.length);
  count("descartadas", ids.length);
  const restores = chosen.map((c) => {
    c.querySelector(".rv-select").checked = false;
    return leave(c);
  });
  showToast(
    `${ids.length} descartadas.`,
    view === "pendientes"
      ? async () => {
          for (const id of ids) if (!(await post({ id, estado: "pendiente" }))) return;
          count(view, ids.length);
          count("descartadas", -ids.length);
          restores.reverse().forEach((r) => r());
          showToast("Deshecho.");
        }
      : null
  );
}

// --- Events -------------------------------------------------------------------------------
document.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-estado]");
  if (b) return decide(b.closest(".rv-card"), b.dataset.estado);
  if (e.target.closest("[data-undo]")) return undo?.();
  const bulk = e.target.closest("[data-bulk]");
  if (bulk?.dataset.bulk === "descartada") return bulkDiscard();
  if (bulk?.dataset.bulk === "ninguna") {
    for (const c of selected()) c.querySelector(".rv-select").checked = false;
    return updateBulk();
  }
  const keys = e.target.closest(".rv-keys-btn");
  if (keys) {
    const panel = document.getElementById("rv-keys");
    panel.hidden = !panel.hidden;
    keys.setAttribute("aria-expanded", String(!panel.hidden));
    return;
  }
  const card = e.target.closest(".rv-card");
  if (card && !card.classList.contains("is-current")) focusCard(card);
});
document.addEventListener("change", (e) => {
  if (e.target.matches(".rv-select")) return updateBulk();
  // Filters apply as soon as they change, from the first page.
  if (e.target.matches(".rv-bar select")) e.target.form.submit();
});

const next = (step) => {
  const all = cards();
  const i = all.indexOf(current());
  focusCard(all[Math.min(all.length - 1, Math.max(0, i + step))] ?? all[0]);
};
document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.matches("input[type=text], input[type=search], textarea, select")) {
    if (e.key === "Escape") e.target.blur();
    return;
  }
  const card = current();
  const act = {
    j: () => next(1),
    k: () => next(-1),
    p: () => decide(card, "publicada"),
    d: () => decide(card, "descartada"),
    o: () => card?.dataset.open && open(card.dataset.open, "_blank", "noopener"),
    n: () => {
      const note = card?.querySelector(".rv-note");
      if (!note) return;
      note.open = true;
      note.querySelector("input").focus();
    },
    x: () => {
      const box = card?.querySelector(".rv-select");
      if (!box) return;
      box.checked = !box.checked;
      updateBulk();
    },
    z: () => undo?.(),
    "/": () => document.querySelector(".rv-search input")?.focus(),
    "?": () => document.querySelector(".rv-keys-btn")?.click()
  }[e.key];
  if (!act) return;
  e.preventDefault();
  act();
});
// Enter in the note publishes, as the most common reason to write one.
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches(".rv-note input")) {
    e.preventDefault();
    decide(e.target.closest(".rv-card"), view === "descartadas" ? "descartada" : "publicada");
  }
});

if (cards().length) focusCard(cards()[0]);
