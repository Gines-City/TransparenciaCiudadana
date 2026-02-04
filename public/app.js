const statusEl = document.getElementById("status");
const cardsEl = document.getElementById("cards");

async function loadEntries() {
  try {
    const response = await fetch("/api/entries", { cache: "no-store" });
    if (!response.ok) {
      throw new Error("No se pudo cargar la información.");
    }
    const data = await response.json();
    renderEntries(Array.isArray(data) ? data : []);
  } catch (error) {
    statusEl.textContent = "No se pudo cargar la información en este momento.";
    cardsEl.hidden = true;
  }
}

function renderEntries(entries) {
  if (!entries.length) {
    statusEl.textContent = "Todavía no hay publicaciones procesadas.";
    cardsEl.hidden = true;
    return;
  }

  statusEl.hidden = true;
  cardsEl.hidden = false;
  cardsEl.innerHTML = "";

  entries.forEach((entry) => {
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

    const link = document.createElement("a");
    link.href = entry.link;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Ver documento";

    card.append(header, meta, resumen, link);
    cardsEl.appendChild(card);
  });
}

loadEntries();
