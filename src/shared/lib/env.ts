import { z } from "zod";

const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  // Public Razorpay Key ID for Standard Checkout (test keys start rzp_test_).
  // Must match server-only RAZORPAY_KEY_ID used by the Orders API. Optional so
  // the app still builds/runs without payments configured; checkout shows a
  // clear configuration message instead of failing obscurely.
  NEXT_PUBLIC_RAZORPAY_KEY_ID: z.string().optional(),
  NEXT_PUBLIC_POSTHOG_KEY: z.string().optional(),
  NEXT_PUBLIC_POSTHOG_HOST: z.string().url().optional(),
});

const serverEnvSchema = publicEnvSchema.extend({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  UPSTASH_REDIS_REST_URL: z.string().url().optional().or(z.literal("")),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM_ADDRESS: z.string().email().optional(),
  // Legacy email sender alias; EMAIL_FROM_ADDRESS is preferred.
  RESEND_FROM_EMAIL: z.string().optional(),
  // Development/test only. Ignored in production by the account-lifecycle
  // email dispatcher even if accidentally configured.
  LOCAL_MAILPIT_HTTP_URL: z.string().optional(),
  MUX_TOKEN_ID: z.string().optional(),
  MUX_TOKEN_SECRET: z.string().optional(),
  MUX_WEBHOOK_SECRET: z.string().optional(),
  MUX_SIGNING_KEY_ID: z.string().optional(),
  MUX_SIGNING_PRIVATE_KEY: z.string().optional(),
  TRUSTED_PROXY_PROVIDER: z
    .enum(["none", "vercel", "cloudflare", "reverse_proxy"])
    .optional(),
  TRUSTED_PROXY_HOPS: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parsePublicEnv(input: Record<string, string | undefined>): PublicEnv {
  const result = publicEnvSchema.safeParse(input);
  if (!result.success) {
    throw new Error(
      `Invalid public environment variables: ${result.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }
  return result.data;
}

export function parseServerEnv(input: Record<string, string | undefined>): ServerEnv {
  if (typeof window !== "undefined") {
    throw new Error("SECURITY VIOLATION: Server environment variables cannot be accessed in browser.");
  }
  const result = serverEnvSchema.safeParse(input);
  if (!result.success) {
    throw new Error(
      `Invalid server environment variables: ${result.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }
  return result.data;
}

let cachedServerEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (!cachedServerEnv) {
    cachedServerEnv = parseServerEnv(process.env);
  }
  return cachedServerEnv;
}

export function resetEnvCacheForTest(): void {
  cachedServerEnv = null;
}

export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !serviceKey) return false;
  if (url.includes("placeholder") || url.includes("your-project-ref")) {
    return false;
  }
  return true;
}
