"use client";

import * as React from "react";
import { Check, FolderGit2, Users } from "lucide-react";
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
import type { ProjectWithDetailsDTO } from "@/modules/projects/types/projects.types";

interface ProjectsWorkspaceProps {
  initialProjects: ProjectWithDetailsDTO[];
  currentUserId: string;
  isMentorOrAdmin: boolean;
}

export function ProjectsWorkspace({
  initialProjects,
  currentUserId,
  isMentorOrAdmin,
}: ProjectsWorkspaceProps) {
  const [projects, setProjects] = React.useState(initialProjects);
  const [milestoneUrls, setMilestoneUrls] = React.useState<Record<string, string>>({});
  const [feedbacks, setFeedbacks] = React.useState<Record<string, string>>({});
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function handleJoin(projectId: string) {
    setError(null);
    setMessage(null);
    const res = await fetch(`/api/v1/projects/${projectId}/join`, { method: "POST" });
    const payload = (await res.json()) as {
      success: boolean;
      error?: { message: string };
    };
    if (!res.ok || !payload.success) {
      setError(payload.error?.message ?? "Unable to join project.");
      return;
    }
    setMessage("Joined project team successfully.");
    const refresh = await fetch("/api/v1/projects");
    const refreshed = (await refresh.json()) as {
      success: boolean;
      data?: ProjectWithDetailsDTO[];
    };
    if (refreshed.success && refreshed.data) setProjects(refreshed.data);
  }

  async function handleSubmitMilestone(milestoneId: string) {
    setError(null);
    setMessage(null);
    const res = await fetch(`/api/v1/projects/milestones/${milestoneId}/submit`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ submissionUrl: milestoneUrls[milestoneId] ?? "" }),
    });
    const payload = (await res.json()) as {
      success: boolean;
      error?: { message: string };
    };
    if (!res.ok || !payload.success) {
      setError(payload.error?.message ?? "Failed to submit milestone.");
      return;
    }
    setMessage("Milestone submitted for mentor review.");
  }

  async function handleReviewMilestone(
    milestoneId: string,
    decision: "approved" | "changes_requested"
  ) {
    setError(null);
    setMessage(null);
    const res = await fetch(`/api/v1/projects/milestones/${milestoneId}/review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        decision,
        feedback: feedbacks[milestoneId] ?? "Reviewed",
      }),
    });
    const payload = (await res.json()) as {
      success: boolean;
      error?: { message: string };
    };
    if (!res.ok || !payload.success) {
      setError(payload.error?.message ?? "Review failed.");
      return;
    }
    setMessage(`Milestone marked as ${decision}.`);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Collaborative Projects</h1>
        <p className="text-sm text-slate-600">
          Join real-world engineering teams, submit milestone deliverables, and receive mentor reviews.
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

      {projects.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500">
            No active projects available right now.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {projects.map((p) => {
            const isMember = p.members.some((m) => m.studentId === currentUserId);
            return (
              <Card key={p.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <FolderGit2 className="h-5 w-5 text-slate-700" />
                      {p.title}
                    </CardTitle>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{p.domain}</Badge>
                      <Badge variant="outline">
                        <Users className="mr-1 h-3 w-3" />
                        {p.members.length}/{p.maxTeamSize}
                      </Badge>
                    </div>
                  </div>
                  <CardDescription>{p.description}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {!isMember && p.members.length < p.maxTeamSize && (
                    <Button size="sm" onClick={() => handleJoin(p.id)}>
                      Join Project Team
                    </Button>
                  )}
                  {p.milestones.map((ms) => (
                    <div key={ms.id} className="space-y-2 rounded border bg-slate-50 p-3 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">{ms.title}</span>
                        <Badge variant="outline">{ms.status}</Badge>
                      </div>
                      <p className="text-xs text-slate-600">{ms.description}</p>
                      {isMember && (
                        <div className="flex gap-2">
                          <Input
                            placeholder="https://github.com/..."
                            value={milestoneUrls[ms.id] ?? ms.submissionUrl ?? ""}
                            onChange={(e) =>
                              setMilestoneUrls((prev) => ({
                                ...prev,
                                [ms.id]: e.target.value,
                              }))
                            }
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleSubmitMilestone(ms.id)}
                          >
                            Submit URL
                          </Button>
                        </div>
                      )}
                      {isMentorOrAdmin && (
                        <div className="flex flex-wrap gap-2">
                          <Input
                            className="max-w-sm"
                            placeholder="Mentor feedback..."
                            value={feedbacks[ms.id] ?? ""}
                            onChange={(e) =>
                              setFeedbacks((prev) => ({
                                ...prev,
                                [ms.id]: e.target.value,
                              }))
                            }
                          />
                          <Button
                            size="sm"
                            onClick={() => handleReviewMilestone(ms.id, "approved")}
                          >
                            <Check className="h-4 w-4" />
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() =>
                              handleReviewMilestone(ms.id, "changes_requested")
                            }
                          >
                            Request Changes
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
