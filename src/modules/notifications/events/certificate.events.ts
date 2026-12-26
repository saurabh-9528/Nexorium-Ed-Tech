import "server-only";
import {
  emitEventSafely,
  resolveProducerDeps,
  safeLine,
  safeLookupName,
  safeRef,
  type BusinessEventProducerDeps,
  type NotificationEnqueueResult,
} from "./notification-producers";

/**
 * EVT-022: Certificate issued.
 */
export async function emitCertificateIssuedEvent(
  input: {
    certificateId: string;
    studentId: string;
    courseId: string;
    courseTitle?: string | null;
    certificateNumber: string;
    verificationCode: string;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const resolved = resolveProducerDeps(deps);
  const [name, courseTitle] = await Promise.all([
    safeLookupName(() => resolved.getProfileName(input.studentId), "Learner"),
    input.courseTitle
      ? Promise.resolve(safeLine(input.courseTitle, "your course"))
      : safeLookupName(() => resolved.getCourseTitle(input.courseId), "your course"),
  ]);
  const certNum = safeLine(input.certificateNumber, input.certificateId);
  const safeCode = safeRef(input.verificationCode);

  return emitEventSafely(
    {
      eventType: "certificate.issued",
      occurrenceId: safeRef(input.certificateId),
      sourceId: safeRef(input.certificateId),
      recipientIds: [input.studentId],
      channels: ["in_app", "email"],
      title: `Certificate issued: ${courseTitle}`,
      message: `Congratulations! Certificate ${certNum} for ${courseTitle} has been issued.`,
      actionUrl: `/verify/${safeCode}`,
      variables: { name, courseTitle, certificateNumber: certNum },
    },
    deps
  );
}

/**
 * EVT-023: Certificate status changed (e.g. revoked).
 * In-app notification only until a dedicated status-change email template is approved.
 */
export async function emitCertificateStatusChangedEvent(
  input: {
    certificateId: string;
    studentId: string;
    certificateNumber: string;
    newStatus: "revoked";
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const certNum = safeLine(input.certificateNumber, input.certificateId);
  return emitEventSafely(
    {
      eventType: "certificate.status_changed",
      occurrenceId: safeRef(`${input.certificateId}.${input.newStatus}`),
      sourceId: safeRef(input.certificateId),
      recipientIds: [input.studentId],
      channels: ["in_app"],
      title: `Certificate status updated: ${certNum}`,
      message: `Your certificate (${certNum}) status has changed to ${input.newStatus}.`,
      actionUrl: "/dashboard/certificates",
    },
    deps
  );
}
