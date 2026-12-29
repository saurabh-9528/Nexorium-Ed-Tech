"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Shield,
  Trash2,
  User,
  X,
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
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";

export interface AccountSettingsProfile {
  fullName: string | null;
  email: string;
  mobile: string | null;
  accountStatus: string;
  isActive: boolean;
  roles: string[];
}

export function AccountSettingsView({
  profile,
}: {
  profile: AccountSettingsProfile;
}) {
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [confirmChecked, setConfirmChecked] = React.useState(false);
  const [confirmEmail, setConfirmEmail] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submittedDeadline, setSubmittedDeadline] = React.useState<string | null>(null);
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const openBtnRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (!dialogOpen) return;
    dialogRef.current?.focus();
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) {
        setDialogOpen(false);
        openBtnRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [dialogOpen, submitting]);

  const emailMatches =
    confirmEmail.trim().toLowerCase() === profile.email.trim().toLowerCase();
  const canSubmit = confirmChecked && emailMatches && !submitting;

  async function handleRequestDeletion(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setError(null);
    setSubmitting(true);

    try {
      const trimmedReason = reason.trim();
      const body: { confirm: true; confirmEmail: string; reason?: string } = {
        confirm: true,
        confirmEmail: confirmEmail.trim(),
      };
      if (trimmedReason.length >= 5) {
        body.reason = trimmedReason;
      }

      const res = await fetch("/api/v1/account/deletion/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: { recoveryDeadline?: string };
        error?: { message?: string };
      } | null;

      if (!res.ok || !payload?.success) {
        setError(
          payload?.error?.message ?? "Unable to submit account deletion request."
        );
        return;
      }

      const deadline = payload.data?.recoveryDeadline ?? null;
      // Safely clear local authenticated session after deactivation
      await fetch("/api/v1/auth/logout", { method: "POST" }).catch(() => {});
      setDialogOpen(false);
      setSubmittedDeadline(deadline ?? "in 30 days");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (submittedDeadline) {
    const formattedDeadline =
      submittedDeadline !== "in 30 days"
        ? new Date(submittedDeadline).toLocaleString("en-IN", {
            dateStyle: "long",
            timeStyle: "short",
            timeZone: "UTC",
          }) + " UTC"
        : "30 days from today";

    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <Card className="border-[#A7F3D0]">
          <CardHeader>
            <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#ECFDF5] text-[#047857]">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <CardTitle as="h1">Account deletion requested</CardTitle>
            <CardDescription>
              Your account has been immediately deactivated and your active session has been signed out.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-[#57534E]">
            <Alert variant="warning">
              <AlertTitle>30-day recovery window</AlertTitle>
              <AlertDescription>
                You can restore your account any time before{" "}
                <strong className="text-[#1C1917]">{formattedDeadline}</strong>.
                After that deadline, an authorized administrator must approve final anonymization.
              </AlertDescription>
            </Alert>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>Request a recovery link anytime on the account recovery page.</li>
              <li>Your issued certificates remain verifiable (with your name masked after anonymization).</li>
              <li>Your email becomes eligible for re-registration only after approved anonymization completes.</li>
            </ul>
          </CardContent>
          <CardFooter className="flex flex-wrap gap-3">
            <Link href="/recover-account" className={buttonVariants()}>
              Go to account recovery
            </Link>
            <Link
              href="/login"
              className={buttonVariants({ variant: "outline" })}
            >
              Return to sign in
            </Link>
          </CardFooter>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#1C1917]">
          Account Settings
        </h1>
        <p className="mt-1 text-sm text-[#57534E]">
          Manage your profile overview, security preferences, and account lifecycle.
        </p>
      </div>

      {/* Personal Overview */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-[#047857]" aria-hidden="true" />
              <CardTitle as="h2">Profile overview</CardTitle>
            </div>
            <Badge
              variant={profile.accountStatus === "active" ? "success" : "warning"}
            >
              {profile.accountStatus}
            </Badge>
          </div>
          <CardDescription>
            Your core Nexorium identity information.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-[#78716C]">
                Full name
              </dt>
              <dd className="mt-1 font-medium text-[#1C1917]">
                {profile.fullName || "Not set"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-[#78716C]">
                Email address
              </dt>
              <dd className="mt-1 break-all font-medium text-[#1C1917]">
                {profile.email}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-[#78716C]">
                Mobile number
              </dt>
              <dd className="mt-1 text-[#1C1917]">
                {profile.mobile || "Not provided"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-[#78716C]">
                Active roles
              </dt>
              <dd className="mt-1 flex flex-wrap gap-1.5">
                {profile.roles.length > 0 ? (
                  Array.from(new Set(profile.roles)).map((r) => (
                    <Badge key={r} variant="outline">
                      {r.replace(/_/g, " ")}
                    </Badge>
                  ))
                ) : (
                  <span className="text-[#78716C]">Standard user</span>
                )}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      {/* Security Settings */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#047857]" aria-hidden="true" />
            <CardTitle as="h2">Security &amp; sign-in</CardTitle>
          </div>
          <CardDescription>
            Update your password or recover access if your account is deactivated.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Link
            href="/forgot-password"
            className={buttonVariants({ variant: "outline" })}
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            Change or reset password
          </Link>
          <Link
            href="/recover-account"
            className={buttonVariants({ variant: "outline" })}
          >
            Account recovery portal
          </Link>
        </CardContent>
      </Card>

      {/* Danger Zone */}
      <Card className="border-[#FECACA] bg-[#FEF2F2]/40">
        <CardHeader>
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-[#991B1B]" aria-hidden="true" />
            <CardTitle as="h2" className="text-[#991B1B]">
              Danger Zone
            </CardTitle>
          </div>
          <CardDescription className="text-[#7F1D1D]">
            Request deactivation and controlled deletion of your Nexorium account.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-[#57534E]">
          <p>
            Submitting a deletion request immediately deactivates your account and starts a{" "}
            <strong className="text-[#1C1917]">30-day recovery period</strong>. Permanent anonymization requires administrator approval after the recovery window ends.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-xs sm:text-sm">
            <li>Immediate temporary loss of access across all devices.</li>
            <li>Personal information, ID proofs, and resumes are removed/anonymized upon approval.</li>
            <li>Issued certificates remain verifiable with masked names; financial &amp; audit records are retained.</li>
            <li>Your email becomes eligible for re-registration only after approved completion.</li>
          </ul>
        </CardContent>
        <CardFooter>
          <Button
            ref={openBtnRef}
            type="button"
            variant="destructive"
            data-testid="open-delete-account-dialog"
            onClick={() => {
              setError(null);
              setDialogOpen(true);
            }}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Request Account Deletion
          </Button>
        </CardFooter>
      </Card>

      {/* Accessible Confirmation Dialog */}
      {dialogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setDialogOpen(false);
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-dialog-title"
            aria-describedby="delete-dialog-desc"
            tabIndex={-1}
            className="w-full max-w-lg rounded-xl border border-[#E7E5E4] bg-white p-6 shadow-xl outline-none"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="delete-dialog-title"
                  className="text-lg font-bold text-[#991B1B]"
                >
                  Confirm account deletion request
                </h2>
                <p
                  id="delete-dialog-desc"
                  className="mt-1 text-sm text-[#57534E]"
                >
                  This immediately deactivates your account and signs you out on all devices. You have 30 days to restore it before administrator approval.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close dialog"
                disabled={submitting}
                onClick={() => setDialogOpen(false)}
                className="rounded-md p-1 text-[#78716C] hover:bg-[#F5F5F4] hover:text-[#1C1917]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleRequestDeletion} className="mt-5 space-y-4">
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
                Issued certificates remain publicly verifiable (your name will be masked as &ldquo;Deleted Account&rdquo; after anonymization). Financial transactions and immutable audit records are retained.
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="confirm-delete-email">
                  Type <span className="font-mono font-semibold">{profile.email}</span> to confirm
                </Label>
                <Input
                  id="confirm-delete-email"
                  type="email"
                  autoComplete="off"
                  required
                  value={confirmEmail}
                  onChange={(e) => setConfirmEmail(e.target.value)}
                  placeholder={profile.email}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="delete-reason">
                  Reason (optional, min 5 characters if provided)
                </Label>
                <textarea
                  id="delete-reason"
                  rows={2}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Tell us why you're leaving (optional)"
                  className="w-full rounded-lg border border-[#E7E5E4] bg-white px-3 py-2 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#047857] focus:outline-none focus:ring-2 focus:ring-[#047857]/20"
                />
              </div>

              <label className="flex items-start gap-2.5 text-sm text-[#1C1917]">
                <input
                  type="checkbox"
                  checked={confirmChecked}
                  onChange={(e) => setConfirmChecked(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#D6D3D1] text-[#047857] focus:ring-[#047857]"
                />
                <span>
                  I understand my account will be deactivated immediately for a 30-day recovery window, followed by administrator-approved anonymization.
                </span>
              </label>

              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => setDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={!canSubmit}
                  data-testid="confirm-delete-account-btn"
                >
                  {submitting ? "Submitting..." : "Deactivate & request deletion"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
