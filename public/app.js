const statusEl = document.getElementById("status");
const cardsEl = document.getElementById("cards");
const paginationEl = document.getElementById("pagination");
const prevBtn = document.getElementById("prevPage");
const nextBtn = document.getElementById("nextPage");
const pageInfoEl = document.getElementById("pageInfo");
const categoryFilterEl = document.getElementById("categoryFilter");
const dateFromEl = document.getElementById("dateFrom");
const dateToEl = document.getElementById("dateTo");
const applyFiltersBtn = document.getElementById("applyFilters");
const resetFiltersBtn = document.getElementById("resetFilters");

const PAGE_SIZE = 9;
let currentPage = 1;
let cachedEntries = [];
let filteredEntries = [];
let currentFilters = {
  category: "",
  dateFrom: "",
  dateTo: ""
};

prevBtn.addEventListener("click", () => {
  currentPage -= 1;
  renderEntries();
});

nextBtn.addEventListener("click", () => {
  currentPage += 1;
  renderEntries();
});

function applyFilters() {
  const category = categoryFilterEl.value;
  const dateFrom = dateFromEl.value;
  const dateTo = dateToEl.value;

  currentFilters = { category, dateFrom, dateTo };

  filteredEntries = cachedEntries.filter(entry => {
    // Category filter
    if (category && entry.categoria !== category) {
      return false;
    }

    // Date range filter
    if (dateFrom || dateTo) {
      const entryDate = parseDate(entry.fechaPublicacion);
      if (!entryDate) return false;

      if (dateFrom) {
        const fromDate = new Date(dateFrom);
        if (entryDate < fromDate) return false;
      }

      if (dateTo) {
        const toDate = new Date(dateTo);
        // Add one day to include the end date
        toDate.setDate(toDate.getDate() + 1);
        if (entryDate >= toDate) return false;
      }
    }

    return true;
  });

  currentPage = 1;
  renderEntries();
}

function resetFilters() {
  categoryFilterEl.value = "";
  dateFromEl.value = "";
  dateToEl.value = "";
  currentFilters = { category: "", dateFrom: "", dateTo: "" };
  filteredEntries = [...cachedEntries];
  currentPage = 1;
  renderEntries();
}

function parseDate(dateString) {
  if (!dateString) return null;

  // Try to parse date in format DD/MM/YYYY or DD-MM-YYYY
  const parts = dateString.split(/[/-]/);
  if (parts.length === 3) {
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1; // Months are 0-indexed
    const year = parseInt(parts[2], 10);

    if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
      return new Date(year, month, day);
    }
  }

  return null;
}

function populateCategoryFilter() {
  const categories = new Set();
  cachedEntries.forEach(entry => {
    if (entry.categoria) {
      categories.add(entry.categoria);
    }
  });

  // Clear existing options (except the first one)
  while (categoryFilterEl.options.length > 1) {
    categoryFilterEl.remove(1);
  }

  // Add category options
  Array.from(categories).sort().forEach(category => {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    categoryFilterEl.appendChild(option);
  });
}

