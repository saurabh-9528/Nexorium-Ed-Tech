import { describe, expect, it, vi } from "vitest";
import {
  buildApplicationStatusEmail,
  buildAssignmentGradedEmail,
  buildCertificateIssuedEmail,
  buildEnrollmentConfirmationEmail,
  buildPaymentConfirmationEmail,
  buildVerificationDecisionEmail,
  buildWelcomeEmail,
} from "@/shared/lib/email/templates";
import { ResendEmailProvider } from "@/shared/lib/email/resend.adapter";
import {
  sendNotification,
  sendNotificationSafely,
} from "@/modules/notifications/services/notifications.service";
import type { NotificationsRepository } from "@/modules/notifications/repositories/notifications.repository";
import type { EmailProvider } from "@/shared/lib/email/types";

function makeRepo(overrides: Partial<NotificationsRepository> = {}): NotificationsRepository {
  return {
    createNotifications: async (rows) =>
      rows.map((r, i) => ({
        id: `n-${i + 1}`,
        recipientId: r.recipientId,
        type: r.type,
        title: r.title,
        message: r.message,
        actionUrl: r.actionUrl ?? null,
        isRead: false,
        readAt: null,
        createdAt: "2026-12-26T10:00:00.000Z",
      })),
    getRecipientEmail: async () => "student@test.nexorium.in",
    listForUser: async () => [],
    markReadForUser: async () => 1,
    listActiveRecipientIds: async () => ["u-1"],
    ...overrides,
  };
}

describe("BUG-032 email templates & notification dispatch", () => {
  it("renders all 7 transactional email templates with plain text and HTML escaping", () => {
    const xss = '<script>alert("xss")</script>';

    const welcome = buildWelcomeEmail({ name: xss, dashboardUrl: "https://app.example.com" });
    expect(welcome.html).not.toContain("<script>");
    expect(welcome.html).toContain("&lt;script&gt;");
    expect(welcome.text).toContain("https://app.example.com");

    const approved = buildVerificationDecisionEmail({
      name: "Aarav",
      approved: true,
      actionUrl: "https://app.example.com/verify",
    });
    expect(approved.subject).toContain("Approved");

    const rejected = buildVerificationDecisionEmail({
      name: "Aarav",
      approved: false,
      reason: "Blurry ID card",
      actionUrl: "https://app.example.com/verify",
    });
    expect(rejected.text).toContain("Blurry ID card");

    expect(
      buildEnrollmentConfirmationEmail({
        name: "Aarav",
        courseTitle: "TypeScript Systems",
        learningUrl: "https://app.example.com/courses",
      }).subject
    ).toContain("TypeScript Systems");

    expect(
      buildPaymentConfirmationEmail({
        name: "Aarav",
        courseTitle: "TypeScript Systems",
        amountInr: "₹1,999",
        learningUrl: "https://app.example.com/courses",
      }).text
    ).toContain("₹1,999");

    expect(
      buildAssignmentGradedEmail({
        name: "Aarav",
        assignmentTitle: "API Design",
        score: 0,
        maxScore: 100,
        learningUrl: "https://app.example.com/learning",
      }).text
    ).toContain("0 / 100");

    expect(
      buildCertificateIssuedEmail({
        name: "Aarav",
        courseTitle: "TypeScript Systems",
        certificateNumber: "NX-2026-0001",
        verifyUrl: "https://app.example.com/verify/code",
      }).text
    ).toContain("NX-2026-0001");

    expect(
      buildApplicationStatusEmail({
        name: "Aarav",
        opportunityTitle: "Backend Intern",
        status: "shortlisted",
        actionUrl: "https://app.example.com/internships",
      }).text
    ).toContain("shortlisted");
  });

  it("ResendEmailProvider falls back cleanly to noop-local when unconfigured", async () => {
    const provider = new ResendEmailProvider("", "noreply@example.com");
    const result = await provider.sendEmail({
      to: "student@test.nexorium.in",
      subject: "Test",
      text: "Hello",
    });
    expect(result).toEqual({
      sent: false,
      provider: "noop-local",
      messageId: null,
    });
  });

  it("sendNotification dispatches HTML and text to email provider when sendEmail=true", async () => {
    const sendEmail = vi.fn(async () => ({
      sent: true,
      provider: "mock",
      messageId: "msg-1",
    }));
    const emailProvider: EmailProvider = { providerName: "mock", sendEmail };

    const created = await sendNotification(
      {
        recipientId: "stu-1",
        type: "assessment",
        title: "Assignment Graded",
        message: "You scored 90/100.",
        sendEmail: true,
        emailHtml: "<p>You scored 90/100.</p>",
        emailText: "You scored 90/100.",
      },
      { repo: makeRepo(), emailProvider, audit: vi.fn() }
    );

    expect(created?.id).toBe("n-1");
    expect(sendEmail).toHaveBeenCalledWith({
      to: "student@test.nexorium.in",
      subject: "Assignment Graded",
      text: "You scored 90/100.",
      html: "<p>You scored 90/100.</p>",
    });
  });

  it("sendNotificationSafely swallows email/DB dispatch failures so business flows succeed", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const emailProvider: EmailProvider = {
      providerName: "mock",
      sendEmail: async () => {
        throw new Error("provider down");
      },
    };

    const result = await sendNotificationSafely(
      {
        recipientId: "stu-1",
        type: "payment",
        title: "Payment Confirmed",
        message: "Settled",
        sendEmail: true,
      },
      { repo: makeRepo(), emailProvider, audit: vi.fn() }
    );

    expect(result).toBeNull();
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});
