"use client";

import * as React from "react";
import { Check, ExternalLink, X } from "lucide-react";
import { Alert, AlertDescription } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { Input } from "@/shared/components/ui/input";
import type { CollegeAdditionRequestDTO } from "@/modules/colleges/types/colleges.types";
import type { StudentProfileDTO } from "@/modules/students/types/students.types";

interface AdminVerificationsWorkspaceProps {
  canReviewColleges: boolean;
  initialStudentQueue: StudentProfileDTO[];
  initialCollegeRequests: CollegeAdditionRequestDTO[];
}

export function AdminVerificationsWorkspace({
  canReviewColleges,
  initialStudentQueue,
  initialCollegeRequests,
}: AdminVerificationsWorkspaceProps) {
  const [tab, setTab] = React.useState<"students" | "colleges">("students");
  const [students, setStudents] = React.useState(initialStudentQueue);
  const [collegeReqs, setCollegeReqs] = React.useState(initialCollegeRequests);
  const [rejectionReasons, setRejectionReasons] = React.useState<Record<string, string>>(
    {}
  );
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function handleViewDoc(userId: string) {
    setError(null);
    const res = await fetch(`/api/v1/admin/students/${userId}/verification-doc-url`);
    const payload = (await res.json()) as {
      success: boolean;
      data?: { signedUrl: string };
      error?: { message: string };
    };
    if (res.ok && payload.success && payload.data) {
      window.open(payload.data.signedUrl, "_blank", "noopener,noreferrer");
    } else {
      setError(payload.error?.message ?? "Unable to open document.");
    }
  }

  async function handleStudentDecision(
    userId: string,
    decision: "verified" | "rejected"
  ) {
    setError(null);
    setMessage(null);
    const reason = rejectionReasons[userId] ?? "";
    const res = await fetch(`/api/v1/admin/students/${userId}/verify`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        decision,
        ...(decision === "rejected" ? { rejectionReason: reason } : {}),
      }),
    });
    const payload = (await res.json()) as {
      success: boolean;
      error?: { message: string };
    };
    if (!res.ok || !payload.success) {
      setError(payload.error?.message ?? "Action failed.");
      return;
    }
    setStudents((prev) => prev.filter((s) => s.userId !== userId));
    setMessage(`Student verification marked as ${decision}.`);
  }

  async function handleCollegeDecision(
    requestId: string,
    decision: "approved" | "rejected"
  ) {
    setError(null);
    setMessage(null);
    const notes = rejectionReasons[requestId] ?? "";
    const res = await fetch(`/api/v1/admin/colleges/requests/${requestId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        decision,
        reviewerNotes: notes || undefined,
      }),
    });
    const payload = (await res.json()) as {
      success: boolean;
      error?: { message: string };
    };
    if (!res.ok || !payload.success) {
      setError(payload.error?.message ?? "Action failed.");
      return;
    }
    setCollegeReqs((prev) => prev.filter((r) => r.id !== requestId));
    setMessage(`College addition request ${decision}.`);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Verification Review Workspace
        </h1>
        <p className="text-sm text-slate-600">
          Review pending student ID proofs and unlisted college addition requests.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          variant={tab === "students" ? "default" : "outline"}
          onClick={() => setTab("students")}
        >
          Pending Student Verifications ({students.length})
        </Button>
        {canReviewColleges && (
          <Button
            variant={tab === "colleges" ? "default" : "outline"}
            onClick={() => setTab("colleges")}
          >
            Unlisted College Requests ({collegeReqs.length})
          </Button>
        )}
      </div>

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

      {tab === "students" && (
        <div className="space-y-4">
          {students.length === 0 && (
            <Card>
              <CardContent className="py-8 text-center text-sm text-slate-500">
                No pending student verifications in your queue.
              </CardContent>
            </Card>
          )}
          {students.map((s) => (
            <Card key={s.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-base">{s.collegeNameSnapshot}</CardTitle>
                  <Badge variant="warning">{s.registrationCategory}</Badge>
                </div>
                <CardDescription>
                  {s.degree} • {s.course} ({s.department}) • Roll: {s.rollNumber}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  {s.idProofStoragePath && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleViewDoc(s.userId)}
                    >
                      <ExternalLink className="h-4 w-4" />
                      View ID Proof
                    </Button>
                  )}
                  <Button
                    size="sm"
                    onClick={() => handleStudentDecision(s.userId, "verified")}
                  >
                    <Check className="h-4 w-4" />
                    Approve
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Input
                    placeholder="Rejection reason (required if rejecting)..."
                    value={rejectionReasons[s.userId] ?? ""}
                    onChange={(e) =>
                      setRejectionReasons((prev) => ({
                        ...prev,
                        [s.userId]: e.target.value,
                      }))
                    }
                  />
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => handleStudentDecision(s.userId, "rejected")}
                  >
                    <X className="h-4 w-4" />
                    Reject
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {tab === "colleges" && canReviewColleges && (
        <div className="space-y-4">
          {collegeReqs.length === 0 && (
            <Card>
              <CardContent className="py-8 text-center text-sm text-slate-500">
                No pending unlisted college requests.
              </CardContent>
            </Card>
          )}
          {collegeReqs.map((r) => (
            <Card key={r.id}>
              <CardHeader>
                <CardTitle className="text-base">{r.proposedName}</CardTitle>
                <CardDescription>
                  {r.universityName} — {r.district}, {r.state}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-2">
                <Input
                  className="max-w-sm"
                  placeholder="Reviewer notes / rejection reason..."
                  value={rejectionReasons[r.id] ?? ""}
                  onChange={(e) =>
                    setRejectionReasons((prev) => ({ ...prev, [r.id]: e.target.value }))
                  }
                />
                <Button
                  size="sm"
                  onClick={() => handleCollegeDecision(r.id, "approved")}
                >
                  Approve &amp; Add College
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => handleCollegeDecision(r.id, "rejected")}
                >
                  Reject
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
