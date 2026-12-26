"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, FileText, Plus, RefreshCw } from "lucide-react";
import { Alert, AlertDescription } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import {
  evaluateAssignmentDeadline,
  formatAssignmentDeadline,
} from "@/modules/assessments/lib/deadline";
import type {
  AssignmentDTO,
  SubmissionDTO,
} from "@/modules/assessments/types/assessments.types";

interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: { code?: string; message?: string };
}

interface InstructorAssignmentsPanelProps {
  courseId: string;
  courseTitle: string;
}

export function InstructorAssignmentsPanel({
  courseId,
  courseTitle,
}: InstructorAssignmentsPanelProps) {
  const [assignments, setAssignments] = React.useState<AssignmentDTO[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  // Assignment creation form
  const [showCreate, setShowCreate] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [instructions, setInstructions] = React.useState("");
  const [dueAtLocal, setDueAtLocal] = React.useState("");
  const [maxScore, setMaxScore] = React.useState("100");
  const [allowFileUpload, setAllowFileUpload] = React.useState(true);
  const [creating, setCreating] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  // Submission review & grading
  const [selectedAssignment, setSelectedAssignment] = React.useState<AssignmentDTO | null>(null);
  const [submissions, setSubmissions] = React.useState<SubmissionDTO[]>([]);
  const [submissionsLoading, setSubmissionsLoading] = React.useState(false);
  const [submissionsError, setSubmissionsError] = React.useState<string | null>(null);
  const [scores, setScores] = React.useState<Record<string, string>>({});
  const [feedbacks, setFeedbacks] = React.useState<Record<string, string>>({});
  const [savingId, setSavingId] = React.useState<string | null>(null);
  const [fileErrorById, setFileErrorById] = React.useState<Record<string, string>>({});
  const [conflictById, setConflictById] = React.useState<Record<string, string>>({});
  const [reloadedNoticeById, setReloadedNoticeById] = React.useState<Record<string, string>>({});

  const loadAssignments = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/courses/${encodeURIComponent(courseId)}/assignments`,
        { cache: "no-store" }
      );
      const body = (await res.json().catch(() => null)) as ApiEnvelope<AssignmentDTO[]> | null;
      if (!res.ok || !body?.success || !body.data) {
        setError(body?.error?.message ?? "Unable to load assignments.");
        return;
      }
      setAssignments(body.data);
    } catch {
      setError("Unable to load assignments right now.");
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  React.useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/courses/${encodeURIComponent(courseId)}/assignments`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as ApiEnvelope<AssignmentDTO[]> | null;
        if (cancelled) return;
        if (!res.ok || !body?.success || !body.data) {
          setError(body?.error?.message ?? "Unable to load assignments.");
          return;
        }
        setError(null);
        setAssignments(body.data);
      })
      .catch(() => {
        if (!cancelled) setError("Unable to load assignments right now.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  async function loadSubmissions(assignment: AssignmentDTO) {
    setSelectedAssignment(assignment);
    setSubmissionsLoading(true);
    setSubmissionsError(null);
    try {
      const res = await fetch(
        `/api/v1/assessments/${encodeURIComponent(assignment.id)}/submissions`,
        { cache: "no-store" }
      );
      const body = (await res.json().catch(() => null)) as ApiEnvelope<SubmissionDTO[]> | null;
      if (!res.ok || !body?.success || !body.data) {
        setSubmissionsError(body?.error?.message ?? "Unable to load submissions.");
        return;
      }
      setSubmissions(body.data);
      const nextScores: Record<string, string> = {};
      const nextFeedbacks: Record<string, string> = {};
      for (const s of body.data) {
        nextScores[s.id] = s.score !== null && s.score !== undefined ? String(s.score) : "";
        nextFeedbacks[s.id] = s.feedback ?? "";
      }
      setScores(nextScores);
      setFeedbacks(nextFeedbacks);
    } catch {
      setSubmissionsError("Unable to load submissions right now.");
    } finally {
      setSubmissionsLoading(false);
    }
  }

  async function handleCreateAssignment(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setFormError(null);
    setNotice(null);

    const trimmedTitle = title.trim();
    const trimmedInstructions = instructions.trim();
    const parsedMax = Number(maxScore);
    if (trimmedTitle.length < 3) {
      setFormError("Title must be at least 3 characters.");
      return;
    }
    if (trimmedInstructions.length < 5) {
      setFormError("Instructions must be at least 5 characters.");
      return;
    }
    if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 1000) {
      setFormError("Maximum marks must be a whole number between 1 and 1000.");
      return;
    }

    let dueAtIso: string | null = null;
    if (dueAtLocal.trim()) {
      const parsedMs = Date.parse(dueAtLocal);
      if (!Number.isFinite(parsedMs)) {
        setFormError("Please enter a valid deadline date and time.");
        return;
      }
      dueAtIso = new Date(parsedMs).toISOString();
    }

    setCreating(true);
    try {
      const res = await fetch(
        `/api/v1/courses/${encodeURIComponent(courseId)}/assignments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: trimmedTitle,
            instructions: trimmedInstructions,
            dueAt: dueAtIso,
            maxScore: parsedMax,
            allowFileUpload,
          }),
        }
      );
      const body = (await res.json().catch(() => null)) as ApiEnvelope<AssignmentDTO> | null;
      if (!res.ok || !body?.success || !body.data) {
        setFormError(body?.error?.message ?? "Failed to create assignment.");
        return;
      }
      setAssignments((prev) => [...prev, body.data!]);
      setTitle("");
      setInstructions("");
      setDueAtLocal("");
      setMaxScore("100");
      setAllowFileUpload(true);
      setShowCreate(false);
      setNotice(`Assignment "${body.data.title}" created.`);
    } catch {
      setFormError("Unable to create assignment right now.");
    } finally {
      setCreating(false);
    }
  }

  async function handleOpenFile(submissionId: string) {
    setFileErrorById((prev) => ({ ...prev, [submissionId]: "" }));
    try {
      const res = await fetch(
        `/api/v1/assessments/submissions/${encodeURIComponent(submissionId)}/file`,
        { cache: "no-store" }
      );
      const body = (await res.json().catch(() => null)) as ApiEnvelope<{ url: string }> | null;
      if (!res.ok || !body?.success || !body.data?.url) {
        setFileErrorById((prev) => ({
          ...prev,
          [submissionId]: body?.error?.message ?? "Submitted file is unavailable.",
        }));
        return;
      }
      window.open(body.data.url, "_blank", "noopener,noreferrer");
    } catch {
      setFileErrorById((prev) => ({
        ...prev,
        [submissionId]: "Unable to access submitted file right now.",
      }));
    }
  }

  async function handleReloadSubmission(submissionId: string) {
    if (!selectedAssignment) return;
    setSubmissionsError(null);
    try {
      const res = await fetch(
        `/api/v1/assessments/${encodeURIComponent(selectedAssignment.id)}/submissions`,
        { cache: "no-store" }
      );
      const body = (await res.json().catch(() => null)) as ApiEnvelope<SubmissionDTO[]> | null;
      if (!res.ok || !body?.success || !body.data) {
        setSubmissionsError(body?.error?.message ?? "Unable to reload the latest submission.");
        return;
      }
      // Replace the submission snapshot while preserving unsaved feedback draft
      // so the instructor can explicitly review the updated submission first.
      setSubmissions(body.data);
      setConflictById((prev) => {
        const next = { ...prev };
        delete next[submissionId];
        return next;
      });
      setReloadedNoticeById((prev) => ({
        ...prev,
        [submissionId]:
          "Latest submission loaded. Please review the updated content before saving.",
      }));
    } catch {
      setSubmissionsError("Unable to reload the latest submission right now.");
    }
  }

  async function handleSaveGrade(
    submission: SubmissionDTO,
    targetStatus: "graded" | "resubmission_requested"
  ) {
    if (!selectedAssignment || savingId) return;
    setError(null);
    setNotice(null);

    const feedback = (feedbacks[submission.id] ?? "").trim();
    if (feedback.length < 2) {
      setSubmissionsError("Feedback must be at least 2 characters.");
      return;
    }

    let score: number | null = null;
    const rawScore = (scores[submission.id] ?? "").trim();
    if (targetStatus === "graded") {
      if (rawScore === "") {
        setSubmissionsError("Score is required when grading a submission.");
        return;
      }
      const parsed = Number(rawScore);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > selectedAssignment.maxScore) {
        setSubmissionsError(
          `Score must be a whole number between 0 and ${selectedAssignment.maxScore}.`
        );
        return;
      }
      score = parsed;
    }

    setSubmissionsError(null);
    setSavingId(submission.id);
    try {
      const res = await fetch(
        `/api/v1/assessments/submissions/${encodeURIComponent(submission.id)}/grade`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: targetStatus,
            score,
            feedback,
            expectedSubmittedAt: submission.submittedAt,
          }),
        }
      );
      const body = (await res.json().catch(() => null)) as ApiEnvelope<SubmissionDTO> | null;
      if (!res.ok || !body?.success || !body.data) {
        if (res.status === 409 || body?.error?.code === "CONFLICT") {
          // Preserve unsaved feedback and prompt the instructor to reload & review.
          setConflictById((prev) => ({
            ...prev,
            [submission.id]:
              body?.error?.message ??
              "This submission has changed since you opened it. Please review the latest submission before grading.",
          }));
          setReloadedNoticeById((prev) => {
            const next = { ...prev };
            delete next[submission.id];
            return next;
          });
          return;
        }
        setSubmissionsError(body?.error?.message ?? "Failed to save grade.");
        return;
      }
      setConflictById((prev) => {
        const next = { ...prev };
        delete next[submission.id];
        return next;
      });
      setReloadedNoticeById((prev) => {
        const next = { ...prev };
        delete next[submission.id];
        return next;
      });
      setSubmissions((prev) => prev.map((s) => (s.id === submission.id ? body.data! : s)));
      setNotice(
        targetStatus === "graded"
          ? "Grade and feedback saved."
          : "Resubmission requested."
      );
    } catch {
      setSubmissionsError("Unable to save grade right now. Your feedback is preserved.");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-4 border-t pt-4" data-testid={`instructor-assignments-${courseId}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900">
          Assignments · {courseTitle}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void loadAssignments()}
            disabled={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setFormError(null);
              setShowCreate((v) => !v);
            }}
            data-testid="toggle-create-assignment-button"
          >
            <Plus className="h-3.5 w-3.5" />
            {showCreate ? "Cancel" : "New Assignment"}
          </Button>
        </div>
      </div>

      <div role="status" aria-live="polite" className="space-y-2">
        {error && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {notice && (
          <Alert variant="success" data-testid="instructor-assignment-notice">
            <CheckCircle2 className="h-4 w-4" />
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        )}
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateAssignment}
          className="space-y-3 rounded-lg border bg-slate-50 p-4"
          data-testid="create-assignment-form"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor={`asg-title-${courseId}`}>Title *</Label>
              <Input
                id={`asg-title-${courseId}`}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="API Architecture Essay"
                data-testid="assignment-title-input"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`asg-max-${courseId}`}>Maximum Marks *</Label>
              <Input
                id={`asg-max-${courseId}`}
                type="number"
                min={1}
                max={1000}
                value={maxScore}
                onChange={(e) => setMaxScore(e.target.value)}
                data-testid="assignment-max-score-input"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor={`asg-inst-${courseId}`}>Instructions *</Label>
              <textarea
                id={`asg-inst-${courseId}`}
                rows={3}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Describe submission requirements and expectations..."
                data-testid="assignment-instructions-input"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`asg-due-${courseId}`}>Deadline (Optional, local timezone)</Label>
              <Input
                id={`asg-due-${courseId}`}
                type="datetime-local"
                value={dueAtLocal}
                onChange={(e) => setDueAtLocal(e.target.value)}
                data-testid="assignment-due-input"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={allowFileUpload}
                  onChange={(e) => setAllowFileUpload(e.target.checked)}
                />
                Allow file upload
              </label>
            </div>
          </div>

          {formError && (
            <Alert variant="destructive" data-testid="create-assignment-error">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={creating} data-testid="submit-create-assignment">
              {creating ? "Creating…" : "Create Assignment"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={creating}
              onClick={() => setShowCreate(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-xs text-slate-500">Loading assignments…</p>
      ) : assignments.length === 0 ? (
        <p className="rounded border border-dashed p-4 text-center text-xs text-slate-500" data-testid="no-assignments-empty">
          No assignments yet for this course.
        </p>
      ) : (
        <div className="space-y-2">
          {assignments.map((a) => {
            const evalState = evaluateAssignmentDeadline(a.dueAt);
            const isSelected = selectedAssignment?.id === a.id;
            return (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-white p-3 text-sm"
                data-testid={`instructor-assignment-row-${a.id}`}
              >
                <div className="min-w-0 space-y-1">
                  <p className="font-medium text-slate-900 break-words">{a.title}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant={evalState.state === "expired" ? "destructive" : "outline"}>
                      {a.dueAt ? `Due: ${formatAssignmentDeadline(a.dueAt)}` : "No deadline"}
                    </Badge>
                    <Badge variant="secondary">Max {a.maxScore} pts</Badge>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={isSelected ? "default" : "outline"}
                  onClick={() => void loadSubmissions(a)}
                  data-testid="review-submissions-button"
                >
                  Review Submissions
                </Button>
              </div>
            );
          })}
        </div>
      )}

      {selectedAssignment && (
        <div className="space-y-3 rounded-lg border bg-white p-4" data-testid="submission-review-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 break-words">
              Submissions · {selectedAssignment.title} (Max {selectedAssignment.maxScore} pts)
            </h3>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setSelectedAssignment(null)}
            >
              Close
            </Button>
          </div>

          {submissionsError && (
            <Alert variant="destructive" data-testid="grading-error-alert">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{submissionsError}</AlertDescription>
            </Alert>
          )}

          {submissionsLoading ? (
            <p className="text-xs text-slate-500">Loading submissions…</p>
          ) : submissions.length === 0 ? (
            <p className="rounded border border-dashed p-4 text-center text-xs text-slate-500">
              No student submissions yet for this assignment.
            </p>
          ) : (
            <div className="space-y-3">
              {submissions.map((s) => {
                const saving = savingId === s.id;
                return (
                  <div
                    key={s.id}
                    className="space-y-2 rounded-md border bg-slate-50 p-3 text-xs"
                    data-testid={`submission-row-${s.id}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-slate-900">
                        Student ID: {s.studentId.slice(0, 8)}… · Submitted{" "}
                        {formatAssignmentDeadline(s.submittedAt)}
                      </span>
                      <Badge
                        variant={
                          s.status === "graded"
                            ? "success"
                            : s.status === "resubmission_requested"
                              ? "warning"
                              : "secondary"
                        }
                      >
                        {s.status}
                      </Badge>
                    </div>

                    {s.submissionText && (
                      <p className="whitespace-pre-wrap break-words rounded border bg-white p-2 text-slate-800">
                        {s.submissionText}
                      </p>
                    )}

                    {s.fileStoragePath && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void handleOpenFile(s.id)}
                          data-testid="instructor-view-file-button"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          View Submitted File
                        </Button>
                        {fileErrorById[s.id] && (
                          <span className="text-amber-700">{fileErrorById[s.id]}</span>
                        )}
                      </div>
                    )}

                    {conflictById[s.id] && (
                      <Alert variant="destructive" data-testid="grading-conflict-alert">
                        <AlertTriangle className="h-4 w-4" />
                        <AlertDescription className="space-y-2">
                          <p>{conflictById[s.id]}</p>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void handleReloadSubmission(s.id)}
                            data-testid="reload-submission-button"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Reload latest submission
                          </Button>
                        </AlertDescription>
                      </Alert>
                    )}

                    {reloadedNoticeById[s.id] && (
                      <Alert data-testid="conflict-reloaded-notice">
                        <AlertDescription>{reloadedNoticeById[s.id]}</AlertDescription>
                      </Alert>
                    )}

                    <div className="grid gap-2 sm:grid-cols-4">
                      <div className="space-y-1">
                        <Label htmlFor={`score-${s.id}`}>
                          Marks (0–{selectedAssignment.maxScore})
                        </Label>
                        <Input
                          id={`score-${s.id}`}
                          type="number"
                          min={0}
                          max={selectedAssignment.maxScore}
                          value={scores[s.id] ?? ""}
                          onChange={(e) =>
                            setScores((prev) => ({ ...prev, [s.id]: e.target.value }))
                          }
                          data-testid="grade-score-input"
                        />
                      </div>
                      <div className="space-y-1 sm:col-span-3">
                        <Label htmlFor={`fb-${s.id}`}>Student-Visible Feedback *</Label>
                        <textarea
                          id={`fb-${s.id}`}
                          rows={2}
                          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                          value={feedbacks[s.id] ?? ""}
                          onChange={(e) =>
                            setFeedbacks((prev) => ({ ...prev, [s.id]: e.target.value }))
                          }
                          placeholder="Write constructive feedback..."
                          data-testid="grade-feedback-input"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={saving}
                        onClick={() => void handleSaveGrade(s, "graded")}
                        data-testid="save-grade-button"
                      >
                        {saving ? "Saving…" : "Save Grade"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={saving}
                        onClick={() => void handleSaveGrade(s, "resubmission_requested")}
                        data-testid="request-resubmission-button"
                      >
                        Request Resubmission
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
