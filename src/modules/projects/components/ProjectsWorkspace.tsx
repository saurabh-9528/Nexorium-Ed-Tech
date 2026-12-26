"use client";

import * as React from "react";
import { Check, FolderGit2, Plus, Users } from "lucide-react";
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
  ProjectDifficulty,
  ProjectWithDetailsDTO,
} from "@/modules/projects/types/projects.types";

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
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  // Create project form state (BUG-040)
  const [projTitle, setProjTitle] = React.useState("");
  const [projDomain, setProjDomain] = React.useState("");
  const [projDesc, setProjDesc] = React.useState("");
  const [projDifficulty, setProjDifficulty] =
    React.useState<ProjectDifficulty>("intermediate");
  const [projMaxSize, setProjMaxSize] = React.useState("4");

  // Create milestone form state per project (BUG-040)
  const [msTitle, setMsTitle] = React.useState<Record<string, string>>({});
  const [msDesc, setMsDesc] = React.useState<Record<string, string>>({});

  async function refreshProjects() {
    try {
      const refresh = await fetch("/api/v1/projects");
      const refreshed = (await refresh.json().catch(() => null)) as {
        success?: boolean;
        data?: ProjectWithDetailsDTO[];
        error?: { message?: string };
      } | null;
      if (refresh.ok && refreshed?.success && refreshed.data) {
        setProjects(refreshed.data);
      } else {
        setError(refreshed?.error?.message ?? "Could not refresh project list.");
      }
    } catch {
      setError("Network error while refreshing projects.");
    }
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    if (busyKey) return;
    setError(null);
    setMessage(null);
    setBusyKey("create-project");
    try {
      const res = await fetch("/api/v1/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: projTitle.trim(),
          domain: projDomain.trim(),
          description: projDesc.trim(),
          difficulty: projDifficulty,
          maxTeamSize: Number(projMaxSize),
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
      } | null;
      if (!res.ok || !payload?.success) {
        setError(payload?.error?.message ?? "Unable to create project.");
        return;
      }
      setProjTitle("");
      setProjDomain("");
      setProjDesc("");
      setProjMaxSize("4");
      setMessage("Project created successfully.");
      await refreshProjects();
    } catch {
      setError("Network error while creating project. Your input is preserved.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateMilestone(e: React.FormEvent, projectId: string) {
    e.preventDefault();
    if (busyKey) return;
    setError(null);
    setMessage(null);
    const title = (msTitle[projectId] ?? "").trim();
    const description = (msDesc[projectId] ?? "").trim();
    if (title.length < 3 || description.length < 3) {
      setError("Milestone title and description are required (at least 3 characters).");
      return;
    }
    setBusyKey(`ms-${projectId}`);
    try {
      const res = await fetch(`/api/v1/projects/${projectId}/milestones`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, description }),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
      } | null;
      if (!res.ok || !payload?.success) {
        setError(payload?.error?.message ?? "Unable to add milestone.");
        return;
      }
      setMsTitle((prev) => ({ ...prev, [projectId]: "" }));
      setMsDesc((prev) => ({ ...prev, [projectId]: "" }));
      setMessage("Milestone added.");
      await refreshProjects();
    } catch {
      setError("Network error while creating milestone.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleJoin(projectId: string) {
    if (busyKey) return;
    setError(null);
    setMessage(null);
    setBusyKey(`join-${projectId}`);
    try {
      const res = await fetch(`/api/v1/projects/${projectId}/join`, { method: "POST" });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
      } | null;
      if (!res.ok || !payload?.success) {
        setError(payload?.error?.message ?? "Unable to join project.");
        return;
      }
      setMessage("Joined project team successfully.");
      await refreshProjects();
    } catch {
      setError("Network error while joining project.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSubmitMilestone(milestoneId: string) {
    if (busyKey) return;
    setError(null);
    setMessage(null);
    setBusyKey(`submit-${milestoneId}`);
    try {
      const res = await fetch(`/api/v1/projects/milestones/${milestoneId}/submit`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submissionUrl: milestoneUrls[milestoneId] ?? "" }),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
      } | null;
      if (!res.ok || !payload?.success) {
        setError(payload?.error?.message ?? "Failed to submit milestone.");
        return;
      }
      setMessage("Milestone submitted for mentor review.");
      await refreshProjects();
    } catch {
      setError("Network error while submitting milestone.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleReviewMilestone(
    milestoneId: string,
    decision: "approved" | "changes_requested"
  ) {
    if (busyKey) return;
    setError(null);
    setMessage(null);
    setBusyKey(`review-${milestoneId}`);
    try {
      const res = await fetch(`/api/v1/projects/milestones/${milestoneId}/review`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          feedback: feedbacks[milestoneId] ?? "Reviewed",
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
      } | null;
      if (!res.ok || !payload?.success) {
        setError(payload?.error?.message ?? "Review failed.");
        return;
      }
      setMessage(`Milestone marked as ${decision}.`);
      await refreshProjects();
    } catch {
      setError("Network error while reviewing milestone.");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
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

      {isMentorOrAdmin && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Create New Project</CardTitle>
            <CardDescription>
              Open a collaborative project for verified student teams.
            </CardDescription>
          </CardHeader>
          <form onSubmit={handleCreateProject}>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="proj-title">Title</Label>
                <Input
                  id="proj-title"
                  value={projTitle}
                  onChange={(e) => setProjTitle(e.target.value)}
                  required
                  placeholder="Smart Grid Telemetry API"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="proj-domain">Domain</Label>
                <Input
                  id="proj-domain"
                  value={projDomain}
                  onChange={(e) => setProjDomain(e.target.value)}
                  required
                  placeholder="Cloud / IoT / AI"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="proj-desc">Description</Label>
                <Input
                  id="proj-desc"
                  value={projDesc}
                  onChange={(e) => setProjDesc(e.target.value)}
                  required
                  placeholder="Project scope, goals, and deliverables..."
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="proj-difficulty">Difficulty</Label>
                <select
                  id="proj-difficulty"
                  value={projDifficulty}
                  onChange={(e) => setProjDifficulty(e.target.value as ProjectDifficulty)}
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
                >
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="proj-max-size">Max Team Size</Label>
                <Input
                  id="proj-max-size"
                  type="number"
                  min={1}
                  max={10}
                  value={projMaxSize}
                  onChange={(e) => setProjMaxSize(e.target.value)}
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <Button type="submit" disabled={busyKey === "create-project"}>
                  <Plus className="h-4 w-4" />
                  {busyKey === "create-project" ? "Creating…" : "Create Project"}
                </Button>
              </div>
            </CardContent>
          </form>
        </Card>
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
            const canManageThisProject =
              isMentorOrAdmin && (p.mentorId === currentUserId || p.createdBy === currentUserId);
            return (
              <Card key={p.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <FolderGit2 className="h-5 w-5 text-slate-700" />
                      {p.title}
                    </CardTitle>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">{p.domain}</Badge>
                      <Badge variant="outline">{p.status}</Badge>
                      <Badge variant="outline">
                        <Users className="mr-1 h-3 w-3" />
                        {p.members.length}/{p.maxTeamSize}
                      </Badge>
                    </div>
                  </div>
                  <CardDescription>{p.description}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {!isMember && p.status === "open" && p.members.length < p.maxTeamSize && (
                    <Button
                      size="sm"
                      disabled={busyKey === `join-${p.id}`}
                      onClick={() => void handleJoin(p.id)}
                    >
                      {busyKey === `join-${p.id}` ? "Joining…" : "Join Project Team"}
                    </Button>
                  )}

                  {canManageThisProject && (
                    <form
                      onSubmit={(e) => void handleCreateMilestone(e, p.id)}
                      className="grid gap-2 rounded border border-dashed bg-slate-50 p-3 sm:grid-cols-3"
                    >
                      <Input
                        placeholder="New milestone title"
                        aria-label="New milestone title"
                        value={msTitle[p.id] ?? ""}
                        onChange={(e) =>
                          setMsTitle((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        required
                      />
                      <Input
                        placeholder="Milestone description"
                        aria-label="Milestone description"
                        value={msDesc[p.id] ?? ""}
                        onChange={(e) =>
                          setMsDesc((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        required
                      />
                      <Button
                        type="submit"
                        size="sm"
                        disabled={busyKey === `ms-${p.id}`}
                      >
                        <Plus className="h-4 w-4" />
                        Add Milestone
                      </Button>
                    </form>
                  )}

                  {p.milestones.map((ms) => (
                    <div key={ms.id} className="space-y-2 rounded border bg-slate-50 p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{ms.title}</span>
                        <Badge variant="outline">{ms.status}</Badge>
                      </div>
                      <p className="text-xs text-slate-600">{ms.description}</p>
                      {ms.mentorFeedback && (
                        <p className="text-xs text-slate-700">
                          <strong>Feedback:</strong> {ms.mentorFeedback}
                        </p>
                      )}
                      {isMember && (
                        <div className="flex flex-wrap gap-2">
                          <Input
                            className="flex-1"
                            placeholder="https://github.com/..."
                            aria-label="Milestone submission URL"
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
                            disabled={busyKey === `submit-${ms.id}`}
                            onClick={() => void handleSubmitMilestone(ms.id)}
                          >
                            Submit URL
                          </Button>
                        </div>
                      )}
                      {canManageThisProject && (
                        <div className="flex flex-wrap gap-2">
                          <Input
                            className="max-w-sm"
                            placeholder="Mentor feedback..."
                            aria-label="Mentor feedback"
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
                            disabled={busyKey === `review-${ms.id}`}
                            onClick={() => void handleReviewMilestone(ms.id, "approved")}
                          >
                            <Check className="h-4 w-4" />
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busyKey === `review-${ms.id}`}
                            onClick={() =>
                              void handleReviewMilestone(ms.id, "changes_requested")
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
