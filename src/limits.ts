// Limits of a minor contract (Ley 9/2017 de Contratos del Sector Público, art. 118): 15.000 € for
// services and supplies and 40.000 € for works, without VAT. The 2018–2020 notices print one
// "IMPORTE" without saying whether it includes VAT (src/contractChecks.ts, vatOf), so their
// amount is compared with the limit plus VAT (18.150 € and 48.400 €), the reading most
// favourable to the council: above that line it is over in any reading; between the limit and
// that line, it depends on the VAT, which the notice doesn't state. Where the document gives the
// price without VAT (the decrees), that price is compared with the limit itself. The law asks
// for a value "inferior a" the limit: exactly 15.000 € without VAT (18.150 € with it) is not a
// minor contract in any reading. Used by
// /empresas/senales and by every list of contract amounts (the warning sign).

import { tipoInferido, vatOf } from "./contractChecks";
import type { MinorContract } from "./fiestas";
import { esc } from "./pages";

export const VAT = 1.21;
// Written out: 15000 * 1.21 is not exactly 18150 in floating point, and an amount equal to the
// line must compare as equal.
export const LIMIT_SERVICES = 18150; // 15.000 € + 21 %
export const LIMIT_WORKS = 48400; // 40.000 € + 21 %
export const NEAR = 0.9; // "close to the limit": the last 10 %

const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = (n: number) => euros.format(n);

// Works by the notice's own type, else by the type inferred from the title.
export const isWorks = (c: MinorContract) => (c.tipoContrato ? /obra/i.test(c.tipoContrato) : tipoInferido(c) === "Obras");

// A warning sign next to the amount of a minor contract close to (the last 10 %) or above the
// limit of its kind, with the limits explained on hover, focus or tap (styles.css .limit-flag,
// public/ui.js). The notice's own contract type decides works vs services when it has one;
// red ("over") only when it is certain: above 48.400 €, or above the limit of a known type.
export function limitFlag(c: MinorContract): string {
  if (c.importe === null || c.importe === undefined) return "";
  const tipo = c.tipoContrato ?? "";
  // Works, services, or unknown: older notices do not say, and the title is only a guess.
  const works = tipo ? /obra/i.test(tipo) : isWorks(c) ? true : null;
  const vat = vatOf(c);
  // The document gives the price without VAT: compare it with the limit itself.
  if (vat.importeSinIva !== null && works !== null) return flagWithoutVat(vat.importeSinIva, works);
  const amount = c.importe;
  const limits = `Un contrato menor debe tener un valor inferior a 15.000 € en servicios y suministros y a 40.000 € en obras, sin IVA (Ley 9/2017, art. 118); con un IVA del 21 %, ${eur(LIMIT_SERVICES)} y ${eur(LIMIT_WORKS)}. El anuncio no dice si su importe incluye el IVA: se compara con la cifra con IVA, la lectura más favorable. Por encima, el contrato se licita.`;
  let level: "near" | "over" | null = null;
  let text = "";
  if (amount >= LIMIT_WORKS) {
    level = "over";
    text = `Por encima del límite de cualquier contrato menor. ${limits}`;
  } else if (works === null && amount >= LIMIT_SERVICES) {
    // Between the two limits with an unknown type: fine for works, over for anything else.
    level = "near";
    text = `El anuncio no dice si es una obra: si lo es, está dentro de su límite (${Math.round((amount / LIMIT_WORKS) * 100)} % de ${eur(LIMIT_WORKS)}); si es un servicio o un suministro, lo supera. ${limits}`;
  } else {
    const limit = works ? LIMIT_WORKS : LIMIT_SERVICES;
    const kind = works ? "obras" : "servicios y suministros";
    if (amount >= limit) {
      // Equal to the line: with VAT included the price is exactly the limit, which is not
      // "inferior" to it; without VAT it is over. Over in any reading.
      level = "over";
      text = `${amount === limit ? `Igual al límite con IVA: aun incluyendo el IVA, su precio sin IVA sería ${eur(limit / VAT)}, que no es inferior al límite de un contrato menor de ${kind}` : `Por encima del límite de un contrato menor de ${kind}`}. ${limits}`;
    } else if (amount > limit / VAT) {
      level = "near";
      text = `Si el importe incluye el IVA, está dentro del límite de un contrato menor de ${kind} (${Math.round((amount / limit) * 100)} % de ${eur(limit)}); si no lo incluye, lo pasa. ${limits}`;
    } else if (amount >= NEAR * limit) {
      level = "near";
      text = `Cerca del límite de un contrato menor de ${kind}: ${Math.round((amount / limit) * 100)} % de ${eur(limit)}. Estar cerca es legal; dividir un contrato para no pasarlo, no. ${limits}`;
    }
  }
  return badge(level, text);
}

function flagWithoutVat(price: number, works: boolean): string {
  const limit = works ? 40000 : 15000;
  const kind = works ? "obras" : "servicios y suministros";
  const law = "Un contrato menor debe tener un valor inferior a 15.000 € en servicios y suministros y a 40.000 € en obras, sin IVA (Ley 9/2017, art. 118). Por encima, el contrato se licita.";
  if (price >= limit) return badge("over", `Precio sin IVA ${price === limit ? "igual al" : "por encima del"} límite de un contrato menor de ${kind}. ${law}`);
  if (price >= NEAR * limit) return badge("near", `Cerca del límite de un contrato menor de ${kind}: precio sin IVA, ${Math.round((price / limit) * 100)} % de ${eur(limit)}. Estar cerca es legal; dividir un contrato para no pasarlo, no. ${law}`);
  return "";
}

function badge(level: "near" | "over" | null, text: string): string {
  if (!level) return "";
  return ` <span class="limit-flag is-${level}" tabindex="0" role="img" aria-label="${esc(text)}" data-tip="${esc(text)}"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3 2 21h20L12 3Z" fill="currentColor"/><path d="M12 10v5" stroke="var(--surface)" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="18" r="1.3" fill="var(--surface)"/></svg></span>`;
}
