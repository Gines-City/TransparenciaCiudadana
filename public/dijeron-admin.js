// /admin/dijeron (src/dijeron.ts): publish or discard a claim with the records ticked.
// The token is the one /admin keeps in this tab (admin.js), asked for if Access is not in front.
const KEY = "adminToken";
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-estado]");
  if (!b) return;
  const card = b.closest("[data-id]");
  const body = {
    id: card.dataset.id,
    estado: b.dataset.estado,
    confirmados: [...card.querySelectorAll("input[name=c]:checked")].map((i) => i.value),
    nota: card.querySelector("input[name=nota]").value
  };
  const send = () =>
    fetch("/admin/dijeron/revisar", {
      method: "POST",
      headers: { "content-type": "application/json", ...(sessionStorage.getItem(KEY) ? { authorization: `Bearer ${sessionStorage.getItem(KEY)}` } : {}) },
      body: JSON.stringify(body)
    });
  let r = await send();
  if (r.status === 401) {
    const t = prompt("Token de administración");
    if (!t) return;
    sessionStorage.setItem(KEY, t);
    r = await send();
  }
  if (!r.ok) return alert(`No se pudo guardar: ${r.status}`);
  card.style.opacity = 0.45;
  const done = document.createElement("strong");
  done.textContent = ` ✓ ${body.estado}`;
  b.closest(".dh-acciones").append(done);
});
