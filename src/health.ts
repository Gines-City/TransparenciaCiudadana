// Daily health check: is every source still being read, and is each reader producing data?
// Problems go to the operator by Telegram (the chat linked from /admin, KV "telegramAdmin") and
// by e-mail (NOTIFY_EMAIL). An alert is sent when the list of problems changes, again every
// three days while it lasts, and once more when everything is back to normal.

export type Problem = { fuente: string; detalle: string };

type Status = { lastRun?: string; lastRunAt?: string; ultimaEjecucion?: string; lastError?: string | null; failingSince?: string | null } | null;

export type HealthInput = {
  now: number;
  // transient: errors that only count once the runs have failed for that many hours in a row
  // (failingSince in the status).
  statuses: Record<string, { status: Status; maxHours: number; label: string; ignoreErrors?: RegExp; transient?: { pattern: RegExp; hours: number } }>;
  // Newest item seen from each source, and how long silence is still normal.
  newest: { label: string; date: string | null; maxDays: number }[];
  extra: Problem[];
};

const hoursSince = (iso: string | null | undefined, now: number) => (iso ? (now - Date.parse(iso)) / 3600000 : Infinity);

export function checkHealth(input: HealthInput): Problem[] {
  const problems: Problem[] = [];
  for (const { status, maxHours, label, ignoreErrors, transient } of Object.values(input.statuses)) {
    const last = status?.lastRun ?? status?.lastRunAt ?? status?.ultimaEjecucion ?? null;
    const age = hoursSince(last, input.now);
    if (age > maxHours) problems.push({ fuente: label, detalle: last ? `no se ejecuta desde hace ${Math.round(age)} h (lo normal: cada ${maxHours >= 48 ? `${Math.round(maxHours / 24 / 2)} días` : `${Math.round(maxHours / 3)} h`})` : "no hay registro de ninguna ejecución" });
    const error = status?.lastError;
    const passing = error && transient?.pattern.test(error) && hoursSince(status?.failingSince ?? last, input.now) < transient.hours;
    if (error && !(ignoreErrors && ignoreErrors.test(error)) && !passing)
      problems.push({ fuente: label, detalle: transient?.pattern.test(error) && status?.failingSince ? `falla desde hace ${Math.round(hoursSince(status.failingSince, input.now))} h: ${error.slice(0, 200)}` : `último error: ${error.slice(0, 200)}` });
  }
  for (const n of input.newest) {
    const days = hoursSince(n.date, input.now) / 24;
    if (days > n.maxDays) problems.push({ fuente: n.label, detalle: n.date ? `nada nuevo desde el ${n.date.slice(0, 10)} (${Math.round(days)} días): ¿ha cambiado la fuente?` : "no hay ningún dato" });
  }
  return [...problems, ...input.extra];
}

export function signature(problems: Problem[]): string {
  return problems.map((p) => `${p.fuente}|${p.detalle.replace(/\d+/g, "#")}`).sort().join("\n");
}

export function alertText(problems: Problem[], origin: string): string {
  if (!problems.length) return `✅ Transparencia: todo vuelve a funcionar.\n${origin}/admin`;
  return `⚠️ Transparencia: ${problems.length === 1 ? "hay un problema" : `hay ${problems.length} problemas`}\n\n${problems.map((p) => `• ${p.fuente}: ${p.detalle}`).join("\n")}\n\n${origin}/admin`;
}

// Whether to send now, given the last alert ({firma, enviado}).
export function shouldSend(problems: Problem[], last: { firma?: string; enviado?: string } | null, now: number): boolean {
  const firma = signature(problems);
  if (!last?.enviado) return problems.length > 0;
  if (firma !== (last.firma ?? "")) return true;
  return problems.length > 0 && now - Date.parse(last.enviado) > 3 * 86400000;
}
