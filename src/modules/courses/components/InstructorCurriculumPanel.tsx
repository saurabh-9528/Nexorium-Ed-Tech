"use client";

import * as React from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Lock,
  Plus,
  RefreshCw,
  Video,
} from "lucide-react";
import { Alert, AlertDescription } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import type {
  CourseDetailDTO,
  CourseDTO,
  CourseModuleDTO,
  CourseStatus,
  LessonContentType,
} from "@/modules/courses/types/courses.types";

interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: { code?: string; message?: string };
}

interface InstructorCurriculumPanelProps {
  course: CourseDTO;
  onCourseUpdated?: (updated: CourseDTO) => void;
}

export function InstructorCurriculumPanel({
  course,
  onCourseUpdated,
}: InstructorCurriculumPanelProps) {
  const [modules, setModules] = React.useState<CourseModuleDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [expandedModuleIds, setExpandedModuleIds] = React.useState<Record<string, boolean>>({});
  const [publishing, setPublishing] = React.useState(false);

  // Module creation state
  const [showAddModule, setShowAddModule] = React.useState(false);
  const [moduleTitle, setModuleTitle] = React.useState("");
  const [moduleOrder, setModuleOrder] = React.useState("1");
  const [moduleError, setModuleError] = React.useState<string | null>(null);
  const [creatingModule, setCreatingModule] = React.useState(false);

  // Lesson creation state (scoped to one active module)
  const [activeLessonModuleId, setActiveLessonModuleId] = React.useState<string | null>(null);
  const [lessonTitle, setLessonTitle] = React.useState("");
  const [lessonType, setLessonType] = React.useState<LessonContentType>("video");
  const [lessonMarkdown, setLessonMarkdown] = React.useState("");
  const [lessonPlaybackId, setLessonPlaybackId] = React.useState("");
  const [lessonDuration, setLessonDuration] = React.useState("0");
  const [lessonOrder, setLessonOrder] = React.useState("1");
  const [lessonFreePreview, setLessonFreePreview] = React.useState(false);
  const [lessonError, setLessonError] = React.useState<string | null>(null);
  const [creatingLesson, setCreatingLesson] = React.useState(false);

  const requestSeqRef = React.useRef(0);

  const loadCurriculum = React.useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/v1/courses/${encodeURIComponent(course.slug)}`, {
        cache: "no-store",
      });
      const body = (await res.json().catch(() => null)) as ApiEnvelope<CourseDetailDTO> | null;
      if (seq !== requestSeqRef.current) return;
      if (!res.ok || !body?.success || !body.data) {
        setLoadError(body?.error?.message ?? "Unable to load course curriculum.");
        return;
      }
      const sortedMods = [...(body.data.modules ?? [])]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((m) => ({
          ...m,
          lessons: [...(m.lessons ?? [])].sort((a, b) => a.sortOrder - b.sortOrder),
        }));
      setModules(sortedMods);
      setExpandedModuleIds((prev) => {
        const next = { ...prev };
        for (const m of sortedMods) {
          if (next[m.id] === undefined) next[m.id] = true;
        }
        return next;
      });
    } catch {
      if (seq !== requestSeqRef.current) return;
      setLoadError("Unable to load course curriculum right now.");
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, [course.slug]);

  React.useEffect(() => {
    const seq = ++requestSeqRef.current;
    fetch(`/api/v1/courses/${encodeURIComponent(course.slug)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as ApiEnvelope<CourseDetailDTO> | null;
        if (seq !== requestSeqRef.current) return;
        if (!res.ok || !body?.success || !body.data) {
          setLoadError(body?.error?.message ?? "Unable to load course curriculum.");
          return;
        }
        setLoadError(null);
        const sortedMods = [...(body.data.modules ?? [])]
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((m) => ({
            ...m,
            lessons: [...(m.lessons ?? [])].sort((a, b) => a.sortOrder - b.sortOrder),
          }));
        setModules(sortedMods);
        setExpandedModuleIds((prev) => {
          const next = { ...prev };
          for (const m of sortedMods) {
            if (next[m.id] === undefined) next[m.id] = true;
          }
          return next;
        });
      })
      .catch(() => {
        if (seq !== requestSeqRef.current) return;
        setLoadError("Unable to load course curriculum right now.");
      })
      .finally(() => {
        if (seq === requestSeqRef.current) setLoading(false);
      });
  }, [course.slug]);

  const totalLessons = modules.reduce((sum, m) => sum + m.lessons.length, 0);

  function openAddModule() {
    const maxOrder = modules.reduce((max, m) => Math.max(max, m.sortOrder), 0);
    setModuleOrder(String(maxOrder + 1));
    setModuleError(null);
    setShowAddModule(true);
  }

  function openAddLesson(mod: CourseModuleDTO) {
    const maxOrder = mod.lessons.reduce((max, l) => Math.max(max, l.sortOrder), 0);
    setActiveLessonModuleId(mod.id);
    setLessonOrder(String(maxOrder + 1));
    setLessonError(null);
    setExpandedModuleIds((prev) => ({ ...prev, [mod.id]: true }));
  }

  async function handleToggleStatus(targetStatus: CourseStatus) {
    if (publishing) return;
    setNotice(null);
    setLoadError(null);
    setPublishing(true);
    try {
      const res = await fetch(`/api/v1/courses/${encodeURIComponent(course.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: targetStatus }),
      });
      const body = (await res.json().catch(() => null)) as ApiEnvelope<CourseDTO> | null;
      if (!res.ok || !body?.success || !body.data) {
        setLoadError(body?.error?.message ?? "Failed to update publication status.");
        return;
      }
      onCourseUpdated?.(body.data);
      setNotice(
        targetStatus === "published"
          ? `Course "${body.data.title}" is now published.`
          : `Course "${body.data.title}" moved to ${targetStatus}.`
      );
    } catch {
      setLoadError("Unable to update publication status right now.");
    } finally {
      setPublishing(false);
    }
  }

  async function handleCreateModule(e: React.FormEvent) {
    e.preventDefault();
    if (creatingModule) return;
    setModuleError(null);
    setNotice(null);

    const trimmed = moduleTitle.trim();
    const parsedOrder = Number(moduleOrder);
    if (trimmed.length < 2) {
      setModuleError("Module title must be at least 2 characters.");
      return;
    }
    if (!Number.isInteger(parsedOrder) || parsedOrder < 1) {
      setModuleError("Display order must be a positive whole number.");
      return;
    }

    setCreatingModule(true);
    try {
      const res = await fetch(
        `/api/v1/courses/${encodeURIComponent(course.id)}/modules`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: trimmed, sortOrder: parsedOrder }),
        }
      );
      const body = (await res.json().catch(() => null)) as ApiEnvelope<{
        id: string;
        title: string;
      }> | null;
      if (!res.ok || !body?.success || !body.data) {
        setModuleError(body?.error?.message ?? "Failed to create module.");
        return;
      }
      setModuleTitle("");
      setShowAddModule(false);
      setNotice(`Module "${body.data.title}" added.`);
      await loadCurriculum();
    } catch {
      setModuleError("Unable to create module right now. Your input is preserved.");
    } finally {
      setCreatingModule(false);
    }
  }

  async function handleCreateLesson(e: React.FormEvent, moduleId: string) {
    e.preventDefault();
    if (creatingLesson) return;
    setLessonError(null);
    setNotice(null);

    const trimmedTitle = lessonTitle.trim();
    const parsedOrder = Number(lessonOrder);
    const parsedDuration = Number(lessonDuration);
    const trimmedPlaybackId = lessonPlaybackId.trim();

    if (trimmedTitle.length < 2) {
      setLessonError("Lesson title must be at least 2 characters.");
      return;
    }
    if (!Number.isInteger(parsedOrder) || parsedOrder < 1) {
      setLessonError("Display order must be a positive whole number.");
      return;
    }
    if (!Number.isInteger(parsedDuration) || parsedDuration < 0) {
      setLessonError("Duration must be 0 or more seconds.");
      return;
    }
    if (lessonType === "video") {
      if (!trimmedPlaybackId) {
        setLessonError("Mux playback ID is required for video lessons.");
        return;
      }
      if (
        /^https?:\/\//i.test(trimmedPlaybackId) ||
        trimmedPlaybackId.includes("?token=") ||
        trimmedPlaybackId.includes(".m3u8")
      ) {
        setLessonError(
          "Enter the Mux playback ID only, not a URL or temporary signed token."
        );
        return;
      }
    }

    setCreatingLesson(true);
    try {
      const res = await fetch(
        `/api/v1/courses/${encodeURIComponent(course.id)}/modules/${encodeURIComponent(moduleId)}/lessons`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: trimmedTitle,
            contentType: lessonType,
            markdownContent: lessonType === "video" ? null : lessonMarkdown.trim() || null,
            muxPlaybackId: lessonType === "video" ? trimmedPlaybackId : null,
            isFreePreview: lessonFreePreview,
            durationSeconds: parsedDuration,
            sortOrder: parsedOrder,
          }),
        }
      );
      const body = (await res.json().catch(() => null)) as ApiEnvelope<{
        id: string;
        title: string;
      }> | null;
      if (!res.ok || !body?.success || !body.data) {
        setLessonError(body?.error?.message ?? "Failed to create lesson.");
        return;
      }
      setLessonTitle("");
      setLessonMarkdown("");
      setLessonPlaybackId("");
      setLessonDuration("0");
      setLessonFreePreview(false);
      setActiveLessonModuleId(null);
      setNotice(`Lesson "${body.data.title}" added.`);
      await loadCurriculum();
    } catch {
      setLessonError("Unable to create lesson right now. Your input is preserved.");
    } finally {
      setCreatingLesson(false);
    }
  }

  return (
    <div
      className="space-y-4 border-t pt-4"
      data-testid={`instructor-curriculum-${course.id}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-semibold text-slate-900 break-words">
            Curriculum · {course.title}
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="outline">
              {modules.length} {modules.length === 1 ? "module" : "modules"}
            </Badge>
            <Badge variant="outline">
              {totalLessons} {totalLessons === 1 ? "lesson" : "lessons"}
            </Badge>
            <Badge
              variant={course.status === "published" ? "success" : "secondary"}
              data-testid="course-publication-badge"
            >
              {course.status}
            </Badge>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void loadCurriculum()}
            disabled={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
          {course.status !== "published" ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={publishing}
              onClick={() => void handleToggleStatus("published")}
              data-testid="publish-course-button"
            >
              {publishing ? "Publishing…" : "Publish Course"}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={publishing}
              onClick={() => void handleToggleStatus("draft")}
              data-testid="unpublish-course-button"
            >
              {publishing ? "Updating…" : "Move to Draft"}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            onClick={openAddModule}
            data-testid="toggle-add-module-button"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Module
          </Button>
        </div>
      </div>

      <div role="status" aria-live="polite" className="space-y-2">
        {loadError && (
          <Alert variant="destructive" data-testid="curriculum-load-error">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
              <span>{loadError}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void loadCurriculum()}
              >
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {notice && (
          <Alert variant="success" data-testid="curriculum-notice">
            <CheckCircle2 className="h-4 w-4" />
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        )}
      </div>

      {showAddModule && (
        <form
          onSubmit={handleCreateModule}
          className="space-y-3 rounded-lg border bg-slate-50 p-4"
          data-testid="create-module-form"
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor={`mod-title-${course.id}`}>Module Title *</Label>
              <Input
                id={`mod-title-${course.id}`}
                value={moduleTitle}
                onChange={(e) => setModuleTitle(e.target.value)}
                placeholder="Foundations of Distributed Systems"
                data-testid="module-title-input"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`mod-order-${course.id}`}>Display Order *</Label>
              <Input
                id={`mod-order-${course.id}`}
                type="number"
                min={1}
                value={moduleOrder}
                onChange={(e) => setModuleOrder(e.target.value)}
                data-testid="module-order-input"
              />
            </div>
          </div>

          {moduleError && (
            <Alert variant="destructive" data-testid="create-module-error">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{moduleError}</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={creatingModule}
              data-testid="submit-create-module"
            >
              {creatingModule ? "Adding…" : "Save Module"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={creatingModule}
              onClick={() => setShowAddModule(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-xs text-slate-500">Loading curriculum…</p>
      ) : modules.length === 0 ? (
        <p
          className="rounded border border-dashed p-5 text-center text-xs text-slate-500"
          data-testid="empty-curriculum"
        >
          No modules yet. Add your first module to start building this course curriculum.
        </p>
      ) : (
        <div className="space-y-3">
          {modules.map((mod) => {
            const isExpanded = expandedModuleIds[mod.id] ?? true;
            return (
              <div
                key={mod.id}
                className="rounded-lg border bg-white"
                data-testid={`module-card-${mod.id}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <button
                    type="button"
                    className="flex min-w-0 items-center gap-2 text-left text-sm font-medium text-slate-900"
                    onClick={() =>
                      setExpandedModuleIds((prev) => ({
                        ...prev,
                        [mod.id]: !isExpanded,
                      }))
                    }
                    aria-expanded={isExpanded}
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                    ) : (
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                    )}
                    <span className="truncate break-words">
                      {mod.sortOrder}. {mod.title}
                    </span>
                    <Badge variant="secondary" className="shrink-0">
                      {mod.lessons.length}{" "}
                      {mod.lessons.length === 1 ? "lesson" : "lessons"}
                    </Badge>
                  </button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => openAddLesson(mod)}
                    data-testid={`add-lesson-button-${mod.id}`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Lesson
                  </Button>
                </div>

                {isExpanded && (
                  <div className="space-y-3 border-t bg-slate-50/60 p-3">
                    {activeLessonModuleId === mod.id && (
                      <form
                        onSubmit={(e) => void handleCreateLesson(e, mod.id)}
                        className="space-y-3 rounded-md border bg-white p-3"
                        data-testid="create-lesson-form"
                      >
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="space-y-1 sm:col-span-2">
                            <Label htmlFor={`les-title-${mod.id}`}>Lesson Title *</Label>
                            <Input
                              id={`les-title-${mod.id}`}
                              value={lessonTitle}
                              onChange={(e) => setLessonTitle(e.target.value)}
                              placeholder="Introduction to Idempotency"
                              data-testid="lesson-title-input"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`les-type-${mod.id}`}>Content Type *</Label>
                            <select
                              id={`les-type-${mod.id}`}
                              className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                              value={lessonType}
                              onChange={(e) =>
                                setLessonType(e.target.value as LessonContentType)
                              }
                              data-testid="lesson-type-select"
                            >
                              <option value="video">Video (Mux)</option>
                              <option value="article">Article (Markdown)</option>
                              <option value="resource">Resource (Notes / Links)</option>
                            </select>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <Label htmlFor={`les-order-${mod.id}`}>Order *</Label>
                              <Input
                                id={`les-order-${mod.id}`}
                                type="number"
                                min={1}
                                value={lessonOrder}
                                onChange={(e) => setLessonOrder(e.target.value)}
                                data-testid="lesson-order-input"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor={`les-dur-${mod.id}`}>Duration (s)</Label>
                              <Input
                                id={`les-dur-${mod.id}`}
                                type="number"
                                min={0}
                                value={lessonDuration}
                                onChange={(e) => setLessonDuration(e.target.value)}
                                data-testid="lesson-duration-input"
                              />
                            </div>
                          </div>

                          {lessonType === "video" ? (
                            <div className="space-y-1 sm:col-span-2">
                              <Label htmlFor={`les-mux-${mod.id}`}>
                                Mux Playback ID *
                              </Label>
                              <Input
                                id={`les-mux-${mod.id}`}
                                value={lessonPlaybackId}
                                onChange={(e) => setLessonPlaybackId(e.target.value)}
                                placeholder="e.g. a1b2c3d4e5f6g7h8"
                                data-testid="lesson-playback-id-input"
                              />
                              <p className="text-[11px] text-slate-500">
                                Protected playback is enforced by default. Enter the Mux
                                playback ID only—never paste signed URLs or tokens.
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-1 sm:col-span-2">
                              <Label htmlFor={`les-md-${mod.id}`}>
                                Lesson Content (Markdown)
                              </Label>
                              <textarea
                                id={`les-md-${mod.id}`}
                                rows={3}
                                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                                value={lessonMarkdown}
                                onChange={(e) => setLessonMarkdown(e.target.value)}
                                placeholder="Write lesson notes or resource links..."
                                data-testid="lesson-markdown-input"
                              />
                            </div>
                          )}

                          <div className="sm:col-span-2">
                            <label className="flex items-center gap-2 text-xs text-slate-700">
                              <input
                                type="checkbox"
                                checked={lessonFreePreview}
                                onChange={(e) => setLessonFreePreview(e.target.checked)}
                                data-testid="lesson-preview-checkbox"
                              />
                              Allow free public preview on published courses
                            </label>
                          </div>
                        </div>

                        {lessonError && (
                          <Alert variant="destructive" data-testid="create-lesson-error">
                            <AlertTriangle className="h-4 w-4" />
                            <AlertDescription>{lessonError}</AlertDescription>
                          </Alert>
                        )}

                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="submit"
                            size="sm"
                            disabled={creatingLesson}
                            data-testid="submit-create-lesson"
                          >
                            {creatingLesson ? "Saving…" : "Save Lesson"}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={creatingLesson}
                            onClick={() => setActiveLessonModuleId(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </form>
                    )}

                    {mod.lessons.length === 0 ? (
                      <p className="rounded border border-dashed bg-white p-3 text-center text-xs text-slate-500">
                        No lessons in this module yet.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {mod.lessons.map((l) => (
                          <li
                            key={l.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded border bg-white px-3 py-2 text-xs"
                            data-testid={`lesson-row-${l.id}`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              {l.contentType === "video" ? (
                                <Video className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                              ) : l.contentType === "article" ? (
                                <BookOpen className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                              ) : (
                                <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                              )}
                              <span className="font-medium text-slate-900 break-words">
                                {l.sortOrder}. {l.title}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant="outline">{l.contentType}</Badge>
                              {l.durationSeconds > 0 && (
                                <Badge variant="secondary">
                                  {Math.ceil(l.durationSeconds / 60)} min
                                </Badge>
                              )}
                              {l.isFreePreview ? (
                                <Badge variant="success">Preview</Badge>
                              ) : (
                                <Badge variant="outline" className="gap-1">
                                  <Lock className="h-3 w-3" />
                                  Protected
                                </Badge>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
