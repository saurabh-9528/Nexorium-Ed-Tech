"use client";

import * as React from "react";
import { Briefcase, FileUp } from "lucide-react";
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
import type {
  OpportunityApplicationDTO,
  OpportunityType,
  OpportunityWithEligibilityDTO,
} from "@/modules/internships/types/internships.types";

interface OpportunitiesBoardProps {
  title: string;
  subtitle: string;
  opportunityType: OpportunityType;
  initialOpportunities: OpportunityWithEligibilityDTO[];
  initialApplications: OpportunityApplicationDTO[];
}

export function OpportunitiesBoard({
  title,
  subtitle,
  opportunityType,
  initialOpportunities,
  initialApplications,
}: OpportunitiesBoardProps) {
  const [applications, setApplications] = React.useState(initialApplications);
  const [resumes, setResumes] = React.useState<Record<string, File | null>>({});
  const [coverNotes, setCoverNotes] = React.useState<Record<string, string>>({});
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function handleApply(opportunityId: string) {
    setError(null);
    setMessage(null);
    const resume = resumes[opportunityId];
    if (!resume) {
      setError("Select a PDF resume before applying.");
      return;
    }

    const formData = new FormData();
    formData.append("resume", resume);
    const note = coverNotes[opportunityId] ?? "";
    if (note.trim()) formData.append("coverNote", note.trim());

    const endpoint =
      opportunityType === "internship"
        ? `/api/v1/internships/${opportunityId}/apply`
        : `/api/v1/placements/${opportunityId}/apply`;

    const res = await fetch(endpoint, { method: "POST", body: formData });
    const payload = (await res.json()) as {
      success: boolean;
      data?: OpportunityApplicationDTO;
      error?: { message: string };
    };
    if (!res.ok || !payload.success || !payload.data) {
      setError(payload.error?.message ?? "Application failed.");
      return;
    }

    setApplications((prev) => [payload.data!, ...prev]);
    setMessage("Application submitted successfully.");
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        <p className="text-sm text-slate-600">{subtitle}</p>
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

      <div className="space-y-4">
        {initialOpportunities.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-slate-500">
              No open {opportunityType} opportunities right now.
            </CardContent>
          </Card>
        ) : (
          initialOpportunities.map((opp) => {
            const existingApp = applications.find((a) => a.opportunityId === opp.id);
            return (
              <Card key={opp.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <Briefcase className="h-5 w-5 text-slate-700" />
                      {opp.title} — {opp.organizationName}
                    </CardTitle>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{opp.locationMode}</Badge>
                      <Badge variant="outline">{opp.stipendOrCtcText}</Badge>
                      <Badge variant={opp.isEligible ? "success" : "destructive"}>
                        {opp.isEligible ? "Eligible" : "Ineligible"}
                      </Badge>
                    </div>
                  </div>
                  <CardDescription>
                    Deadline: {new Date(opp.applicationDeadline).toLocaleDateString("en-IN")}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-slate-700">{opp.description}</p>
                  {!opp.isEligible && opp.ineligibilityReasons.length > 0 && (
                    <Alert variant="warning">
                      <AlertDescription>
                        {opp.ineligibilityReasons.join(" ")}
                      </AlertDescription>
                    </Alert>
                  )}
                  {existingApp ? (
                    <Badge variant="success">Applied ({existingApp.status})</Badge>
                  ) : (
                    opp.isEligible && (
                      <div className="space-y-2 rounded border bg-slate-50 p-3">
                        <Input
                          placeholder="Optional cover note..."
                          value={coverNotes[opp.id] ?? ""}
                          onChange={(e) =>
                            setCoverNotes((prev) => ({
                              ...prev,
                              [opp.id]: e.target.value,
                            }))
                          }
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            type="file"
                            accept="application/pdf"
                            onChange={(e) =>
                              setResumes((prev) => ({
                                ...prev,
                                [opp.id]: e.target.files?.[0] ?? null,
                              }))
                            }
                          />
                          <Button size="sm" onClick={() => handleApply(opp.id)}>
                            <FileUp className="h-4 w-4" />
                            Apply with PDF Resume
                          </Button>
                        </div>
                      </div>
                    )
                  )}
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
