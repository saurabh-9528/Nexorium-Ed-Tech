export interface SendEmailInput {
  idempotencyKey?: string;
  signal?: AbortSignal;
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface SendEmailResult {
  failure?: "temporary" | "permanent" | "unknown";
  retryAfterSeconds?: number;
  sent: boolean;
  provider: string;
  messageId: string | null;
}

export interface EmailProvider {
  readonly providerName: string;
  sendEmail(input: SendEmailInput): Promise<SendEmailResult>;
}
