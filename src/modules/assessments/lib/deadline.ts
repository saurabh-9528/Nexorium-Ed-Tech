/**
 * Shared, client-safe assignment deadline evaluation and formatting (BUG-025 / P2-T01).
 *
 * Rules:
 * - No deadline (`null` / `undefined`) => open (`canSubmit: true`).
 * - Before or exactly at deadline (`nowMs <= dueAtMs`) => open (`canSubmit: true`).
 * - Strictly after deadline (`nowMs > dueAtMs`) => expired (`canSubmit: false`).
 * - Unparseable/invalid deadline string => invalid (`canSubmit: false`, fail closed).
 *
 * Authoritative enforcement always uses server time inside assessments.service.ts.
 * Frontend uses this helper only for display and preemptive UI state.
 */

export const ASSIGNMENT_DEADLINE_PASSED_MESSAGE =
  "The submission deadline for this assignment has passed.";

export const ASSIGNMENT_DEADLINE_INVALID_MESSAGE =
  "This assignment has an invalid deadline configuration.";

export type AssignmentDeadlineState =
  | "no_deadline"
  | "open"
  | "expired"
  | "invalid";

export interface AssignmentDeadlineEvaluation {
  state: AssignmentDeadlineState;
  canSubmit: boolean;
  dueAtMs: number | null;
}

export function evaluateAssignmentDeadline(
  dueAt: string | null | undefined,
  nowMs: number = Date.now()
): AssignmentDeadlineEvaluation {
  if (dueAt === null || dueAt === undefined) {
    return { state: "no_deadline", canSubmit: true, dueAtMs: null };
  }

  const trimmed = dueAt.trim();
  if (trimmed === "") {
    return { state: "no_deadline", canSubmit: true, dueAtMs: null };
  }

  const dueAtMs = Date.parse(trimmed);
  if (!Number.isFinite(dueAtMs)) {
    return { state: "invalid", canSubmit: false, dueAtMs: null };
  }

  if (nowMs <= dueAtMs) {
    return { state: "open", canSubmit: true, dueAtMs };
  }

  return { state: "expired", canSubmit: false, dueAtMs };
}

export function formatAssignmentDeadline(
  dueAt: string | null | undefined,
  timeZone?: string
): string {
  if (!dueAt || !dueAt.trim()) {
    return "No deadline";
  }

  const parsedMs = Date.parse(dueAt);
  if (!Number.isFinite(parsedMs)) {
    return "Invalid deadline";
  }

  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZoneName: "short",
      ...(timeZone ? { timeZone } : {}),
    }).format(new Date(parsedMs));
  } catch {
    return new Date(parsedMs).toISOString();
  }
}
