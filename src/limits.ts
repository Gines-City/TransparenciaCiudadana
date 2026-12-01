// Limits of a minor contract (Ley 9/2017 de Contratos del Sector Público, art. 118): 15.000 € for
// services and supplies and 40.000 € for works, without VAT. The notices publish the amount with
// VAT, so the lines are 18.150 € and 48.400 €. Used by /empresas/senales and by every list of
// contract amounts (the warning sign).

import type { MinorContract } from "./fiestas";
import { esc } from "./pages";

export const VAT = 1.21;
export const LIMIT_SERVICES = 15000 * VAT; // 18.150 €
export const LIMIT_WORKS = 40000 * VAT; // 48.400 €
export const NEAR = 0.9; // "close to the limit": the last 10 %

const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = (n: number) => euros.format(n);

export const isWorks = (c: MinorContract) => /\b(?:obras?|reforma|pavimentaci[óo]n|construcci[óo]n|rehabilitaci[óo]n|urbanizaci[óo]n|demolici[óo]n|derribo|asfaltado|acerado)\b/i.test(c.titulo);

// A warning sign next to the amount of a minor contract close to (the last 10 %) or above the
// limit of its kind, with the limits explained on hover, focus or tap (styles.css .limit-flag,
// public/ui.js). The notice's own contract type decides works vs services when it has one;
// red ("over") only when it is certain: above 48.400 €, or above the limit of a known type.
export function limitFlag(c: MinorContract): string {
  if (c.importe === null || c.importe === undefined) return "";
  const amount = c.importe;
  const tipo = (c as MinorContract & { tipoContrato?: string | null }).tipoContrato ?? "";
  // Works, services, or unknown: older notices do not say, and the title is only a guess.
  const works = tipo ? /obra/i.test(tipo) : isWorks(c) ? true : null;
  const limits = `Los límites de un contrato menor son ${eur(LIMIT_SERVICES)} en servicios y suministros y ${eur(LIMIT_WORKS)} en obras, con IVA (15.000 € y 40.000 € sin IVA; Ley 9/2017, art. 118). Por encima, el contrato se licita.`;
  let level: "near" | "over" | null = null;
  let text = "";
  if (amount > LIMIT_WORKS) {
    level = "over";
    text = `Por encima del límite de cualquier contrato menor. ${limits}`;
  } else if (works === null && amount > LIMIT_SERVICES) {
    // Between the two limits with an unknown type: fine for works, over for anything else.
    level = "near";
    text = `El anuncio no dice si es una obra: si lo es, está dentro de su límite (${Math.round((amount / LIMIT_WORKS) * 100)} % de ${eur(LIMIT_WORKS)}); si es un servicio o un suministro, lo supera. ${limits}`;
  } else {
    const limit = works ? LIMIT_WORKS : LIMIT_SERVICES;
    const kind = works ? "obras" : "servicios y suministros";
    if (amount > limit) {
      level = "over";
      text = `Por encima del límite de un contrato menor de ${kind}. ${limits}`;
    } else if (amount >= NEAR * limit) {
      level = "near";
      text = `Cerca del límite de un contrato menor de ${kind}: ${Math.round((amount / limit) * 100)} % de ${eur(limit)}. Estar cerca es legal; dividir un contrato para no pasarlo, no. ${limits}`;
    }
  }
  if (!level) return "";
  return ` <span class="limit-flag is-${level}" tabindex="0" role="img" aria-label="${esc(text)}" data-tip="${esc(text)}"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3 2 21h20L12 3Z" fill="currentColor"/><path d="M12 10v5" stroke="var(--surface)" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="18" r="1.3" fill="var(--surface)"/></svg></span>`;
}
