import "server-only";
import crypto from "node:crypto";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import { VERIFICATION_BUCKET } from "@/modules/students/repositories/students.repository";
import { RESUMES_BUCKET } from "@/modules/internships/repositories/opportunities.repository";
import type {
  AccountDeletionRequestDTO,
  DeletionRequestStatus,
  ProcessingStatus,
} from "@/modules/account-lifecycle/types/account-lifecycle.types";

function mapRow(row: Record<string, unknown>): AccountDeletionRequestDTO {
  return {
    id: row.id as string,
    userId: row.user_id as string,
    status: row.status as DeletionRequestStatus,
    requestedAt: row.requested_at as string,
    recoveryDeadline: row.recovery_deadline as string,
    cancelledAt: (row.cancelled_at as string | null) ?? null,
    recoveredAt: (row.recovered_at as string | null) ?? null,
    requestReason: (row.request_reason as string | null) ?? null,
    lifecycleVersion: Number(row.lifecycle_version ?? 1),
    adminDecisionBy: (row.admin_decision_by as string | null) ?? null,
    adminDecisionAt: (row.admin_decision_at as string | null) ?? null,
    rejectionReason: (row.rejection_reason as string | null) ?? null,
    processingStatus: (row.processing_status as ProcessingStatus) ?? "none",
    processingStartedAt: (row.processing_started_at as string | null) ?? null,
    processingCompletedAt: (row.processing_completed_at as string | null) ?? null,
    processingError: (row.processing_error as string | null) ?? null,
    processingAttempts: Number(row.processing_attempts ?? 0),
    storageCleanedAt: (row.storage_cleaned_at as string | null) ?? null,
    authAnonymizedAt: (row.auth_anonymized_at as string | null) ?? null,
    emailReleasedAt: (row.email_released_at as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export interface TargetUserSummary {
  id: string;
  email: string;
  accountStatus: "pending" | "active" | "suspended";
  isActive: boolean;
  anonymizedAt: string | null;
  roles: string[];
  idProofStoragePath: string | null;
  resumeStoragePaths: string[];
}

export interface DeletionListSummary {
  total: number;
  pendingRecovery: number;
  eligibleForApproval: number;
  processing: number;
  completed: number;
  rejected: number;
  failed: number;
}

export interface DeletionListFilters {
  status?: string;
  query?: string;
}

export interface AccountAnonymizationRepository {
  listEligibleRequests(
    page: number,
    limit: number,
    filters?: DeletionListFilters
  ): Promise<{ items: AccountDeletionRequestDTO[]; total: number; summary?: DeletionListSummary }>;
  getRequestById(requestId: string): Promise<AccountDeletionRequestDTO | null>;
  getTargetUserSummary(userId: string): Promise<TargetUserSummary | null>;
  countActiveSuperAdmins(): Promise<number>;
  acquireProcessingLock(requestId: string, adminId: string, nowIso: string): Promise<AccountDeletionRequestDTO | null>;
  markStorageCleaned(requestId: string, nowIso: string): Promise<void>;
  markAuthAnonymized(requestId: string, nowIso: string): Promise<void>;
  markEmailReleased(requestId: string, nowIso: string): Promise<AccountDeletionRequestDTO>;
  deleteVerificationDocument(storagePath: string): Promise<void>;
  deleteResumeDocuments(storagePaths: string[]): Promise<void>;
  anonymizeDatabaseRecords(userId: string, anonymizedEmail: string, nowIso: string): Promise<void>;
  lockAuthUser(userId: string): Promise<void>;
  releaseAuthEmail(userId: string, anonymizedEmail: string): Promise<void>;
  markProcessingCompleted(requestId: string, nowIso: string): Promise<AccountDeletionRequestDTO>;
  markProcessingFailed(requestId: string, sanitizedError: string): Promise<void>;
  markRequestRejected(requestId: string, adminId: string, reason: string, nowIso: string): Promise<AccountDeletionRequestDTO | null>;
}

export class SupabaseAccountAnonymizationRepository implements AccountAnonymizationRepository {
  async listEligibleRequests(page: number, limit: number, filters: DeletionListFilters = {}) {
    const admin = getSupabaseAdminClient();
    const from = (page - 1) * limit;
    const to = from + limit - 1;
    const nowIso = new Date().toISOString();

    let query = admin
      .from("account_deletion_requests")
      .select("*", { count: "exact" })
      .in("status", ["pending_recovery", "awaiting_admin_review", "approved_deleted", "rejected"]);

    const status = (filters.status ?? "all").trim();
    if (status === "pending_recovery") {
      query = query.eq("status", "pending_recovery").gt("recovery_deadline", nowIso);
    } else if (status === "eligible") {
      query = query
        .in("status", ["pending_recovery", "awaiting_admin_review"])
        .lte("recovery_deadline", nowIso);
    } else if (status === "processing") {
      query = query.eq("processing_status", "processing");
    } else if (status === "completed") {
      query = query.eq("status", "approved_deleted").eq("processing_status", "completed");
    } else if (status === "rejected") {
      query = query.eq("status", "rejected");
    } else if (status === "failed") {
      query = query.eq("processing_status", "failed");
    } else if (status === "awaiting_admin_review") {
      query = query.eq("status", "awaiting_admin_review");
    }

    const q = (filters.query ?? "").trim();
    if (q && /^[0-9a-f-]{8,36}$/i.test(q)) {
      if (q.length === 36) {
        query = query.or(`id.eq.${q},user_id.eq.${q}`);
      } else {
        query = query.or(`id.ilike.${q}%,user_id.ilike.${q}%`);
      }
    }

    const [listRes, totalRes, pendRes, eligRes, procRes, compRes, rejRes, failRes] = await Promise.all([
      query.order("recovery_deadline", { ascending: true }).range(from, to),
      admin
        .from("account_deletion_requests")
        .select("id", { count: "exact", head: true })
        .in("status", ["pending_recovery", "awaiting_admin_review", "approved_deleted", "rejected"]),
      admin
        .from("account_deletion_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending_recovery")
        .gt("recovery_deadline", nowIso),
      admin
        .from("account_deletion_requests")
        .select("id", { count: "exact", head: true })
        .in("status", ["pending_recovery", "awaiting_admin_review"])
        .lte("recovery_deadline", nowIso),
      admin
        .from("account_deletion_requests")
        .select("id", { count: "exact", head: true })
        .eq("processing_status", "processing"),
      admin
        .from("account_deletion_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "approved_deleted")
        .eq("processing_status", "completed"),
      admin
        .from("account_deletion_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "rejected"),
      admin
        .from("account_deletion_requests")
        .select("id", { count: "exact", head: true })
        .eq("processing_status", "failed"),
    ]);

    if (listRes.error) {
      throw new Error(`Failed to list deletion requests: ${listRes.error.message}`);
    }
    return {
      items: (listRes.data ?? []).map((r) => mapRow(r as Record<string, unknown>)),
      total: listRes.count ?? 0,
      summary: {
        total: totalRes.count ?? 0,
        pendingRecovery: pendRes.count ?? 0,
        eligibleForApproval: eligRes.count ?? 0,
        processing: procRes.count ?? 0,
        completed: compRes.count ?? 0,
        rejected: rejRes.count ?? 0,
        failed: failRes.count ?? 0,
      },
    };
  }

  async getRequestById(requestId: string) {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("account_deletion_requests")
      .select("*")
      .eq("id", requestId)
      .maybeSingle();

    if (error || !data) return null;
    return mapRow(data as Record<string, unknown>);
  }

  async getTargetUserSummary(userId: string): Promise<TargetUserSummary | null> {
    const admin = getSupabaseAdminClient();
    const { data: profile } = await admin
      .from("profiles")
      .select("id, email, account_status, is_active, anonymized_at")
      .eq("id", userId)
      .maybeSingle();

    if (!profile) return null;

    const [{ data: roles }, { data: student }, { data: apps }] = await Promise.all([
      admin.from("user_roles").select("role").eq("user_id", userId),
      admin.from("student_profiles").select("id_proof_storage_path").eq("user_id", userId).maybeSingle(),
      admin.from("opportunity_applications").select("resume_storage_path").eq("student_id", userId).not("resume_storage_path", "is", null),
    ]);

    return {
      id: profile.id as string,
      email: profile.email as string,
      accountStatus: profile.account_status as "pending" | "active" | "suspended",
      isActive: Boolean(profile.is_active),
      anonymizedAt: (profile.anonymized_at as string | null) ?? null,
      roles: (roles ?? []).map((r) => r.role as string),
      idProofStoragePath: (student?.id_proof_storage_path as string | null) ?? null,
      resumeStoragePaths: (apps ?? [])
        .map((a) => a.resume_storage_path as string | null)
        .filter((p): p is string => Boolean(p) && p !== "REDACTED"),
    };
  }

  async countActiveSuperAdmins(): Promise<number> {
    const admin = getSupabaseAdminClient();
    const { data: rolesData } = await admin
      .from("user_roles")
      .select("user_id")
      .eq("role", "super_admin");
    if (!rolesData || rolesData.length === 0) return 0;
    const ids = Array.from(new Set(rolesData.map((r) => r.user_id as string)));
    const { count } = await admin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .in("id", ids)
      .eq("account_status", "active")
      .eq("is_active", true)
      .is("deactivated_at", null)
      .is("anonymized_at", null);
    return count ?? 0;
  }

  async acquireProcessingLock(requestId: string, adminId: string, nowIso: string) {
    const admin = getSupabaseAdminClient();
    const existing = await this.getRequestById(requestId);
    if (!existing) return null;

    const staleCutoffIso = new Date(Date.parse(nowIso) - 5 * 60 * 1000).toISOString();
    const isStaleProcessing =
      existing.processingStatus === "processing" &&
      Boolean(existing.processingStartedAt) &&
      Date.parse(existing.processingStartedAt!) <= Date.parse(staleCutoffIso);

    let query = admin
      .from("account_deletion_requests")
      .update({
        admin_decision_by: adminId,
        admin_decision_at: nowIso,
        processing_status: "processing",
        processing_started_at: nowIso,
        processing_error: null,
        processing_attempts: (existing.processingAttempts ?? 0) + 1,
      })
      .eq("id", requestId)
      .in("status", ["pending_recovery", "awaiting_admin_review"]);

    if (isStaleProcessing) {
      query = query
        .eq("processing_status", "processing")
        .lte("processing_started_at", staleCutoffIso);
    } else {
      query = query.in("processing_status", ["none", "failed"]);
    }

    const { data, error } = await query.select("*").maybeSingle();
    if (error || !data) return null;
    return mapRow(data as Record<string, unknown>);
  }

  async markStorageCleaned(requestId: string, nowIso: string) {
    const admin = getSupabaseAdminClient();
    const { error } = await admin
      .from("account_deletion_requests")
      .update({ storage_cleaned_at: nowIso })
      .eq("id", requestId);
    if (error) {
      throw new Error(`Failed to record storage cleanup: ${error.message}`);
    }
  }

  async markAuthAnonymized(requestId: string, nowIso: string) {
    const admin = getSupabaseAdminClient();
    const { error } = await admin
      .from("account_deletion_requests")
      .update({ auth_anonymized_at: nowIso })
      .eq("id", requestId);
    if (error) {
      throw new Error(`Failed to record Auth anonymization: ${error.message}`);
    }
  }

  async markEmailReleased(requestId: string, nowIso: string) {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("account_deletion_requests")
      .update({
        email_released_at: nowIso,
        processing_error: null,
      })
      .eq("id", requestId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to record email release: ${error?.message ?? "unknown"}`);
    }
    return mapRow(data as Record<string, unknown>);
  }

  async deleteVerificationDocument(storagePath: string) {
    const admin = getSupabaseAdminClient();
    const { error } = await admin.storage.from(VERIFICATION_BUCKET).remove([storagePath]);
    if (error) {
      throw new Error(`Storage cleanup failed: ${error.message}`);
    }
  }

  async deleteResumeDocuments(storagePaths: string[]) {
    if (storagePaths.length === 0) return;
    const admin = getSupabaseAdminClient();
    const { error } = await admin.storage.from(RESUMES_BUCKET).remove(storagePaths);
    if (error) {
      throw new Error(`Resume storage cleanup failed: ${error.message}`);
    }
  }

  async anonymizeDatabaseRecords(userId: string, anonymizedEmail: string, nowIso: string) {
    const admin = getSupabaseAdminClient();
    const { error: profErr } = await admin
      .from("profiles")
      .update({
        full_name: "Deleted User",
        email: anonymizedEmail,
        mobile: null,
        phone: null,
        account_status: "suspended",
        is_active: false,
        anonymized_at: nowIso,
        session_revoked_at: nowIso,
      })
      .eq("id", userId);

    if (profErr) {
      throw new Error(`Profile anonymization failed: ${profErr.message}`);
    }

    const { error: stuErr } = await admin
      .from("student_profiles")
      .update({
        roll_number: "REDACTED",
        institutional_email: null,
        id_proof_storage_path: null,
      })
      .eq("user_id", userId);

    if (stuErr) {
      throw new Error(`Student profile anonymization failed: ${stuErr.message}`);
    }

    const { error: resumeErr } = await admin
      .from("opportunity_applications")
      .update({ resume_storage_path: "REDACTED" })
      .eq("student_id", userId);

    if (resumeErr) {
      throw new Error(`Resume reference anonymization failed: ${resumeErr.message}`);
    }
  }

  /**
   * Phase 3a: Lock the Auth account (random password, permanent ban, sanitized
   * metadata) WITHOUT releasing the original email yet so Supabase Auth itself
   * continues to block direct/app re-registration until durable completion.
   */
  async lockAuthUser(userId: string) {
    const admin = getSupabaseAdminClient();
    const { error } = await admin.auth.admin.updateUserById(userId, {
      password: crypto.randomBytes(32).toString("base64url"),
      ban_duration: "876000h",
      user_metadata: { full_name: "Deleted User" },
    });

    if (error) {
      throw new Error(`Auth lock failed: ${error.message}`);
    }
  }

  /**
   * Phase 5: Release the original email in Auth ONLY after durable DB completion.
   */
  async releaseAuthEmail(userId: string, anonymizedEmail: string) {
    const admin = getSupabaseAdminClient();
    const { error } = await admin.auth.admin.updateUserById(userId, {
      email: anonymizedEmail,
      email_confirm: true,
    });

    if (error) {
      throw new Error(`Auth email release failed: ${error.message}`);
    }
  }

  async markProcessingCompleted(requestId: string, nowIso: string) {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("account_deletion_requests")
      .update({
        status: "approved_deleted",
        processing_status: "completed",
        processing_completed_at: nowIso,
        processing_error: null,
      })
      .eq("id", requestId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to finalize deletion request: ${error?.message ?? "unknown"}`);
    }
    return mapRow(data as Record<string, unknown>);
  }

  async markProcessingFailed(requestId: string, sanitizedError: string) {
    const admin = getSupabaseAdminClient();
    const { error } = await admin
      .from("account_deletion_requests")
      .update({
        processing_status: "failed",
        processing_error: sanitizedError.slice(0, 300),
      })
      .eq("id", requestId);
    if (error) {
      throw new Error(`Failed to record processing failure: ${error.message}`);
    }
  }

  async markRequestRejected(requestId: string, adminId: string, reason: string, nowIso: string) {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("account_deletion_requests")
      .update({
        status: "rejected",
        admin_decision_by: adminId,
        admin_decision_at: nowIso,
        rejection_reason: reason,
      })
      .eq("id", requestId)
      .in("status", ["pending_recovery", "awaiting_admin_review"])
      .in("processing_status", ["none", "failed"])
      .select("*")
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to reject deletion request: ${error.message}`);
    }
    return data ? mapRow(data as Record<string, unknown>) : null;
  }
}

export const defaultAccountAnonymizationRepository =
  new SupabaseAccountAnonymizationRepository();