function renderEntries() {
  const entriesToRender = filteredEntries.length > 0 ? filteredEntries : cachedEntries;

  if (!entriesToRender.length) {
    statusEl.textContent = currentFilters.category || currentFilters.dateFrom || currentFilters.dateTo
      ? "No se encontraron publicaciones con los filtros seleccionados."
      : "Todavía no hay publicaciones procesadas.";
    cardsEl.hidden = true;
    paginationEl.hidden = true;
    return;
  }

  statusEl.hidden = true;
  cardsEl.hidden = false;
  paginationEl.hidden = false;
  cardsEl.innerHTML = "";

  const totalPages = Math.max(1, Math.ceil(entriesToRender.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  currentPage = safePage;
  const start = (safePage - 1) * PAGE_SIZE;
  const pageEntries = entriesToRender.slice(start, start + PAGE_SIZE);

  pageEntries.forEach((entry) => {
    const card = document.createElement("article");
    card.className = "card";

    const header = document.createElement("div");
    header.innerHTML = `
      <span class="pill">${entry.fechaPublicacion || "Fecha no disponible"}</span>
      <h3>${entry.procedimiento || "Procedimiento"}</h3>
    `;

    const meta = document.createElement("p");
    meta.textContent = entry.categoria ? `Categoria: ${entry.categoria}` : "Categoria no disponible";

    const resumen = document.createElement("p");
    resumen.textContent = entry.resumen || "Resumen pendiente.";

    const actions = document.createElement("div");
    actions.className = "card-actions";

    const shareUrl = `${window.location.origin}/p/${encodeURIComponent(entry.id)}`;
    const summaryLink = document.createElement("a");
    summaryLink.href = shareUrl;
    summaryLink.target = "_blank";
    summaryLink.rel = "noopener noreferrer";
    summaryLink.textContent = "Abrir resumen";

    const shareBtn = document.createElement("button");
    shareBtn.type = "button";
    shareBtn.className = "share-btn";
    shareBtn.textContent = "Compartir";
    shareBtn.addEventListener("click", async () => {
      const title = entry.procedimiento || "Transparencia Ciudadana";
      const text = entry.resumen || "Resumen disponible en Transparencia Ciudadana.";
      try {
        if (navigator.share) {
          await navigator.share({ title, text, url: shareUrl });
          return;
        }
      } catch {
        // ignore and fallback to clipboard
      }

      try {
        await navigator.clipboard.writeText(shareUrl);
        shareBtn.textContent = "Enlace copiado";
        setTimeout(() => {
          shareBtn.textContent = "Compartir";
        }, 2000);
      } catch {
        window.prompt("Copia el enlace:", shareUrl);
      }
    });

    const link = document.createElement("a");
    link.href = entry.link;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Ver documento";

    actions.append(summaryLink, shareBtn, link);

    // Our own copy, kept after the council removes the notice from its board.
    if (entry.copiaUrl) {
      const copy = document.createElement("a");
      copy.href = entry.copiaUrl;
      copy.target = "_blank";
      copy.rel = "noopener";
      copy.textContent = "Copia archivada";
      copy.title = "Copia guardada por Transparencia Ciudadana";
      actions.append(copy);
    }

    card.append(header, meta, resumen);

    // Agendas are listed in full on the entry's page; the card only says how many items.
    const puntos = entry.detalles?.puntos?.length ?? 0;
    if (puntos > 0) {
      const count = document.createElement("p");
      count.className = "agenda-count";
      const agenda = /convocatoria|sesi[oó]n|pleno|junta/i.test(entry.procedimiento || "");
      count.textContent = `${puntos} ${puntos === 1 ? "asunto" : "asuntos"}${agenda ? " en el orden del día" : ""} · ver en la ficha`;
      card.append(count);
    }
    card.append(actions);
    cardsEl.appendChild(card);
  });

  pageInfoEl.textContent = `Pagina ${safePage} de ${totalPages}`;
  prevBtn.disabled = safePage <= 1;
  nextBtn.disabled = safePage >= totalPages;
}

async function loadEntries() {
  try {
    const response = await fetch("/api/entries", { cache: "no-store" });
    if (!response.ok) {
      throw new Error("No se pudo cargar la información.");
    }
    const data = await response.json();
    cachedEntries = Array.isArray(data) ? data : [];
    filteredEntries = [...cachedEntries];
    currentPage = 1;

    // Populate category filter dropdown
    populateCategoryFilter();

    renderEntries();
  } catch (error) {
    statusEl.textContent = "No se pudo cargar la información en este momento.";
    cardsEl.hidden = true;
    paginationEl.hidden = true;
  }
}

// Event listeners for filter buttons
applyFiltersBtn.addEventListener("click", applyFilters);
resetFiltersBtn.addEventListener("click", resetFilters);

// Also apply filters when Enter key is pressed in date inputs
dateFromEl.addEventListener("keypress", (e) => {
  if (e.key === "Enter") applyFilters();
});

dateToEl.addEventListener("keypress", (e) => {
  if (e.key === "Enter") applyFilters();
});

loadEntries();
