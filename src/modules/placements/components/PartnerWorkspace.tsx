"use client";

import * as React from "react";
import { Plus } from "lucide-react";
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
import { Label } from "@/shared/components/ui/label";
import type {
  OpportunityApplicationDTO,
  OpportunityDTO,
} from "@/modules/internships/types/internships.types";

export function PartnerWorkspace({
  initialOpportunities,
}: {
  initialOpportunities: OpportunityDTO[];
}) {
  const [opportunities, setOpportunities] = React.useState(initialOpportunities);
  const [selectedOppId, setSelectedOppId] = React.useState<string | null>(null);
  const [applications, setApplications] = React.useState<OpportunityApplicationDTO[]>([]);
  const [type, setType] = React.useState<"internship" | "placement">("internship");
  const [organizationName, setOrganizationName] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [stipendOrCtcText, setStipendOrCtcText] = React.useState("");
  const [deadline, setDeadline] = React.useState("");
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function handlePost(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const endpoint =
      type === "internship" ? "/api/v1/internships" : "/api/v1/placements";
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        organizationName,
        title,
        description,
        locationMode: "remote",
        stipendOrCtcText,
        applicationDeadline: new Date(deadline).toISOString(),
        status: "open",
      }),
    });
    const payload = (await res.json()) as {
      success: boolean;
      data?: OpportunityDTO;
      error?: { message: string };
    };
    if (!res.ok || !payload.success || !payload.data) {
      setError(payload.error?.message ?? "Failed to post opportunity.");
      return;
    }
    setOpportunities((prev) => [payload.data!, ...prev]);
    setTitle("");
    setDescription("");
    setMessage(`Posted "${payload.data.title}".`);
  }

  async function handleLoadApplicants(oppId: string) {
    setSelectedOppId(oppId);
    const res = await fetch(`/api/v1/partner/opportunities/${oppId}/applications`);
    const payload = (await res.json()) as {
      success: boolean;
      data?: OpportunityApplicationDTO[];
    };
    if (res.ok && payload.success && payload.data) {
      setApplications(payload.data);
    }
  }

  async function handleViewResume(appId: string) {
    setError(null);
    const res = await fetch(`/api/v1/partner/applications/${appId}/resume-url`);
    const payload = (await res.json()) as {
      success: boolean;
      data?: { signedUrl: string };
      error?: { message: string };
    };
    if (res.ok && payload.success && payload.data) {
      window.open(payload.data.signedUrl, "_blank", "noopener,noreferrer");
    } else {
      setError(payload.error?.message ?? "Unable to open resume.");
    }
  }

  async function handleUpdateStatus(
    appId: string,
    status: "shortlisted" | "interviewing" | "offered" | "rejected"
  ) {
    const res = await fetch(`/api/v1/partner/applications/${appId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      setApplications((prev) =>
        prev.map((a) => (a.id === appId ? { ...a, status } : a))
      );
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Employer Partner Portal</h1>
        <p className="text-sm text-slate-600">
          Publish verified internships and placement drives, and manage applicants.
        </p>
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

      <Card>
        <CardHeader>
          <CardTitle>Post New Opportunity</CardTitle>
        </CardHeader>
        <form onSubmit={handlePost}>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Type</Label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as "internship" | "placement")}
                className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="internship">Internship</option>
                <option value="placement">Placement</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>Organization Name</Label>
              <Input
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label>Role Title</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>
            <div className="space-y-1">
              <Label>Stipend / CTC</Label>
              <Input
                value={stipendOrCtcText}
                onChange={(e) => setStipendOrCtcText(e.target.value)}
                placeholder="₹25,000/month or ₹12 LPA"
                required
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>Description</Label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label>Application Deadline</Label>
              <Input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                required
              />
            </div>
            <div className="flex items-end">
              <Button type="submit">
                <Plus className="h-4 w-4" />
                Publish Opportunity
              </Button>
            </div>
          </CardContent>
        </form>
      </Card>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">Your Postings</h2>
        {opportunities.map((opp) => (
          <Card key={opp.id}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">{opp.title}</CardTitle>
                <Badge variant="secondary">{opp.opportunityType}</Badge>
              </div>
              <CardDescription>{opp.organizationName}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleLoadApplicants(opp.id)}
              >
                View Applicants
              </Button>
              {selectedOppId === opp.id && (
                <div className="space-y-2 border-t pt-3">
                  {applications.length === 0 ? (
                    <p className="text-xs text-slate-500">No applications yet.</p>
                  ) : (
                    applications.map((app) => (
                      <div
                        key={app.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-xs"
                      >
                        <span className="font-mono">{app.studentId}</span>
                        <Badge variant="outline">{app.status}</Badge>
                        <div className="flex gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleViewResume(app.id)}
                          >
                            View Resume
                          </Button>
                          {(
                            [
                              "shortlisted",
                              "interviewing",
                              "offered",
                              "rejected",
                            ] as const
                          ).map((st) => (
                            <Button
                              key={st}
                              size="sm"
                              variant="outline"
                              onClick={() => handleUpdateStatus(app.id, st)}
                            >
                              {st}
                            </Button>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
