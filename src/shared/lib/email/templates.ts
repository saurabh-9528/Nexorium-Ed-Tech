export interface EmailTemplateOutput {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function wrapHtml(heading: string, bodyParagraphs: string[], cta?: { label: string; url: string }): string {
  const paragraphs = bodyParagraphs
    .map((p) => `<p style="margin:0 0 12px;color:#334155;font-size:14px;line-height:1.5;">${escapeHtml(p)}</p>`)
    .join("");
  const button = cta
    ? `<p style="margin:20px 0 0;"><a href="${escapeHtml(cta.url)}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-size:14px;font-weight:600;">${escapeHtml(cta.label)}</a></p>`
    : "";

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f8fafc;font-family:Inter,system-ui,-apple-system,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;padding:24px;">
      <tr><td>
        <p style="margin:0 0 8px;font-size:12px;font-weight:600;color:#64748b;letter-spacing:0.04em;text-transform:uppercase;">Nexorium Ed Tech</p>
        <h1 style="margin:0 0 16px;font-size:20px;color:#0f172a;">${escapeHtml(heading)}</h1>
        ${paragraphs}
        ${button}
        <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0 12px;" />
        <p style="margin:0;font-size:12px;color:#64748b;">This is an automated transactional message from Nexorium Ed Tech.</p>
      </td></tr>
    </table>
  </body>
</html>`;
}

export function buildWelcomeEmail(input: { name: string; dashboardUrl: string }): EmailTemplateOutput {
  const subject = "Welcome to Nexorium Ed Tech";
  const body = [
    `Hello ${input.name},`,
    "Your Nexorium Ed Tech account is ready. Complete your academic onboarding to unlock verified student benefits.",
  ];
  return {
    subject,
    text: `${body.join("\n\n")}\n\nOpen Dashboard: ${input.dashboardUrl}`,
    html: wrapHtml(subject, body, { label: "Go to Dashboard", url: input.dashboardUrl }),
  };
}

export function buildVerificationDecisionEmail(input: {
  name: string;
  approved: boolean;
  reason?: string | null;
  actionUrl: string;
}): EmailTemplateOutput {
  const subject = input.approved
    ? "Student Verification Approved"
    : "Student Verification Update";
  const body = input.approved
    ? [
        `Hello ${input.name},`,
        "Your student academic verification has been approved. You now have access to verified courses and career opportunities.",
      ]
    : [
        `Hello ${input.name},`,
        "Your student verification request could not be approved at this time.",
        input.reason ? `Reason: ${input.reason}` : "Please review your details and resubmit.",
      ];
  return {
    subject,
    text: `${body.join("\n\n")}\n\nView Status: ${input.actionUrl}`,
    html: wrapHtml(subject, body, { label: "View Verification", url: input.actionUrl }),
  };
}

export function buildEnrollmentConfirmationEmail(input: {
  name: string;
  courseTitle: string;
  learningUrl: string;
}): EmailTemplateOutput {
  const subject = `Enrolled: ${input.courseTitle}`;
  const body = [
    `Hello ${input.name},`,
    `You are now enrolled in ${input.courseTitle}. You can begin learning immediately.`,
  ];
  return {
    subject,
    text: `${body.join("\n\n")}\n\nStart Learning: ${input.learningUrl}`,
    html: wrapHtml(subject, body, { label: "Open My Learning", url: input.learningUrl }),
  };
}

export function buildPaymentConfirmationEmail(input: {
  name: string;
  courseTitle: string;
  amountInr: string;
  learningUrl: string;
}): EmailTemplateOutput {
  const subject = `Payment Confirmed: ${input.courseTitle}`;
  const body = [
    `Hello ${input.name},`,
    `Your payment of ${input.amountInr} for ${input.courseTitle} has been confirmed and settled.`,
  ];
  return {
    subject,
    text: `${body.join("\n\n")}\n\nOpen Course: ${input.learningUrl}`,
    html: wrapHtml(subject, body, { label: "Access Course", url: input.learningUrl }),
  };
}

export function buildAssignmentGradedEmail(input: {
  name: string;
  assignmentTitle: string;
  score: number;
  maxScore: number;
  learningUrl: string;
}): EmailTemplateOutput {
  const subject = `Assignment Graded: ${input.assignmentTitle}`;
  const body = [
    `Hello ${input.name},`,
    `Your submission for "${input.assignmentTitle}" has been graded: ${input.score} / ${input.maxScore}.`,
  ];
  return {
    subject,
    text: `${body.join("\n\n")}\n\nView Feedback: ${input.learningUrl}`,
    html: wrapHtml(subject, body, { label: "View Grade & Feedback", url: input.learningUrl }),
  };
}

export function buildCertificateIssuedEmail(input: {
  name: string;
  courseTitle: string;
  certificateNumber: string;
  verifyUrl: string;
}): EmailTemplateOutput {
  const subject = `Certificate Issued: ${input.courseTitle}`;
  const body = [
    `Hello ${input.name},`,
    `Congratulations! Your certificate (${input.certificateNumber}) for ${input.courseTitle} has been issued.`,
  ];
  return {
    subject,
    text: `${body.join("\n\n")}\n\nVerify Certificate: ${input.verifyUrl}`,
    html: wrapHtml(subject, body, { label: "View Certificate", url: input.verifyUrl }),
  };
}

export function buildApplicationStatusEmail(input: {
  name: string;
  opportunityTitle: string;
  status: string;
  actionUrl: string;
}): EmailTemplateOutput {
  const subject = `Application Update: ${input.opportunityTitle}`;
  const body = [
    `Hello ${input.name},`,
    `Your application status for "${input.opportunityTitle}" is now: ${input.status}.`,
  ];
  return {
    subject,
    text: `${body.join("\n\n")}\n\nView Details: ${input.actionUrl}`,
    html: wrapHtml(subject, body, { label: "View Application", url: input.actionUrl }),
  };
}

export function buildCollegeRequestReceivedEmail(input: {
  name: string;
  collegeName: string;
  actionUrl: string;
}): EmailTemplateOutput {
  const subject = `College Request Received: ${input.collegeName}`;
  const body = [
    `Hello ${input.name},`,
    `A new unlisted college request for "${input.collegeName}" has been submitted for administrative review.`,
  ];
  return {
    subject,
    text: `${body.join("\n\n")}\n\nReview Request: ${input.actionUrl}`,
    html: wrapHtml(subject, body, { label: "Review Request", url: input.actionUrl }),
  };
}

export function buildCollegeRequestDecisionEmail(input: {
  name: string;
  collegeName: string;
  approved: boolean;
  reason?: string | null;
  actionUrl: string;
}): EmailTemplateOutput {
  const subject = input.approved
    ? `College Request Approved: ${input.collegeName}`
    : `College Request Update: ${input.collegeName}`;
  const body = input.approved
    ? [
        `Hello ${input.name},`,
        `Your request to add "${input.collegeName}" has been approved. You can now continue your academic onboarding.`,
      ]
    : [
        `Hello ${input.name},`,
        `Your request to add "${input.collegeName}" could not be approved at this time.`,
        input.reason
          ? `Reason: ${input.reason}`
          : "Please contact support or verify your institution details.",
      ];
  return {
    subject,
    text: `${body.join("\n\n")}\n\nView Onboarding: ${input.actionUrl}`,
    html: wrapHtml(subject, body, { label: "View Status", url: input.actionUrl }),
  };
}

export function buildAssignmentPublishedEmail(input: {
  name: string;
  courseTitle: string;
  assignmentTitle: string;
  actionUrl: string;
}): EmailTemplateOutput {
  const subject = `New Assignment: ${input.assignmentTitle}`;
  const body = [
    `Hello ${input.name},`,
    `A new assignment "${input.assignmentTitle}" has been published in ${input.courseTitle}.`,
  ];
  return {
    subject,
    text: `${body.join("\n\n")}\n\nOpen Assignment: ${input.actionUrl}`,
    html: wrapHtml(subject, body, { label: "View Assignment", url: input.actionUrl }),
  };
}

export function buildAssignmentSubmittedEmail(input: {
  name: string;
  assignmentTitle: string;
  actionUrl: string;
}): EmailTemplateOutput {
  const subject = `Submission Received: ${input.assignmentTitle}`;
  const body = [
    `Hello ${input.name},`,
    `A student submitted work for "${input.assignmentTitle}" and it is ready for review.`,
  ];
  return {
    subject,
    text: `${body.join("\n\n")}\n\nReview Submission: ${input.actionUrl}`,
    html: wrapHtml(subject, body, { label: "Review Submission", url: input.actionUrl }),
  };
}

export function buildResubmissionRequestedEmail(input: {
  name: string;
  assignmentTitle: string;
  feedback?: string | null;
  actionUrl: string;
}): EmailTemplateOutput {
  const subject = `Resubmission Requested: ${input.assignmentTitle}`;
  const body = [
    `Hello ${input.name},`,
    `Your instructor has requested a resubmission for "${input.assignmentTitle}".`,
    input.feedback
      ? `Feedback summary: ${input.feedback}`
      : "Please review the instructor feedback and submit an updated version.",
  ];
  return {
    subject,
    text: `${body.join("\n\n")}\n\nUpdate Submission: ${input.actionUrl}`,
    html: wrapHtml(subject, body, { label: "View Feedback", url: input.actionUrl }),
  };
}

export function buildProjectMilestoneEmail(input: {
  name: string;
  projectTitle: string;
  milestoneTitle: string;
  actionUrl: string;
}): EmailTemplateOutput {
  const subject = `Project Milestone: ${input.milestoneTitle}`;
  const body = [
    `Hello ${input.name},`,
    `There is a new milestone update for "${input.milestoneTitle}" in project ${input.projectTitle}.`,
  ];
  return {
    subject,
    text: `${body.join("\n\n")}\n\nOpen Project: ${input.actionUrl}`,
    html: wrapHtml(subject, body, { label: "View Project", url: input.actionUrl }),
  };
}

export function buildProjectFeedbackEmail(input: {
  name: string;
  milestoneTitle: string;
  decision: string;
  feedback?: string | null;
  actionUrl: string;
}): EmailTemplateOutput {
  const subject = `Project Milestone Reviewed: ${input.milestoneTitle}`;
  const body = [
    `Hello ${input.name},`,
    `Your milestone "${input.milestoneTitle}" has been reviewed with status: ${input.decision}.`,
    input.feedback
      ? `Reviewer feedback: ${input.feedback}`
      : "Open your project workspace to review full details.",
  ];
  return {
    subject,
    text: `${body.join("\n\n")}\n\nView Feedback: ${input.actionUrl}`,
    html: wrapHtml(subject, body, { label: "Open Project", url: input.actionUrl }),
  };
}

export function buildAnnouncementEmail(input: {
  title: string;
  message: string;
  scopeLabel?: string;
  actionUrl: string;
}): EmailTemplateOutput {
  const prefix = input.scopeLabel ? `${input.scopeLabel}: ` : "";
  const subject = `${prefix}${input.title}`;
  const body = [input.message];
  return {
    subject,
    text: `${input.title}\n\n${input.message}\n\nView Announcement: ${input.actionUrl}`,
    html: wrapHtml(input.title, body, { label: "View Details", url: input.actionUrl }),
  };
}
