import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/shared/lib/env";

if (typeof window !== "undefined") {
  throw new Error(
    "SECURITY VIOLATION: Supabase admin client (service role) must never be imported in client code."
  );
}

let adminClientInstance: SupabaseClient | null = null;

/**
 * Returns a privileged Supabase client using SUPABASE_SERVICE_ROLE_KEY.
 * Strictly server-only. Use only for system tasks (audit logs, webhooks, admin verification).
 */
export function getSupabaseAdminClient(): SupabaseClient {
  if (typeof window !== "undefined") {
    throw new Error("SECURITY VIOLATION: Cannot instantiate admin client in browser.");
  }

  if (!adminClientInstance) {
    const env = getServerEnv();
    adminClientInstance = createClient(
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.SUPABASE_SERVICE_ROLE_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );
  }

  return adminClientInstance;
}
