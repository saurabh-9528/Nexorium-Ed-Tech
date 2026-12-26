"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, FileText, FileUp, RefreshCw } from "lucide-react";
import { Alert, AlertDescription } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import {
  ASSIGNMENT_DEADLINE_INVALID_MESSAGE,
  ASSIGNMENT_DEADLINE_PASSED_MESSAGE,
  evaluateAssignmentDeadline,
  formatAssignmentDeadline,
} from "@/modules/assessments/lib/deadline";
import type {
  AssignmentDTO,
  StudentSubmissionViewDTO,
} from "@/modules/assessments/types/assessments.types";

export const PENDING_REVIEW_MESSAGE =
  "Your assignment has been submitted successfully and is awaiting review.";

interface AssignmentSubmissionCardProps {
  assignment: AssignmentDTO;
  submission?: StudentSubmissionViewDTO | null;
  submissionText: string;
  onSubmissionTextChange: (value: string) => void;
  onFileChange: (file: File | null) => void;
  onSubmit: () => void | Promise<void>;
  serverRejectedMessage?: string | null;
  onRefreshSubmission?: () => void | Promise<void>;
}

export function AssignmentSubmissionCard({
  assignment,
  submission = null,
  submissionText,
  onSubmissionTextChange,
  onFileChange,
  onSubmit,
  serverRejectedMessage = null,
  onRefreshSubmission,
}: AssignmentSubmissionCardProps) {
  const [nowMs, setNowMs] = React.useState<number>(() => Date.now());
  const [fileLoading, setFileLoading] = React.useState(false);
  const [fileError, setFileError] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);
  const evaluation = evaluateAssignmentDeadline(assignment.dueAt, nowMs);

  // Schedule a single timer for when an open deadline passes while the page
  // remains open. Cleaned up on unmount; zero polling.
  React.useEffect(() => {
    if (evaluation.state !== "open" || evaluation.dueAtMs === null) {
      return;
    }
    const msUntilDeadline = evaluation.dueAtMs - Date.now();
    const delay = msUntilDeadline <= 0 ? 0 : Math.min(msUntilDeadline + 50, 2_147_000_000);
    const timer = setTimeout(() => {
      setNowMs(Date.now());
    }, delay);
    return () => clearTimeout(timer);
  }, [assignment.dueAt, evaluation.dueAtMs, evaluation.state]);

  async function handleViewFile() {
    setFileError(null);
    setFileLoading(true);
    try {
      const res = await fetch(
        `/api/v1/assessments/${encodeURIComponent(assignment.id)}/submission/me/file`,
        { method: "GET", cache: "no-store", headers: { Accept: "application/json" } }
      );
      const body = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: { url?: string; fileName?: string };
        error?: { message?: string };
      } | null;

      if (!res.ok || !body?.success || !body.data?.url) {
        setFileError(body?.error?.message ?? "Submitted file is currently unavailable.");
        return;
      }

      window.open(body.data.url, "_blank", "noopener,noreferrer");
    } catch {
      setFileError("Unable to access submitted file right now. Please try again.");
    } finally {
      setFileLoading(false);
    }
  }

  async function handleRefresh() {
    if (!onRefreshSubmission) return;
    setRefreshing(true);
    try {
      await onRefreshSubmission();
    } finally {
      setRefreshing(false);
    }
  }

  const formattedDeadline = formatAssignmentDeadline(assignment.dueAt);
  const isGraded = submission?.status === "graded";
  const isResubmissionRequested = submission?.status === "resubmission_requested";
  const isPendingReview = submission?.status === "submitted";
  const blockedByDeadline = !evaluation.canSubmit;
  const blockedByStatus = isGraded;
  const formDisabled = blockedByDeadline || blockedByStatus;

  const deadlineBadge =
    evaluation.state === "no_deadline"
      ? { label: "No deadline", variant: "secondary" as const }
      : evaluation.state === "open"
        ? { label: `Due: ${formattedDeadline}`, variant: "outline" as const }
        : evaluation.state === "expired"
          ? { label: `Closed: ${formattedDeadline}`, variant: "destructive" as const }
          : { label: "Deadline unavailable", variant: "destructive" as const };

  const submissionBadge = !submission
    ? { label: "Not Submitted", variant: "outline" as const }
    : submission.status === "graded"
      ? { label: "Graded", variant: "success" as const }
      : submission.status === "resubmission_requested"
        ? { label: "Resubmission Requested", variant: "warning" as const }
        : { label: "Pending Review", variant: "secondary" as const };

  const hasAwardedScore = submission !== null && submission.score !== null;

  return (
    <div
      className="space-y-3 rounded-lg border bg-slate-50 p-4"
      data-testid={`assignment-card-${assignment.id}`}
    >
      {/* 1. Assignment & Deadline Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-semibold text-slate-900 break-words">
            {assignment.title}
          </p>
          <p className="text-xs text-slate-600 whitespace-pre-wrap break-words">
            {assignment.instructions}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={submissionBadge.variant} data-testid="assignment-status-badge">
            {submissionBadge.label}
          </Badge>
          <Badge variant={deadlineBadge.variant} data-testid="assignment-deadline-badge">
            {deadlineBadge.label}
          </Badge>
          <Badge variant="outline">Max {assignment.maxScore} pts</Badge>
        </div>
      </div>

      {/* 2. Existing Latest Submission Details */}
      {submission && (
        <div
          className="space-y-2 rounded-md border bg-white p-3 text-xs text-slate-700"
          data-testid="existing-submission-panel"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-slate-900">
              Latest submission · {formatAssignmentDeadline(submission.submittedAt)}
            </span>
            {onRefreshSubmission && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
                aria-label="Refresh submission status"
                data-testid="refresh-submission-button"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {refreshing ? "Refreshing…" : "Refresh"}
              </Button>
            )}
          </div>

          {submission.submissionText && (
            <p className="whitespace-pre-wrap break-words text-slate-700" data-testid="submission-text-display">
              {submission.submissionText}
            </p>
          )}

          {submission.hasFile && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={fileLoading}
                onClick={() => void handleViewFile()}
                data-testid="view-submitted-file-button"
              >
                <FileText className="h-3.5 w-3.5" />
                <span className="max-w-[220px] truncate break-all">
                  {fileLoading
                    ? "Opening file…"
                    : submission.submittedFileName ?? "View Submitted File"}
                </span>
              </Button>
            </div>
          )}

          {fileError && (
            <Alert variant="warning" data-testid="submission-file-error">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{fileError}</AlertDescription>
            </Alert>
          )}
        </div>
      )}

      {/* 3. Pending Review Notice (never shows artificial 0 marks) */}
      {isPendingReview && !hasAwardedScore && (
        <div role="status" aria-live="polite" data-testid="pending-review-panel">
          <Alert variant="default">
            <CheckCircle2 className="h-4 w-4" />
            <AlertDescription>{PENDING_REVIEW_MESSAGE}</AlertDescription>
          </Alert>
        </div>
      )}

      {/* 4. Grade & Instructor Feedback */}
      {submission && (isGraded || hasAwardedScore || Boolean(submission.feedback)) && (
        <div
          className="space-y-2 rounded-md border border-emerald-200 bg-emerald-50/50 p-3 text-xs"
          data-testid="grade-feedback-panel"
        >
          {hasAwardedScore && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-semibold text-slate-900" data-testid="awarded-score-display">
                Score: {submission.score} / {submission.maxScore}
              </span>
              {submission.percentage !== null && (
                <Badge variant="success" data-testid="score-percentage-display">
                  {submission.percentage}%
                </Badge>
              )}
              {submission.gradedAt && (
                <span className="text-slate-600" data-testid="graded-at-display">
                  Graded: {formatAssignmentDeadline(submission.gradedAt)}
                </span>
              )}
            </div>
          )}

          {submission.feedback && submission.feedback.trim().length > 0 && (
            <div className="space-y-1">
              <p className="font-semibold text-slate-900">Instructor feedback</p>
              <p
                className="whitespace-pre-wrap break-words text-slate-800 leading-relaxed"
                data-testid="instructor-feedback-display"
              >
                {submission.feedback}
              </p>
            </div>
          )}
        </div>
      )}

      {/* 5. Deadline & Server Status Alerts */}
      <div role="status" aria-live="polite" className="space-y-2">
        {evaluation.state === "expired" && !isGraded && (
          <Alert variant="destructive" data-testid="assignment-deadline-alert">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{ASSIGNMENT_DEADLINE_PASSED_MESSAGE}</AlertDescription>
          </Alert>
        )}
        {evaluation.state === "invalid" && !isGraded && (
          <Alert variant="destructive" data-testid="assignment-deadline-alert">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{ASSIGNMENT_DEADLINE_INVALID_MESSAGE}</AlertDescription>
          </Alert>
        )}
        {serverRejectedMessage && !formDisabled && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{serverRejectedMessage}</AlertDescription>
          </Alert>
        )}
      </div>

      {/* 6. Submission / Resubmission Controls (hidden once graded) */}
      {!isGraded && (
        <div className="space-y-2">
          <Input
            placeholder={
              isResubmissionRequested
                ? "Update solution URL or notes for resubmission..."
                : "Paste solution URL or notes..."
            }
            value={submissionText}
            disabled={formDisabled}
            onChange={(e) => onSubmissionTextChange(e.target.value)}
            data-testid="assignment-text-input"
          />
          {assignment.allowFileUpload && (
            <Input
              type="file"
              disabled={formDisabled}
              onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
              data-testid="assignment-file-input"
            />
          )}
          <Button
            size="sm"
            disabled={formDisabled}
            onClick={() => void onSubmit()}
            data-testid="assignment-submit-button"
          >
            <FileUp className="h-4 w-4" />
            {submission ? "Resubmit Assignment" : "Submit Assignment"}
          </Button>
        </div>
      )}
    </div>
  );
}
