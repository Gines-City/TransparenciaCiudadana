const statusEl = document.getElementById("status");
const cardsEl = document.getElementById("cards");
const paginationEl = document.getElementById("pagination");
const prevBtn = document.getElementById("prevPage");
const nextBtn = document.getElementById("nextPage");
const pageInfoEl = document.getElementById("pageInfo");

const PAGE_SIZE = 9;
let currentPage = 1;
let cachedEntries = [];

async function loadEntries() {
  try {
    const response = await fetch("/api/entries", { cache: "no-store" });
    if (!response.ok) {
      throw new Error("No se pudo cargar la información.");
    }
    const data = await response.json();
    cachedEntries = Array.isArray(data) ? data : [];
    currentPage = 1;
    renderEntries();
  } catch (error) {
    statusEl.textContent = "No se pudo cargar la información en este momento.";
    cardsEl.hidden = true;
    paginationEl.hidden = true;
  }
}

function renderEntries() {
  if (!cachedEntries.length) {
    statusEl.textContent = "Todavía no hay publicaciones procesadas.";
    cardsEl.hidden = true;
    paginationEl.hidden = true;
    return;
  }

  statusEl.hidden = true;
  cardsEl.hidden = false;
  paginationEl.hidden = false;
  cardsEl.innerHTML = "";

  const totalPages = Math.max(1, Math.ceil(cachedEntries.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  currentPage = safePage;
  const start = (safePage - 1) * PAGE_SIZE;
  const pageEntries = cachedEntries.slice(start, start + PAGE_SIZE);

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

    card.append(header, meta, resumen, actions);
    cardsEl.appendChild(card);
  });

  pageInfoEl.textContent = `Pagina ${safePage} de ${totalPages}`;
  prevBtn.disabled = safePage <= 1;
  nextBtn.disabled = safePage >= totalPages;
}

prevBtn.addEventListener("click", () => {
  currentPage -= 1;
  renderEntries();
});

nextBtn.addEventListener("click", () => {
  currentPage += 1;
  renderEntries();
});

loadEntries();
