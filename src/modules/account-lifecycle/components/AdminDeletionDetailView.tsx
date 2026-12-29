"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldAlert,
  X,
  XCircle,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import { Button, buttonVariants } from "@/shared/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { Label } from "@/shared/components/ui/label";
import type { AccountDeletionRequestDTO } from "@/modules/account-lifecycle/types/account-lifecycle.types";

function formatDateTime(iso: string | null | undefined) {
  if (!iso) return "Not yet";
  return (
    new Date(iso).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    }) + " UTC"
  );
}

export function AdminDeletionDetailView({
  initialRequest,
  currentAdminId,
  serverNowMs,
}: {
  initialRequest: AccountDeletionRequestDTO;
  currentAdminId: string;
  serverNowMs: number;
}) {
  const [req, setReq] = React.useState(initialRequest);
  const [actionLoading, setActionLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [approveOpen, setApproveOpen] = React.useState(false);
  const [rejectOpen, setRejectOpen] = React.useState(false);
  const [rejectReason, setRejectReason] = React.useState("");

  React.useEffect(() => {
    if (!approveOpen && !rejectOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !actionLoading) {
        setApproveOpen(false);
        setRejectOpen(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [approveOpen, rejectOpen, actionLoading]);

  const isSelf = req.userId === currentAdminId;
  const deadlinePassed = Date.parse(req.recoveryDeadline) <= serverNowMs;
  const isCompleted =
    req.status === "approved_deleted" && req.processingStatus === "completed";
  const isEmailPending = isCompleted && !req.emailReleasedAt;
  const isFailed = req.processingStatus === "failed";
  const isTerminal =
    (isCompleted && Boolean(req.emailReleasedAt)) ||
    req.status === "rejected" ||
    req.status === "recovered";

  const canApprove =
    !isSelf &&
    deadlinePassed &&
    (req.status === "pending_recovery" || req.status === "awaiting_admin_review") &&
    req.processingStatus !== "processing" &&
    req.processingStatus !== "failed";

  const canReject =
    !isSelf &&
    !isCompleted &&
    req.status !== "rejected" &&
    req.status !== "recovered" &&
    req.processingStatus !== "processing";

  const canRetry = !isSelf && (isFailed || isEmailPending);

  async function refreshDetail() {
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/account-deletions/${req.id}`);
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: AccountDeletionRequestDTO;
      } | null;
      if (res.ok && payload?.success && payload.data) {
        setReq(payload.data);
      }
    } catch {}
  }

  async function runAction(
    endpoint: "approve" | "reject" | "retry",
    body?: Record<string, unknown>
  ) {
    setActionLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/admin/account-deletions/${req.id}/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: AccountDeletionRequestDTO;
        error?: { message?: string };
      } | null;

      if (!res.ok || !payload?.success || !payload.data) {
        setError(payload?.error?.message ?? `Unable to ${endpoint} request.`);
        await refreshDetail();
        return;
      }

      setReq(payload.data);
      setApproveOpen(false);
      setRejectOpen(false);
      setRejectReason("");
      setNotice(
        endpoint === "reject"
          ? "Deletion request rejected. Account was not automatically reactivated."
          : endpoint === "retry" && isEmailPending
            ? "Email release completed without repeating irreversible steps."
            : "Account deletion processing completed."
      );
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setActionLoading(false);
    }
  }

  const steps = [
    { label: "Request submitted", done: true, value: formatDateTime(req.requestedAt) },
    {
      label: "Storage cleanup (ID proofs & resumes)",
      done: Boolean(req.storageCleanedAt),
      value: formatDateTime(req.storageCleanedAt),
    },
    {
      label: "Auth account locked (original email retained)",
      done: Boolean(req.authAnonymizedAt),
      value: formatDateTime(req.authAnonymizedAt),
    },
    {
      label: "Durable completion committed",
      done: isCompleted,
      value: formatDateTime(req.processingCompletedAt),
    },
    {
      label: "Original email released for reuse",
      done: Boolean(req.emailReleasedAt),
      value: formatDateTime(req.emailReleasedAt),
    },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/dashboard/admin/account-deletions"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#57534E] hover:text-[#047857]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to deletion requests
        </Link>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={actionLoading}
          onClick={() => void refreshDetail()}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Refresh status
        </Button>
      </div>

      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-[#1C1917]">
            Deletion Request Details
          </h1>
          <Badge variant={isCompleted ? "success" : req.status === "rejected" ? "destructive" : "warning"}>
            {req.status.replace(/_/g, " ")}
          </Badge>
          {isEmailPending && (
            <Badge variant="warning">Email release pending</Badge>
          )}
        </div>
        <p className="mt-1 break-all font-mono text-xs text-[#78716C]">
          Request ID: {req.id}
        </p>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Action failed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {notice && (
        <Alert variant="success">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {isSelf && (
        <Alert variant="warning">
          <AlertTitle>Self-approval disabled</AlertTitle>
          <AlertDescription>
            Administrators cannot approve or reject their own deletion request.
          </AlertDescription>
        </Alert>
      )}
      {isEmailPending && (
        <Alert variant="warning">
          <AlertTitle>Durably completed — email release pending</AlertTitle>
          <AlertDescription>
            Storage cleanup, DB anonymization, and durable completion succeeded. Retrying now will run <strong>only</strong> Auth email release without repeating irreversible steps.
          </AlertDescription>
        </Alert>
      )}

      {/* Core Metadata */}
      <Card>
        <CardHeader>
          <CardTitle as="h2">Request overview</CardTitle>
          <CardDescription>Authorized lifecycle metadata only.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-[#78716C]">User ID</dt>
              <dd className="mt-1 break-all font-mono text-xs text-[#1C1917]">{req.userId}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-[#78716C]">Approval eligibility</dt>
              <dd className="mt-1 font-medium text-[#1C1917]">
                {isTerminal
                  ? "Closed"
                  : deadlinePassed
                    ? "Eligible (30-day window passed)"
                    : "Waiting for 30-day recovery deadline"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-[#78716C]">Requested at</dt>
              <dd className="mt-1 text-[#1C1917]">{formatDateTime(req.requestedAt)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-[#78716C]">Recovery deadline</dt>
              <dd className="mt-1 text-[#1C1917]">{formatDateTime(req.recoveryDeadline)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-[#78716C]">Processing status</dt>
              <dd className="mt-1 text-[#1C1917]">
                {req.processingStatus ?? "none"} ({req.processingAttempts ?? 0} attempts)
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-[#78716C]">Admin decision</dt>
              <dd className="mt-1 text-[#1C1917]">
                {req.adminDecisionAt ? formatDateTime(req.adminDecisionAt) : "Pending"}
              </dd>
            </div>
            {req.rejectionReason && (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium uppercase tracking-wide text-[#78716C]">Rejection reason</dt>
                <dd className="mt-1 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-2.5 text-sm text-[#991B1B]">
                  {req.rejectionReason}
                </dd>
              </div>
            )}
            {req.processingError && (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium uppercase tracking-wide text-[#78716C]">Sanitized last error</dt>
                <dd className="mt-1 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-2.5 font-mono text-xs text-[#991B1B]">
                  {req.processingError}
                </dd>
              </div>
            )}
          </dl>
        </CardContent>
      </Card>

      {/* Processing Timeline */}
      <Card>
        <CardHeader>
          <CardTitle as="h2">Anonymization timeline</CardTitle>
          <CardDescription>
            Original email is held in Auth until durable completion commits.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="space-y-3">
            {steps.map((s) => (
              <li key={s.label} className="flex items-start gap-3 text-sm">
                {s.done ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#047857]" aria-hidden="true" />
                ) : (
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#A8A29E]" aria-hidden="true" />
                )}
                <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
                  <span className={s.done ? "font-medium text-[#1C1917]" : "text-[#78716C]"}>
                    {s.label}
                  </span>
                  <span className="text-xs text-[#78716C]">{s.value}</span>
                </div>
              </li>
            ))}
          </ol>
        </CardContent>
        <CardFooter className="flex flex-wrap gap-3">
          {canApprove && (
            <Button
              type="button"
              variant="destructive"
              disabled={actionLoading}
              data-testid="open-approve-dialog-btn"
              onClick={() => setApproveOpen(true)}
            >
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              Approve &amp; anonymize
            </Button>
          )}
          {canReject && (
            <Button
              type="button"
              variant="outline"
              disabled={actionLoading}
              data-testid="open-reject-dialog-btn"
              onClick={() => setRejectOpen(true)}
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              Reject request
            </Button>
          )}
          {canRetry && (
            <Button
              type="button"
              disabled={actionLoading}
              data-testid="retry-processing-btn"
              onClick={() => void runAction("retry")}
            >
              <RefreshCw className={`h-4 w-4 ${actionLoading ? "animate-spin" : ""}`} aria-hidden="true" />
              {isEmailPending ? "Retry email release only" : "Retry failed processing"}
            </Button>
          )}
          {isTerminal && (
            <Link
              href="/dashboard/admin/account-deletions"
              className={buttonVariants({ variant: "outline" })}
            >
              Done reviewing
            </Link>
          )}
        </CardFooter>
      </Card>

      {/* Approve Confirmation Dialog */}
      {approveOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !actionLoading) setApproveOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="approve-dialog-title"
            className="w-full max-w-md rounded-xl border border-[#E7E5E4] bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id="approve-dialog-title" className="text-lg font-bold text-[#991B1B]">
                Confirm irreversible anonymization
              </h2>
              <button
                type="button"
                aria-label="Close dialog"
                disabled={actionLoading}
                onClick={() => setApproveOpen(false)}
                className="rounded-md p-1 text-[#78716C] hover:bg-[#F5F5F4]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 text-sm text-[#57534E]">
              This will permanently delete the user&rsquo;s ID proofs and resumes, anonymize profile PII, lock Auth credentials, preserve certificates/payments/audit logs, and release the email after durable completion.
            </p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={actionLoading}
                onClick={() => setApproveOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={actionLoading}
                data-testid="confirm-approve-btn"
                onClick={() => void runAction("approve")}
              >
                {actionLoading ? "Processing..." : "Confirm approve"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Dialog */}
      {rejectOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !actionLoading) setRejectOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reject-dialog-title"
            className="w-full max-w-md rounded-xl border border-[#E7E5E4] bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id="reject-dialog-title" className="text-lg font-bold text-[#1C1917]">
                Reject deletion request
              </h2>
              <button
                type="button"
                aria-label="Close dialog"
                disabled={actionLoading}
                onClick={() => setRejectOpen(false)}
                className="rounded-md p-1 text-[#78716C] hover:bg-[#F5F5F4]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1 text-sm text-[#57534E]">
              A rejection reason is required. Rejecting does not automatically reactivate the account.
            </p>
            <div className="mt-4 space-y-1.5">
              <Label htmlFor="reject-reason-input">Rejection reason (min 5 characters)</Label>
              <textarea
                id="reject-reason-input"
                rows={3}
                maxLength={500}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g., Pending legal hold or active payment dispute"
                className="w-full rounded-lg border border-[#E7E5E4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#047857] focus:outline-none focus:ring-2 focus:ring-[#047857]/20"
              />
            </div>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={actionLoading}
                onClick={() => setRejectOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={actionLoading || rejectReason.trim().length < 5}
                data-testid="confirm-reject-btn"
                onClick={() => void runAction("reject", { reason: rejectReason.trim() })}
              >
                {actionLoading ? "Rejecting..." : "Confirm reject"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
