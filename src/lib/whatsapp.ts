import "server-only";

/**
 * WhatsApp Cloud API (Meta). Only approved *template* messages can be sent to parents who haven't
 * messaged us first, so every alert uses the `student_absent` template:
 *
 *   {{1}}: {{2}} was absent from the {{3}} batch today ({{4}}). For queries, please call {{5}}.
 */
export function whatsappConfig() {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  return {
    configured: !!token && !!phoneNumberId,
    token,
    phoneNumberId,
    template: process.env.WHATSAPP_TEMPLATE || "student_absent",
    language: process.env.WHATSAPP_TEMPLATE_LANG || "en",
    apiVersion: process.env.WHATSAPP_API_VERSION || "v23.0",
  };
}

export type SendResult = { ok: true; messageId: string } | { ok: false; error: string; permanent: boolean };

/** WhatsApp rejects template values containing newlines, tabs or more than 4 spaces in a row. */
function clean(v: string): string {
  return v.replace(/[\n\r\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 200) || "-";
}

export async function sendAbsentTemplate(
  to: string,
  values: { institute: string; student: string; batch: string; date: string; contact: string },
): Promise<SendResult> {
  const cfg = whatsappConfig();
  if (!cfg.configured) return { ok: false, error: "WhatsApp is not configured (WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID).", permanent: true };

  const params = [values.institute, values.student, values.batch, values.date, values.contact].map((text) => ({
    type: "text",
    text: clean(text),
  }));

  try {
    const res = await fetch(`https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: to.replace(/^\+/, ""),
        type: "template",
        template: {
          name: cfg.template,
          language: { code: cfg.language },
          components: [{ type: "body", parameters: params }],
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      messages?: { id: string }[];
      error?: { message?: string; code?: number; error_data?: { details?: string } };
    };
    if (res.ok && data.messages?.[0]?.id) return { ok: true, messageId: data.messages[0].id };

    const err = data.error;
    const message = [err?.message, err?.error_data?.details].filter(Boolean).join(" – ") || `HTTP ${res.status}`;
    // 4xx = our request is wrong (bad number, template, token): retrying won't help. 429/5xx = try again later.
    const permanent = res.status >= 400 && res.status < 500 && res.status !== 429 && err?.code !== 130429;
    return { ok: false, error: `${message}${err?.code ? ` (code ${err.code})` : ""}`, permanent };
  } catch (e) {
    return { ok: false, error: `Network error: ${(e as Error).message}`, permanent: false };
  }
}
