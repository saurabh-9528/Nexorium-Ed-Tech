import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type { NotificationEvent } from "../services/notification-content";
import { enqueueNotificationDeliveries } from "../services/notification-enqueue.service";

export interface NotificationEnqueueResult {
  inserted: number;
  deduplicated: number;
}

export interface BusinessEventProducerDeps {
  enqueue?: (events: NotificationEvent[]) => Promise<NotificationEnqueueResult>;
  listRecipientsByRole?: (
    roles: string[],
    collegeId?: string | null,
    limit?: number,
    offset?: number
  ) => Promise<string[]>;
  listCourseEnrolledStudentIds?: (
    courseId: string,
    limit?: number,
    offset?: number
  ) => Promise<string[]>;
  getProfileName?: (userId: string) => Promise<string | null>;
  getCourseTitle?: (courseId: string) => Promise<string | null>;
  getOpportunityTitle?: (opportunityId: string) => Promise<string | null>;
  listProjectMemberIds?: (projectId: string) => Promise<string[]>;
}

const MAX_EXPANDED_DELIVERIES = 100;
const MAX_FANOUT_PAGES = 10; // Hard bound: 1,000 recipients per synchronous fan-out call.

export function safeLine(value: string | null | undefined, fallback: string): string {
  const cleaned = (value ?? "").replace(/[\r\n\0]+/g, " ").trim().slice(0, 200);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function safeRef(value: string): string {
  const cleaned = value.trim().replace(/[^a-zA-Z0-9_.-]/g, "-").slice(0, 128);
  return cleaned.length > 0 ? cleaned : "unknown";
}

export function formatInrFromPaise(amountPaise: number): string {
  const rupees = amountPaise / 100;
  return `INR ${rupees.toFixed(2)}`;
}

async function defaultListRecipientsByRole(
  roles: string[],
  collegeId?: string | null,
  limit = 100,
  offset = 0
): Promise<string[]> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.rpc("list_notification_recipients_by_role", {
    p_roles: roles,
    p_college_id: collegeId ?? null,
    p_limit: Math.max(1, Math.min(limit, 100)),
    p_offset: Math.max(0, offset),
  });
  if (error) {
    throw new Error("RECIPIENT_RESOLUTION_FAILED");
  }
  return Array.isArray(data) ? data.filter((v): v is string => typeof v === "string") : [];
}

async function defaultListCourseEnrolledStudentIds(
  courseId: string,
  limit = 100,
  offset = 0
): Promise<string[]> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.rpc("list_course_enrolled_student_ids", {
    p_course_id: courseId,
    p_limit: Math.max(1, Math.min(limit, 100)),
    p_offset: Math.max(0, offset),
  });
  if (error) {
    throw new Error("RECIPIENT_RESOLUTION_FAILED");
  }
  return Array.isArray(data) ? data.filter((v): v is string => typeof v === "string") : [];
}

async function defaultGetProfileName(userId: string): Promise<string | null> {
  const admin = getSupabaseAdminClient();
  const { data } = await admin
    .from("profiles")
    .select("full_name")
    .eq("id", userId)
    .maybeSingle();
  return (data?.full_name as string | null | undefined) ?? null;
}

async function defaultGetCourseTitle(courseId: string): Promise<string | null> {
  const admin = getSupabaseAdminClient();
  const { data } = await admin
    .from("courses")
    .select("title")
    .eq("id", courseId)
    .maybeSingle();
  return (data?.title as string | null | undefined) ?? null;
}

async function defaultGetOpportunityTitle(opportunityId: string): Promise<string | null> {
  const admin = getSupabaseAdminClient();
  const { data } = await admin
    .from("opportunities")
    .select("title")
    .eq("id", opportunityId)
    .maybeSingle();
  return (data?.title as string | null | undefined) ?? null;
}

async function defaultListProjectMemberIds(projectId: string): Promise<string[]> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin
    .from("project_members")
    .select("student_id")
    .eq("project_id", projectId)
    .limit(100);
  if (error) {
    throw new Error("RECIPIENT_RESOLUTION_FAILED");
  }
  return (data ?? [])
    .map((r) => r.student_id as string)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
}

export function resolveProducerDeps(deps?: BusinessEventProducerDeps) {
  return {
    enqueue: deps?.enqueue ?? ((events: NotificationEvent[]) => enqueueNotificationDeliveries(events)),
    listRecipientsByRole: deps?.listRecipientsByRole ?? defaultListRecipientsByRole,
    listCourseEnrolledStudentIds:
      deps?.listCourseEnrolledStudentIds ?? defaultListCourseEnrolledStudentIds,
    getProfileName: deps?.getProfileName ?? defaultGetProfileName,
    getCourseTitle: deps?.getCourseTitle ?? defaultGetCourseTitle,
    getOpportunityTitle: deps?.getOpportunityTitle ?? defaultGetOpportunityTitle,
    listProjectMemberIds: deps?.listProjectMemberIds ?? defaultListProjectMemberIds,
  };
}

export async function emitEventSafely(
  event: NotificationEvent,
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const resolved = resolveProducerDeps(deps);
  const uniqueRecipients = Array.from(
    new Set(event.recipientIds.map((id) => id.trim().toLowerCase()).filter(Boolean))
  );
  const uniqueChannels = Array.from(new Set(event.channels));

  if (uniqueRecipients.length === 0 || uniqueChannels.length === 0) {
    return { inserted: 0, deduplicated: 0 };
  }

  const chunkSize = Math.max(1, Math.floor(MAX_EXPANDED_DELIVERIES / uniqueChannels.length));
  let inserted = 0;
  let deduplicated = 0;

  try {
    for (let i = 0; i < uniqueRecipients.length; i += chunkSize) {
      const batch = uniqueRecipients.slice(i, i + chunkSize);
      const result = await resolved.enqueue([
        { ...event, recipientIds: batch, channels: uniqueChannels },
      ]);
      inserted += result.inserted;
      deduplicated += result.deduplicated;
    }
  } catch (err) {
    console.warn("[NOTIFICATION_EVENT_ENQUEUE_FAILED]", {
      eventType: event.eventType,
      sourceId: event.sourceId,
      occurrenceId: event.occurrenceId,
      recipientCount: uniqueRecipients.length,
      error: err instanceof Error ? err.message : "unknown",
    });
  }

  return { inserted, deduplicated };
}

export async function collectBoundedRecipients(
  fetchPage: (limit: number, offset: number) => Promise<string[]>,
  pageSize = 100
): Promise<string[]> {
  const collected = new Set<string>();
  const boundedLimit = Math.max(1, Math.min(pageSize, 100));
  for (let page = 0; page < MAX_FANOUT_PAGES; page++) {
    const rows = await fetchPage(boundedLimit, page * boundedLimit);
    for (const id of rows) {
      if (typeof id === "string" && id.trim().length > 0) {
        collected.add(id.trim().toLowerCase());
      }
    }
    if (rows.length < boundedLimit) break;
  }
  return Array.from(collected);
}

export async function safeLookupName(
  lookup: () => Promise<string | null>,
  fallback: string
): Promise<string> {
  try {
    return safeLine(await lookup(), fallback);
  } catch {
    return fallback;
  }
}
