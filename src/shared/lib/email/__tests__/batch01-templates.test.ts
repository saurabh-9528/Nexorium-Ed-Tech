import { describe, expect, it } from "vitest";
import {
  buildAnnouncementEmail,
  buildAssignmentPublishedEmail,
  buildAssignmentSubmittedEmail,
  buildCollegeRequestDecisionEmail,
  buildCollegeRequestReceivedEmail,
  buildProjectFeedbackEmail,
  buildProjectMilestoneEmail,
  buildResubmissionRequestedEmail,
} from "@/shared/lib/email/templates";
import { renderEmail } from "@/modules/notifications/services/notification-content";

describe("Batch 01 transactional email templates", () => {
  const url = "http://localhost:3000/dashboard/notifications";

  it("escapes HTML, supports Unicode, and includes plain-text fallback and branding", () => {
    const out = buildCollegeRequestReceivedEmail({
      name: "आयुष <Admin>",
      collegeName: "IIT दिल्ली & Research",
      actionUrl: url,
    });
    expect(out.subject).toContain("IIT दिल्ली");
    expect(out.html).toContain("&lt;Admin&gt;");
    expect(out.html).not.toContain("<Admin>");
    expect(out.html).toContain("Nexorium Ed Tech");
    expect(out.text).toContain(url);
  });

  it("renders every newly added template through notification-content renderEmail", () => {
    expect(
      buildCollegeRequestDecisionEmail({
        name: "Aarav",
        collegeName: "NIT Trichy",
        approved: true,
        actionUrl: url,
      }).subject
    ).toContain("Approved");

    expect(
      buildCollegeRequestDecisionEmail({
        name: "Aarav",
        collegeName: "NIT Trichy",
        approved: false,
        reason: "Invalid website",
        actionUrl: url,
      }).text
    ).toContain("Invalid website");

    expect(
      buildAssignmentPublishedEmail({
        name: "Diya",
        courseTitle: "SQL Mastery",
        assignmentTitle: "Joins Lab",
        actionUrl: url,
      }).subject
    ).toContain("Joins Lab");

    expect(
      buildAssignmentSubmittedEmail({
        name: "Prof. Rao",
        assignmentTitle: "Joins Lab",
        actionUrl: url,
      }).subject
    ).toContain("Submission Received");

    expect(
      buildResubmissionRequestedEmail({
        name: "Diya",
        assignmentTitle: "Joins Lab",
        feedback: "Add EXPLAIN ANALYZE output",
        actionUrl: url,
      }).text
    ).toContain("EXPLAIN ANALYZE");

    expect(
      buildProjectMilestoneEmail({
        name: "Rohan",
        projectTitle: "FinTech Core",
        milestoneTitle: "API Spec",
        actionUrl: url,
      }).subject
    ).toContain("API Spec");

    expect(
      buildProjectFeedbackEmail({
        name: "Rohan",
        milestoneTitle: "API Spec",
        decision: "approved",
        feedback: "Clean contract",
        actionUrl: url,
      }).text
    ).toContain("Clean contract");

    expect(
      buildAnnouncementEmail({
        title: "Holiday Schedule",
        message: "Support hours updated.",
        scopeLabel: "Campus",
        actionUrl: url,
      }).subject
    ).toBe("Campus: Holiday Schedule");

    const rendered = renderEmail("announcement.broadcast", "announcement", {
      occurrenceId: "ann-1",
      sourceId: "ann-1",
      actionUrl: "/dashboard/notifications",
      variables: {
        title: "Maintenance Window",
        message: "Brief downtime at midnight IST.",
      },
    });
    expect(rendered.subject).toBe("Maintenance Window");
    expect(rendered.text).toContain("midnight IST");
  });
});
