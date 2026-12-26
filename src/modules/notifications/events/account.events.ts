import "server-only";
import {
  emitEventSafely,
  safeLine,
  safeRef,
  type BusinessEventProducerDeps,
  type NotificationEnqueueResult,
} from "./notification-producers";

/**
 * EVT-001: Successful account onboarding.
 * Does not duplicate Supabase Auth verification or password-recovery emails.
 */
export async function emitAccountWelcomeEvent(
  input: {
    userId: string;
    fullName: string;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const name = safeLine(input.fullName, "Learner");
  return emitEventSafely(
    {
      eventType: "auth.account.welcome",
      occurrenceId: safeRef(input.userId),
      sourceId: safeRef(input.userId),
      recipientIds: [input.userId],
      channels: ["in_app", "email"],
      title: "Welcome to Nexorium Ed Tech",
      message: "Your account is ready. Complete your academic onboarding to unlock verified student benefits.",
      actionUrl: "/dashboard",
      variables: { name },
    },
    deps
  );
}
