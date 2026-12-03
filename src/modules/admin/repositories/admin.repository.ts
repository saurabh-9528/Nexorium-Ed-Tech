import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  AuditLogDTO,
  PlatformHealthOverviewDTO,
} from "@/modules/admin/types/admin.types";
import type { ListAuditLogsQuery } from "@/modules/admin/schemas/admin.schema";

function mapAuditRow(row: Record<string, unknown>): AuditLogDTO {
  return {
    id: row.id as string,
    actorId: (row.actor_id as string | null) ?? null,
    actorRole: row.actor_role as string,
    action: row.action as string,
    targetType: row.target_type as string,
    targetId: (row.target_id as string | null) ?? null,
    metadata: (row.metadata as Record<string, unknown>) ?? {},
    ipAddress: (row.ip_address as string | null) ?? null,
    createdAt: row.created_at as string,
  };
}

export interface AdminRepository {
  listAuditLogs(
    filters: ListAuditLogsQuery,
    excludeSuperAdminActions: boolean
  ): Promise<{ items: AuditLogDTO[]; total: number }>;
  getPlatformHealthCounts(): Promise<PlatformHealthOverviewDTO>;
}

export class SupabaseAdminRepository implements AdminRepository {
  async listAuditLogs(
    filters: ListAuditLogsQuery,
    excludeSuperAdminActions: boolean
  ): Promise<{ items: AuditLogDTO[]; total: number }> {
    const admin = getSupabaseAdminClient();
    const from = (filters.page - 1) * filters.limit;
    const to = from + filters.limit - 1;

    let query = admin.from("audit_logs").select("*", { count: "exact" });

    if (excludeSuperAdminActions) {
      query = query.neq("actor_role", "super_admin");
    }
    if (filters.action) {
      query = query.ilike("action", `%${filters.action}%`);
    }
    if (filters.resourceType) {
      query = query.eq("target_type", filters.resourceType);
    }

    const { data, count, error } = await query
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) {
      throw new Error(`Failed to list audit logs: ${error.message}`);
    }

    return {
      items: (data ?? []).map((r) => mapAuditRow(r as Record<string, unknown>)),
      total: count ?? 0,
    };
  }

  async getPlatformHealthCounts(): Promise<PlatformHealthOverviewDTO> {
    const admin = getSupabaseAdminClient();
    const [collegeReqs, studentVers, openOpps, recentAudits] = await Promise.all([
      admin
        .from("college_addition_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
      admin
        .from("student_profiles")
        .select("id", { count: "exact", head: true })
        .eq("verification_status", "pending_review"),
      admin
        .from("opportunities")
        .select("id", { count: "exact", head: true })
        .eq("status", "open"),
      admin.from("audit_logs").select("id", { count: "exact", head: true }),
    ]);

    return {
      pendingCollegeRequests: collegeReqs.count ?? 0,
      pendingStudentVerifications: studentVers.count ?? 0,
      openOpportunities: openOpps.count ?? 0,
      recentAuditCount: recentAudits.count ?? 0,
    };
  }
}

export const defaultAdminRepository = new SupabaseAdminRepository();
