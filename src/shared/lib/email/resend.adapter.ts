import "server-only";
import type {
  EmailProvider,
  SendEmailInput,
  SendEmailResult,
} from "@/shared/lib/email/types";

/**
 * Replaceable Resend transactional email adapter.
 * Falls back cleanly to a non-secret structured no-op in local dev when unconfigured.
 */
export class ResendEmailProvider implements EmailProvider {
  public readonly providerName = "resend";

  constructor(
    private readonly apiKey = process.env.RESEND_API_KEY ?? "",
    private readonly fromEmail =
      process.env.RESEND_FROM_EMAIL ??
      process.env.EMAIL_FROM_ADDRESS ??
      "noreply@nexorium.example.com"
  ) {}

  async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
    if (!this.apiKey) {
      return {
        sent: false,
        provider: "noop-local",
        messageId: null,
      };
    }

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.any([AbortSignal.timeout(8000), ...(input.signal ? [input.signal] : [])]),
      headers: {
        ...(input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : {}),
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: this.fromEmail,
        to: [input.to],
        subject: input.subject,
        text: input.text,
        ...(input.html ? { html: input.html } : {}),
      }),
    });

    if (!res.ok) {
      const retry = res.headers.get("retry-after");
      const delay = retry && /^\d+$/.test(retry) ? Number(retry)
        : Math.ceil((Date.parse(retry ?? "") - Date.now()) / 1000);
      return {
        sent: false,
        failure: res.status === 429 ? "temporary"
          : res.status >= 500 || [408, 409].includes(res.status) ? "unknown" : "permanent",
        retryAfterSeconds: Number.isFinite(delay) && delay > 0 ? delay : undefined,
        provider: this.providerName,
        messageId: null,
      };
    }

    const data = (await res.json()) as { id?: string };
    return {
      sent: true,
      provider: this.providerName,
      messageId: data.id ?? null,
    };
  }
}

export function getEmailProvider(): EmailProvider {
  return new ResendEmailProvider();
}
