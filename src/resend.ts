// Sending email through Resend (https://resend.com), apart from src/notify.ts so that code
// and tests can use it without the Workers-only cloudflare:email module.

export type ResendEnv = { RESEND_API_KEY?: string; NOTIFY_FROM?: string };

const header = (value: string) => value.replace(/[\r\n]+/g, " ").trim();

// One email through Resend, to anyone: the operator's emails and the neighbours' alerts
// (src/emailAlertas.ts). Returns null when sent, else the error.
export async function sendMail(
  env: ResendEnv,
  mail: { to: string; subject: string; text: string; html?: string; replyTo?: string; headers?: Record<string, string> }
): Promise<string | null> {
  if (!env.RESEND_API_KEY) return "Resend not configured (RESEND_API_KEY secret)";
  const from = env.NOTIFY_FROM ?? "avisos@gines.city";
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: `Transparencia Ciudadana <${from}>`,
        to: [mail.to],
        subject: header(mail.subject),
        text: mail.text,
        ...(mail.html ? { html: mail.html } : {}),
        ...(mail.replyTo && /^[^\s@<>]+@[^\s@<>]+$/.test(mail.replyTo) ? { reply_to: mail.replyTo } : {}),
        ...(mail.headers ? { headers: mail.headers } : {})
      }),
      signal: AbortSignal.timeout(15000)
    });
    if (response.ok) return null;
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    console.error("Resend failed", response.status, detail);
    return `Resend HTTP ${response.status}: ${detail}`;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Resend failed", message);
    return `Resend: ${message}`;
  }
}

