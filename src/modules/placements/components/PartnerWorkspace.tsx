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
  LocationMode,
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
  const [locationMode, setLocationMode] = React.useState<LocationMode>("remote");
  const [location, setLocation] = React.useState("");
  const [allowedDegreesText, setAllowedDegreesText] = React.useState("");
  const [minAcademicYear, setMinAcademicYear] = React.useState("1");
  const [stipendOrCtcText, setStipendOrCtcText] = React.useState("");
  const [deadline, setDeadline] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function handlePost(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const endpoint =
        type === "internship" ? "/api/v1/internships" : "/api/v1/placements";
      const allowedDegrees = allowedDegreesText
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean);

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationName: organizationName.trim(),
          title: title.trim(),
          description: description.trim(),
          locationMode,
          ...(locationMode !== "remote" && location.trim()
            ? { location: location.trim() }
            : {}),
          allowedDegrees,
          minAcademicYear: Number(minAcademicYear),
          stipendOrCtcText: stipendOrCtcText.trim(),
          applicationDeadline: new Date(deadline).toISOString(),
          status: "open",
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: OpportunityDTO;
        error?: { message?: string };
      } | null;
      if (!res.ok || !payload?.success || !payload.data) {
        setError(payload?.error?.message ?? "Failed to post opportunity.");
        return;
      }
      setOpportunities((prev) => [payload.data!, ...prev]);
      setTitle("");
      setDescription("");
      setLocation("");
      setAllowedDegreesText("");
      setMinAcademicYear("1");
      setMessage(`Posted "${payload.data.title}".`);
    } catch {
      setError("Network error while posting opportunity. Your input is preserved.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadApplicants(oppId: string) {
    setError(null);
    setSelectedOppId(oppId);
    try {
      const res = await fetch(`/api/v1/partner/opportunities/${oppId}/applications`);
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: OpportunityApplicationDTO[];
        error?: { message?: string };
      } | null;
      if (!res.ok || !payload?.success || !payload.data) {
        setApplications([]);
        setError(payload?.error?.message ?? "Unable to load applicants.");
        return;
      }
      setApplications(payload.data);
    } catch {
      setApplications([]);
      setError("Network error while loading applicants.");
    }
  }

  async function handleViewResume(appId: string) {
    setError(null);
    try {
      const res = await fetch(`/api/v1/partner/applications/${appId}/resume-url`);
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: { signedUrl: string };
        error?: { message?: string };
      } | null;
      if (res.ok && payload?.success && payload.data) {
        window.open(payload.data.signedUrl, "_blank", "noopener,noreferrer");
      } else {
        setError(payload?.error?.message ?? "Unable to open resume.");
      }
    } catch {
      setError("Network error while opening resume.");
    }
  }

  async function handleUpdateStatus(
    appId: string,
    status: "shortlisted" | "interviewing" | "offered" | "rejected"
  ) {
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/partner/applications/${appId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
      } | null;
      if (!res.ok || !payload?.success) {
        setError(payload?.error?.message ?? "Failed to update application status.");
        return;
      }
      setApplications((prev) =>
        prev.map((a) => (a.id === appId ? { ...a, status } : a))
      );
      setMessage(`Applicant updated to "${status}".`);
    } catch {
      setError("Network error while updating applicant status.");
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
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
              <Label htmlFor="opp-type">Type</Label>
              <select
                id="opp-type"
                value={type}
                onChange={(e) => setType(e.target.value as "internship" | "placement")}
                className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="internship">Internship</option>
                <option value="placement">Placement</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="opp-org">Organization Name</Label>
              <Input
                id="opp-org"
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="opp-title">Role Title</Label>
              <Input
                id="opp-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="opp-comp">Stipend / CTC</Label>
              <Input
                id="opp-comp"
                value={stipendOrCtcText}
                onChange={(e) => setStipendOrCtcText(e.target.value)}
                placeholder="₹25,000/month or ₹12 LPA"
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="opp-location-mode">Location Mode</Label>
              <select
                id="opp-location-mode"
                value={locationMode}
                onChange={(e) => setLocationMode(e.target.value as LocationMode)}
                className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="remote">Remote</option>
                <option value="hybrid">Hybrid</option>
                <option value="onsite">Onsite</option>
              </select>
            </div>
            {locationMode !== "remote" && (
              <div className="space-y-1">
                <Label htmlFor="opp-location">Office Location</Label>
                <Input
                  id="opp-location"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Bengaluru, Karnataka"
                  required
                />
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="opp-degrees">Allowed Degrees (comma-separated, optional)</Label>
              <Input
                id="opp-degrees"
                value={allowedDegreesText}
                onChange={(e) => setAllowedDegreesText(e.target.value)}
                placeholder="B.Tech, BCA, MCA"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="opp-min-year">Minimum Academic Year</Label>
              <Input
                id="opp-min-year"
                type="number"
                min={1}
                max={6}
                value={minAcademicYear}
                onChange={(e) => setMinAcademicYear(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="opp-desc">Description</Label>
              <Input
                id="opp-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="opp-deadline">Application Deadline</Label>
              <Input
                id="opp-deadline"
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                required
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={busy}>
                <Plus className="h-4 w-4" />
                {busy ? "Publishing…" : "Publish Opportunity"}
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">{opp.title}</CardTitle>
                <div className="flex gap-2">
                  <Badge variant="outline">{opp.locationMode}</Badge>
                  <Badge variant="secondary">{opp.opportunityType}</Badge>
                </div>
              </div>
              <CardDescription>{opp.organizationName}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleLoadApplicants(opp.id)}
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
                        <div className="flex flex-wrap gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleViewResume(app.id)}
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
                              onClick={() => void handleUpdateStatus(app.id, st)}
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
