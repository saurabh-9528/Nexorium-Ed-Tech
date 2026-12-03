import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";

const SENSITIVE_KEY_PATTERN =
  /(password|secret|token|authorization|cookie|service_role|signature|aadhaar|pan|phone|email|signed_url|id_proof)/i;

const EMAIL_VALUE_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

/**
 * Recursively scrubs secrets and raw PII from audit metadata before persistence.
 */
export function scrubAuditMetadata(input: unknown, depth = 0): unknown {
  if (depth > 5) {
    return "[TRUNCATED]";
  }

  if (input === null || input === undefined) {
    return input;
  }

  if (typeof input === "string") {
    return input.replace(EMAIL_VALUE_PATTERN, "[REDACTED_EMAIL]");
  }

  if (typeof input === "number" || typeof input === "boolean") {
    return input;
  }

  if (Array.isArray(input)) {
    return input.map((item) => scrubAuditMetadata(item, depth + 1));
  }

  if (typeof input === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        output[key] = "[REDACTED]";
      } else {
        output[key] = scrubAuditMetadata(value, depth + 1);
      }
    }
    return output;
  }

  return "[UNSUPPORTED]";
}

export interface AuditLogInput {
  actorId: string | null;
  actorRole: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export async function writeAuditLog(entry: AuditLogInput): Promise<void> {
  const adminClient = getSupabaseAdminClient();
  const sanitizedMetadata = scrubAuditMetadata(entry.metadata ?? {}) as Record<
    string,
    unknown
  >;

  const { error } = await adminClient.from("audit_logs").insert({
    actor_id: entry.actorId,
    actor_role: entry.actorRole,
    action: entry.action,
    target_type: entry.targetType,
    target_id: entry.targetId ?? null,
    metadata: sanitizedMetadata,
    ip_address: entry.ipAddress ?? null,
    user_agent: entry.userAgent ? entry.userAgent.slice(0, 255) : null,
  });

  if (error) {
    console.error("[AUDIT_LOG_WRITE_FAILED]", error.message);
  }
}
