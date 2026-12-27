"use client";

import * as React from "react";
import Link from "next/link";
import { MailCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/shared/components/ui/alert";
import { Button } from "@/shared/components/ui/button";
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

export function VerifyEmailCard({ initialEmail = "" }: { initialEmail?: string }) {
  const [email, setEmail] = React.useState(initialEmail);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  async function handleResend(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);

    try {
      const res = await fetch("/api/v1/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      const payload = (await res.json()) as {
        success: boolean;
        data?: { message: string };
        error?: { message: string };
      };

      if (!res.ok || !payload.success) {
        setError(payload.error?.message ?? "Unable to resend verification email.");
        return;
      }

      setMessage(
        payload.data?.message ??
          "If an unverified account exists, a verification link has been sent."
      );
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100">
          <MailCheck className="h-5 w-5 text-slate-900" />
        </div>
        <CardTitle as="h1">Verify your email</CardTitle>
        <CardDescription>
          Check your inbox and click the confirmation link to activate your account.
        </CardDescription>
      </CardHeader>
      <form onSubmit={handleResend}>
        <CardContent className="space-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {message && (
            <Alert variant="success">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}
          <div className="space-y-2">
            <Label htmlFor="email">Email address</Label>
            <Input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@college.edu.in"
            />
          </div>
        </CardContent>
        <CardFooter className="flex flex-col gap-3">
          <Button type="submit" variant="outline" className="w-full" disabled={loading}>
            {loading ? "Sending..." : "Resend verification email"}
          </Button>
          <Link href="/login" className="text-sm text-slate-600 underline hover:text-slate-900">
            Back to sign in
          </Link>
        </CardFooter>
      </form>
    </Card>
  );
}
