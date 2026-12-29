"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Mail, RotateCcw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/shared/components/ui/alert";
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

function classifyRecoveryError(message: string): {
  title: string;
  body: string;
  variant: "destructive" | "warning";
} {
  const lower = message.toLowerCase();
  if (lower.includes("suspend") || lower.includes("suspension")) {
    return {
      title: "Administrative restriction active",
      body: "This account is under an independent administrative suspension and cannot be restored through self-service recovery. Please contact support.",
      variant: "warning",
    };
  }
  if (lower.includes("already") || lower.includes("used") || lower.includes("consumed")) {
    return {
      title: "Recovery link already used",
      body: "This recovery link has already been consumed. If you still need to restore your account, request a new link below.",
      variant: "warning",
    };
  }
  if (lower.includes("expir") || lower.includes("deadline") || lower.includes("window")) {
    return {
      title: "Recovery link or window expired",
      body: "This recovery link or the 30-day recovery window has expired. Request a new link if your deadline has not passed.",
      variant: "destructive",
    };
  }
  return {
    title: "Invalid recovery link",
    body: message || "Unable to verify this recovery token. Request a new recovery link below.",
    variant: "destructive",
  };
}

export function RecoverAccountCard({ token }: { token: string }) {
  const hasToken = Boolean(token && token.trim().length > 0);

  // Token confirmation state (NEVER auto-consumed on page load)
  const [restoring, setRestoring] = React.useState(false);
  const [restoreError, setRestoreError] = React.useState<{
    title: string;
    body: string;
    variant: "destructive" | "warning";
  } | null>(null);
  const [restored, setRestored] = React.useState(false);

  // Recovery email request state
  const [email, setEmail] = React.useState("");
  const [requesting, setRequesting] = React.useState(false);
  const [requestError, setRequestError] = React.useState<string | null>(null);
  const [emailSent, setEmailSent] = React.useState(false);

  async function handleRestore() {
    if (!hasToken || restoring) return;
    setRestoreError(null);
    setRestoring(true);
    try {
      const res = await fetch("/api/v1/account/deletion/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.trim() }),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
      } | null;

      if (!res.ok || !payload?.success) {
        setRestoreError(
          classifyRecoveryError(payload?.error?.message ?? "Unable to recover account.")
        );
        return;
      }

      setRestored(true);
    } catch {
      setRestoreError({
        title: "Network error",
        body: "Unable to reach the server. Please try again.",
        variant: "destructive",
      });
    } finally {
      setRestoring(false);
    }
  }

  async function handleRequestEmail(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (requesting) return;
    setRequestError(null);
    setRequesting(true);

    try {
      const res = await fetch("/api/v1/account/deletion/recovery-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
      } | null;

      if (!res.ok || !payload?.success) {
        setRequestError(
          payload?.error?.message ?? "Unable to process recovery request."
        );
        return;
      }

      // Enumeration-safe confirmation
      setEmailSent(true);
    } catch {
      setRequestError("Network error. Please try again.");
    } finally {
      setRequesting(false);
    }
  }

  // Mode A: Recovery token verification & explicit Restore button
  if (hasToken) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle as="h1">Recover your account</CardTitle>
          <CardDescription>
            Confirm restoration to cancel your pending deletion request. Your recovery link will only be used when you click Restore account.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {restoreError && (
            <Alert variant={restoreError.variant}>
              <AlertTitle>{restoreError.title}</AlertTitle>
              <AlertDescription>{restoreError.body}</AlertDescription>
            </Alert>
          )}
          {restored ? (
            <Alert variant="success">
              <AlertTitle>Account restored</AlertTitle>
              <AlertDescription>
                Your deletion request has been cancelled and your account is active again. A fresh sign-in is required to access your dashboard.
              </AlertDescription>
            </Alert>
          ) : (
            <p className="text-sm text-[#57534E]">
              Previous sessions remain revoked for security. Once restored, sign in with your password to continue.
            </p>
          )}
        </CardContent>
        <CardFooter className="flex flex-col gap-3">
          {!restored ? (
            <>
              <Button
                type="button"
                className="w-full"
                disabled={restoring}
                onClick={handleRestore}
                data-testid="restore-account-btn"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                {restoring ? "Restoring..." : "Restore account"}
              </Button>
              {restoreError && (
                <Link
                  href="/recover-account"
                  className={buttonVariants({ variant: "outline", className: "w-full" })}
                >
                  Request a new recovery link
                </Link>
              )}
            </>
          ) : (
            <Link href="/login" className={buttonVariants({ className: "w-full" })}>
              Continue to sign in
            </Link>
          )}
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs text-[#57534E] underline hover:text-[#047857]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to sign in
          </Link>
        </CardFooter>
      </Card>
    );
  }

  // Mode B: Request recovery email form (enumeration-safe)
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle as="h1">Recover a deactivated account</CardTitle>
        <CardDescription>
          Enter your email address to receive a single-use recovery link if your account is within its 30-day recovery window.
        </CardDescription>
      </CardHeader>
      {emailSent ? (
        <>
          <CardContent className="space-y-4">
            <Alert variant="success">
              <AlertTitle>Check your inbox</AlertTitle>
              <AlertDescription>
                If a deactivated account eligible for recovery matches that email address, we have sent a single-use recovery link. It expires shortly and will not automatically restore your account until you confirm.
              </AlertDescription>
            </Alert>
          </CardContent>
          <CardFooter className="flex flex-col gap-3">
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => {
                setEmailSent(false);
                setEmail("");
              }}
            >
              Send to a different email
            </Button>
            <Link
              href="/login"
              className={buttonVariants({ className: "w-full" })}
            >
              Return to sign in
            </Link>
          </CardFooter>
        </>
      ) : (
        <form onSubmit={handleRequestEmail}>
          <CardContent className="space-y-4">
            {requestError && (
              <Alert variant="destructive">
                <AlertDescription>{requestError}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="recovery-email">Email address</Label>
              <Input
                id="recovery-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@college.edu.in"
              />
            </div>
          </CardContent>
          <CardFooter className="flex flex-col gap-3">
            <Button
              type="submit"
              className="w-full"
              disabled={requesting || !email.trim()}
              data-testid="request-recovery-email-btn"
            >
              <Mail className="h-4 w-4" aria-hidden="true" />
              {requesting ? "Sending..." : "Send recovery link"}
            </Button>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 text-xs text-[#57534E] underline hover:text-[#047857]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to sign in
            </Link>
          </CardFooter>
        </form>
      )}
    </Card>
  );
}
