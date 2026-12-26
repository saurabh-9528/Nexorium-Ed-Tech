import "server-only";
import { z } from "zod";
import * as templates from "@/shared/lib/email/templates";
import type { NotificationType } from "../types/notifications.types";

const catalog = {
  "auth.account.welcome": ["system", "welcome"],
  "verification.submitted": ["verification"],
  "verification.approved": ["verification", "verification_decision"],
  "verification.rejected": ["verification", "verification_decision"],
  "college.request.submitted": ["verification", "college_request_received"],
  "college.request.approved": ["verification", "college_request_decision"],
  "college.request.rejected": ["verification", "college_request_decision"],
  "enrollment.activated": ["enrollment", "enrollment_confirmation"],
  "payment.captured.settled": ["payment", "payment_confirmation"],
  "payment.reconciliation_required": ["payment"],
  "payment.failed": ["payment"],
  "course.published": ["enrollment"],
  "assignment.published": ["assessment", "assignment_published"],
  "assignment.submitted": ["assessment", "assignment_submitted"],
  "assignment.graded": ["assessment", "assignment_graded"],
  "assignment.resubmission_requested": ["assessment", "resubmission_requested"],
  "certificate.issued": ["certificate", "certificate_issued"],
  "certificate.status_changed": ["certificate"],
  "internship.application.submitted": ["career"],
  "internship.application.status_changed": ["career", "application_status"],
  "placement.application.submitted": ["career"],
  "placement.application.status_changed": ["career", "application_status"],
  "project.updated": ["career"],
  "announcement.course": ["community", "announcement"],
  "announcement.broadcast": ["system", "announcement"],
  "announcement.targeted": ["system", "announcement"],
  "project.member.joined": ["career"],
  "project.milestone.created": ["career", "project_milestone"],
  "project.milestone.submitted": ["career", "project_milestone"],
  "project.milestone.reviewed": ["career", "project_feedback"],
} as const satisfies Record<string, readonly [NotificationType, string?]>;

export const eventType = z.enum(Object.keys(catalog) as [keyof typeof catalog, ...(keyof typeof catalog)[]]);
export const reference = z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/);
const line = z.string().trim().min(1).max(200).regex(/^[^\r\n\0]+$/);
export const destination = z.string().max(400).regex(/^\/(dashboard|courses|certificates|verify)(\/[\w-]+)*\/?$/);
export const inApp = z.object({
  title: line, message: z.string().trim().min(1).max(1200),
  actionUrl: destination.nullish(),
  notificationType: z.enum(["verification","enrollment","assessment","payment","certificate","career","community","system"]).default("system"),
});
export const eventSchema = z.object({
  eventType, occurrenceId: reference, sourceId: reference,
  recipientIds: z.array(z.string().uuid().toLowerCase()).min(1).max(100),
  channels: z.array(z.enum(["in_app","email"])).min(1).max(2),
  title: line, message: inApp.shape.message, actionUrl: destination,
  variables: z.record(z.string(), z.union([line,z.number().finite()])).refine(v => Object.keys(v).length <= 5).optional(),
  scheduledAt: z.string().datetime({ offset: true }).optional(),
}).strict();
export type NotificationEvent = z.input<typeof eventSchema>;

export function describeEvent(type: NotificationEvent["eventType"]) {
  const [notificationType, template] = catalog[type];
  return { notificationType, template };
}

const named = z.object({ name: line });
const course = named.extend({ courseTitle: line });
export function renderEmail(type: string, key: string, payload: Record<string,unknown>) {
  if (payload.occurrenceId === undefined) {
    // Compatibility with pre-C1 durable, plain-text jobs.
    return { subject: line.parse(payload.subject ?? payload.title ?? type),
      text: inApp.shape.message.parse(payload.text ?? payload.message) };
  }
  const { template } = describeEvent(eventType.parse(type));
  if (!template || key !== template) throw new Error("INVALID_TEMPLATE");
  const vars = payload.variables;
  const url = new URL(destination.parse(payload.actionUrl), process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000");
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("INVALID_ORIGIN");
  const learningUrl = url.href;
  switch (template) {
    case "welcome": return templates.buildWelcomeEmail({ ...named.strict().parse(vars), dashboardUrl: learningUrl });
    case "verification_decision": return templates.buildVerificationDecisionEmail({
      ...named.extend({ reason: line.optional() }).strict().parse(vars),
      approved: type === "verification.approved", actionUrl: learningUrl });
    case "enrollment_confirmation": return templates.buildEnrollmentConfirmationEmail({
      ...course.strict().parse(vars), learningUrl });
    case "payment_confirmation": return templates.buildPaymentConfirmationEmail({
      ...course.extend({ amountInr: line }).strict().parse(vars), learningUrl });
    case "assignment_graded": {
      const grade = named.extend({ assignmentTitle: line, score: z.number().nonnegative(),
        maxScore: z.number().positive() }).strict().parse(vars);
      if (grade.score > grade.maxScore) throw new Error("INVALID_SCORE");
      return templates.buildAssignmentGradedEmail({ ...grade, learningUrl });
    }
    case "certificate_issued": return templates.buildCertificateIssuedEmail({
      ...course.extend({ certificateNumber: line }).strict().parse(vars), verifyUrl: learningUrl });
    case "application_status": return templates.buildApplicationStatusEmail({
      ...named.extend({ opportunityTitle: line, status: line }).strict().parse(vars), actionUrl: learningUrl });
    case "college_request_received": return templates.buildCollegeRequestReceivedEmail({
      ...named.extend({ collegeName: line }).strict().parse(vars), actionUrl: learningUrl });
    case "college_request_decision": return templates.buildCollegeRequestDecisionEmail({
      ...named.extend({ collegeName: line, reason: line.optional() }).strict().parse(vars),
      approved: type === "college.request.approved", actionUrl: learningUrl });
    case "assignment_published": return templates.buildAssignmentPublishedEmail({
      ...course.extend({ assignmentTitle: line }).strict().parse(vars), actionUrl: learningUrl });
    case "assignment_submitted": return templates.buildAssignmentSubmittedEmail({
      ...named.extend({ assignmentTitle: line }).strict().parse(vars), actionUrl: learningUrl });
    case "resubmission_requested": return templates.buildResubmissionRequestedEmail({
      ...named.extend({ assignmentTitle: line, feedback: line.optional() }).strict().parse(vars),
      actionUrl: learningUrl });
    case "project_milestone": return templates.buildProjectMilestoneEmail({
      ...named.extend({ projectTitle: line, milestoneTitle: line }).strict().parse(vars),
      actionUrl: learningUrl });
    case "project_feedback": return templates.buildProjectFeedbackEmail({
      ...named.extend({ milestoneTitle: line, decision: line, feedback: line.optional() }).strict().parse(vars),
      actionUrl: learningUrl });
    case "announcement": return templates.buildAnnouncementEmail({
      ...z.object({ title: line, message: inApp.shape.message, scopeLabel: line.optional() }).strict().parse(vars),
      actionUrl: learningUrl });
  }
}
