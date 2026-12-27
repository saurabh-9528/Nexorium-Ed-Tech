import { afterEach, describe, expect, it, vi } from "vitest";
import crypto, { randomUUID } from "node:crypto";
import { InMemoryRateLimiter } from "@/shared/lib/rate-limit";
import { RazorpayPaymentGateway } from "@/shared/lib/payments/razorpay.adapter";
import { saveStudentAcademics } from "@/modules/students/services/students.service";
import { issueCourseCertificate } from "@/modules/certificates/services/certificates.service";
import { handleRazorpayWebhook } from "@/modules/payments/services/payments.service";
import type { CertificatesRepository } from "@/modules/certificates/repositories/certificates.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

const ENV_KEYS = [
  "NEXT_PUBLIC_APP_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;
type EnvKey = (typeof ENV_KEYS)[number];

const FULL_CI_ENV: Record<EnvKey, string> = {
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  NEXT_PUBLIC_SUPABASE_URL: "https://placeholder.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "placeholder-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "placeholder-service-role-key",
};

const ENV_CASES: readonly {
  label: string;
  env: Partial<Record<EnvKey, string>>;
}[] = [
  { label: "A: no Supabase environment", env: {} },
  {
    label: "B: only NEXT_PUBLIC_APP_URL",
    env: { NEXT_PUBLIC_APP_URL: "http://localhost:3000" },
  },
  {
    label: "C: only placeholder Supabase credentials",
    env: {
      NEXT_PUBLIC_SUPABASE_URL: FULL_CI_ENV.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: FULL_CI_ENV.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      SUPABASE_SERVICE_ROLE_KEY: FULL_CI_ENV.SUPABASE_SERVICE_ROLE_KEY,
    },
  },
  { label: "D: full CI environment", env: FULL_CI_ENV },
];

function applyEnv(env: Partial<Record<EnvKey, string>>): void {
  for (const key of ENV_KEYS) {
    vi.stubEnv(key, env[key]);
  }
}

function makeStudentActor(userId: string): AuthenticatedContext {
  return {
    userId,
    email: "aarav@example.invalid",
    profile: {
      id: userId,
      fullName: "Aarav Sharma",
      email: "aarav@example.invalid",
      mobile: null,
      avatarUrl: null,
      accountStatus: "active",
      isActive: true,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    },
    activeRoles: ["student"],
    partnerCollegeId: null,
  } as unknown as AuthenticatedContext;
}

async function runIsolatedFlows(): Promise<void> {
  const meta = { ipAddress: "127.0.0.1", userAgent: "bug002-regression" };
  const fetchSpy = vi.fn(async () => {
    throw new Error("OUTBOUND_FETCH_BLOCKED");
  });
  vi.stubGlobal("fetch", fetchSpy);

  const studentId = randomUUID();
  const instructorId = randomUUID();
  const adminId = randomUUID();
  const courseId = randomUUID();
  const collegeId = randomUUID();
  const profileId = randomUUID();
  const certificateId = randomUUID();
  const enrollmentId = randomUUID();
  const orderId = randomUUID();
  const transactionId = randomUUID();

  const notifications = createNotificationTestDeps({
    profileName: "Aarav Sharma",
    courseTitle: "System Design",
    roleRecipientIds: [adminId],
  });

  const saved = await saveStudentAcademics(
    studentId,
    "aarav@gmail.com",
    {
      registrationCategory: "non_partner_college",
      collegeId,
      state: "Karnataka",
      district: "Bengaluru",
      universityName: "VTU",
      degree: "B.Tech",
      courseName: "CSE",
      department: "CSE",
      academicYear: 3,
      semester: 6,
      rollNumber: "21CS001",
    },
    meta,
    {
      studentsRepo: {
        getByUserId: vi.fn(async () => null),
        upsertProfile: vi.fn(
          async (params: Record<string, unknown>) => ({
            ...params,
            id: profileId,
            resubmissionCount: 0,
          })
        ),
      } as never,
      collegesRepo: {
        getCollegeById: vi.fn(async () => ({
          id: collegeId,
          name: "Non Partner College",
          isPartner: false,
          isActive: true,
          allowedEmailDomains: [],
        })),
      } as never,
      rateLimiter: new InMemoryRateLimiter(),
      audit: vi.fn(async () => undefined),
      notificationDeps: notifications.deps,
    }
  );
  expect(saved.verificationStatus).toBe("pending_review");

  const certificateRepo = {
    getCourseInfo: vi.fn(async () => ({
      id: courseId,
      title: "System Design",
      instructorId,
      requiresVerifiedStudent: true,
    })),
    getEnrollment: vi.fn(async () => ({
      id: enrollmentId,
      status: "completed",
      progressPercent: 100,
    })),
    getStudentVerificationStatus: vi.fn(async () => "verified"),
    getExistingCertificate: vi.fn(async () => null),
    createCertificate: vi.fn(
      async (params: {
        studentId: string;
        courseId: string;
        enrollmentId: string;
        certificateNumber: string;
        verificationCode: string;
      }) => ({
        id: certificateId,
        studentId: params.studentId,
        courseId: params.courseId,
        enrollmentId: params.enrollmentId,
        certificateNumber: params.certificateNumber,
        verificationCode: params.verificationCode,
        status: "issued",
        revocationReason: null,
        issuedAt: "2026-12-27T00:00:00.000Z",
        revokedAt: null,
      })
    ),
  } as unknown as CertificatesRepository;

  const certificate = await issueCourseCertificate(
    makeStudentActor(studentId),
    studentId,
    courseId,
    meta,
    {
      repo: certificateRepo,
      rateLimiter: new InMemoryRateLimiter(),
      audit: vi.fn(async () => undefined),
      notificationDeps: notifications.deps,
    }
  );
  expect(certificate.id).toBe(certificateId);

  const webhookSecret = "whsec_bug002_regression";
  const gateway = new RazorpayPaymentGateway("rzp_key", "rzp_secret", webhookSecret);
  const rawBody = JSON.stringify({
    event: "payment.captured",
    payload: {
      payment: {
        entity: {
          id: "pay_1",
          order_id: "order_1",
          amount: 199900,
          currency: "INR",
        },
      },
    },
  });
  const signature = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");

  const webhookResult = await handleRazorpayWebhook(rawBody, signature, meta, {
    repo: {
      processWebhookEvent: vi.fn(async () => ({
        outcome: "settled",
        orderId,
        studentId,
        courseId,
        orderStatus: "paid",
        transactionId,
        existingTransactionId: null,
        reconciliationReason: null,
        enrollmentId,
        enrollmentStatus: "active",
        alreadyProcessed: false,
      })),
    } as never,
    gateway,
    audit: vi.fn(async () => undefined),
    notificationDeps: notifications.deps,
  });

  expect(webhookResult).toEqual({
    processed: true,
    alreadyProcessed: false,
    eventType: "payment.captured",
  });
  expect(notifications.captured.map((event) => event.eventType)).toEqual([
    "verification.submitted",
    "certificate.issued",
    "payment.captured.settled",
    "enrollment.activated",
  ]);
  expect(notifications.captured[0]).toMatchObject({
    occurrenceId: `${profileId}.s0`,
    sourceId: profileId,
    recipientIds: [adminId],
    channels: ["in_app"],
  });
  expect(notifications.captured[1]).toMatchObject({
    occurrenceId: certificateId,
    sourceId: certificateId,
    recipientIds: [studentId],
    channels: ["in_app", "email"],
    variables: {
      name: "Aarav Sharma",
      courseTitle: "System Design",
      certificateNumber: certificate.certificateNumber,
    },
  });
  expect(notifications.captured[2]).toMatchObject({
    occurrenceId: transactionId,
    sourceId: orderId,
    recipientIds: [studentId],
    channels: ["in_app", "email"],
    variables: {
      name: "Aarav Sharma",
      courseTitle: "System Design",
      amountInr: "INR 1999.00",
    },
  });
  expect(notifications.captured[3]).toMatchObject({
    occurrenceId: `${enrollmentId}.paid`,
    sourceId: enrollmentId,
    recipientIds: [studentId],
    channels: ["in_app", "email"],
  });
  expect(notifications.enqueue).toHaveBeenCalledTimes(4);
  expect(fetchSpy).not.toHaveBeenCalled();
}

describe("BUG-002 environment-independent isolated business flows", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(ENV_CASES)(
    "runs deterministic service flows with zero outbound fetch under $label",
    async ({ env }) => {
      applyEnv(env);
      await runIsolatedFlows();
    }
  );
});
