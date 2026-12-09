import "server-only";

/**
 * WhatsApp messaging via YCloud (preferred when YCLOUD_API_KEY + YCLOUD_FROM_NUMBER are set)
 * or direct Meta WhatsApp Cloud API (WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID).
 *
 * Uses the approved `student_absent` utility template with 5 body parameters:
 *   {{1}} institute, {{2}} student, {{3}} batch, {{4}} date, {{5}} contact phone.
 */
export function whatsappConfig() {
  const ycloudKey = process.env.YCLOUD_API_KEY?.trim();
  const ycloudFrom = process.env.YCLOUD_FROM_NUMBER?.trim();
  const token = process.env.WHATSAPP_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const provider = ycloudKey && ycloudFrom ? ("ycloud" as const) : token && phoneNumberId ? ("meta" as const) : null;
  return {
    provider,
    configured: provider !== null,
    ycloudKey,
    ycloudFrom,
    token,
    phoneNumberId,
    template: process.env.WHATSAPP_TEMPLATE || "student_absent",
    /** Login details: {{1}} institute, {{2}} student, {{3}} app link, {{4}} roll number, {{5}} PIN. */
    loginTemplate: process.env.WHATSAPP_TEMPLATE_LOGIN || "student_welcome",
    /** Class cancelled: {{1}} student, {{2}} batch, {{3}} date, {{4}} reason, {{5}} contact phone. */
    cancelledTemplate: process.env.WHATSAPP_TEMPLATE_CANCELLED || "class_cancelled",
    /** Attendance report: {{1}} student, {{2}} period, {{3}} attended, {{4}} held, {{5}} percentage. */
    reportTemplate: process.env.WHATSAPP_TEMPLATE_REPORT || "attendance_report",
    /** Fee reminder: {{1}} student, {{2}} what for, {{3}} amount due, {{4}} due date, {{5}} contact phone. */
    feeTemplate: process.env.WHATSAPP_TEMPLATE_FEE || "fee_reminder",
    language: process.env.WHATSAPP_TEMPLATE_LANG || (provider === "ycloud" ? "en_US" : "en"),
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
  return sendTemplate(to, whatsappConfig().template, [values.institute, values.student, values.batch, values.date, values.contact]);
}

/** Sends an approved template with its body values ({{1}}, {{2}}, …) in order. */
export async function sendTemplate(to: string, templateName: string, values: string[]): Promise<SendResult> {
  const cfg = whatsappConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      error: "WhatsApp is not configured (set YCLOUD_API_KEY + YCLOUD_FROM_NUMBER, or WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID).",
      permanent: true,
    };
  }

  const params = values.map((text) => ({
    type: "text",
    text: clean(text),
  }));

  if (cfg.provider === "ycloud") {
    try {
      const res = await fetch("https://api.ycloud.com/v2/whatsapp/messages/sendDirectly", {
        method: "POST",
        headers: { "X-API-Key": cfg.ycloudKey!, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: cfg.ycloudFrom,
          to,
          type: "template",
          template: {
            name: templateName,
            language: { code: cfg.language },
            components: [{ type: "body", parameters: params }],
          },
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        wamid?: string;
        error?: {
          code?: string;
          message?: string;
          whatsappApiError?: { code?: number; message?: string; error_user_msg?: string };
        };
      };
      const messageId = data.wamid || data.id;
      if (res.ok && messageId) return { ok: true, messageId };

      const err = data.error;
      const wa = err?.whatsappApiError;
      const message = [wa?.error_user_msg || wa?.message || err?.message].filter(Boolean).join(" – ") || `HTTP ${res.status}`;
      const code = wa?.code ?? err?.code;
      const permanent = res.status >= 400 && res.status < 500 && res.status !== 429 && wa?.code !== 130429;
      return { ok: false, error: `${message}${code ? ` (code ${code})` : ""}`, permanent };
    } catch (e) {
      return { ok: false, error: `Network error: ${(e as Error).message}`, permanent: false };
    }
  }

  try {
    const res = await fetch(`https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: to.replace(/^\+/, ""),
        type: "template",
        template: {
          name: templateName,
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
