import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  AccountStatus,
  AppRole,
  UserRoleRecord,
} from "@/modules/auth/types/auth.types";
import type { CollegeSummary, UserProfileDTO } from "@/modules/users/types/users.types";

export interface UsersRepository {
  getProfileWithRoles(userId: string): Promise<UserProfileDTO | null>;
  updateOwnProfileFields(
    userId: string,
    fields: { fullName?: string; mobile?: string }
  ): Promise<UserProfileDTO | null>;
  updateUserAccountStatus(
    userId: string,
    status: AccountStatus,
    options?: { sessionRevokedAt?: string | null }
  ): Promise<UserProfileDTO | null>;
  countActiveSuperAdmins(): Promise<number>;
  setAuthBan(userId: string, banned: boolean): Promise<void>;
  getCollegeById(collegeId: string): Promise<CollegeSummary | null>;
  assignRole(
    userId: string,
    role: AppRole,
    collegeId: string | null,
    assignedBy: string
  ): Promise<UserRoleRecord>;
}

export class SupabaseUsersRepository implements UsersRepository {
  async getProfileWithRoles(userId: string): Promise<UserProfileDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select(
        "id, email, full_name, mobile, account_status, is_active, session_revoked_at, created_at, updated_at"
      )
      .eq("id", userId)
      .maybeSingle();

    if (profileError || !profile) {
      return null;
    }

    const { data: rolesData } = await admin
      .from("user_roles")
      .select("id, user_id, role, college_id")
      .eq("user_id", userId);

    const roles: UserRoleRecord[] = (rolesData ?? []).map((r) => ({
      id: r.id as string,
      userId: r.user_id as string,
      role: r.role as AppRole,
      collegeId: (r.college_id as string | null) ?? null,
    }));

    return {
      id: profile.id as string,
      email: profile.email as string,
      fullName: profile.full_name as string,
      mobile: (profile.mobile as string | null) ?? null,
      accountStatus: profile.account_status as AccountStatus,
      isActive: Boolean(profile.is_active),
      sessionRevokedAt: (profile.session_revoked_at as string | null) ?? null,
      roles,
      createdAt: profile.created_at as string,
      updatedAt: profile.updated_at as string,
    };
  }

  async updateOwnProfileFields(
    userId: string,
    fields: { fullName?: string; mobile?: string }
  ): Promise<UserProfileDTO | null> {
    const admin = getSupabaseAdminClient();
    const updatePayload: Record<string, unknown> = {};
    if (fields.fullName !== undefined) {
      updatePayload.full_name = fields.fullName;
    }
    if (fields.mobile !== undefined) {
      updatePayload.mobile = fields.mobile;
      updatePayload.phone = fields.mobile;
    }

    const { error } = await admin
      .from("profiles")
      .update(updatePayload)
      .eq("id", userId);

    if (error) {
      throw new Error(`Failed to update profile: ${error.message}`);
    }

    return this.getProfileWithRoles(userId);
  }

  async updateUserAccountStatus(
    userId: string,
    status: AccountStatus,
    options?: { sessionRevokedAt?: string | null }
  ): Promise<UserProfileDTO | null> {
    const admin = getSupabaseAdminClient();
    const payload: Record<string, unknown> = { account_status: status };
    if (options && options.sessionRevokedAt !== undefined) {
      payload.session_revoked_at = options.sessionRevokedAt;
    }

    const { error } = await admin
      .from("profiles")
      .update(payload)
      .eq("id", userId);

    if (error) {
      throw new Error(`Failed to update account status: ${error.message}`);
    }

    return this.getProfileWithRoles(userId);
  }

  async countActiveSuperAdmins(): Promise<number> {
    const admin = getSupabaseAdminClient();
    const { data: rolesData, error: rolesErr } = await admin
      .from("user_roles")
      .select("user_id")
      .eq("role", "super_admin");

    if (rolesErr || !rolesData || rolesData.length === 0) {
      return 0;
    }

    const ids = Array.from(new Set(rolesData.map((r) => r.user_id as string)));
    const { count, error: countErr } = await admin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .in("id", ids)
      .eq("account_status", "active")
      .eq("is_active", true)
      .is("deactivated_at", null)
      .is("anonymized_at", null);

    if (countErr) {
      throw new Error(`Failed to count active super admins: ${countErr.message}`);
    }

    return count ?? 0;
  }

  async setAuthBan(userId: string, banned: boolean): Promise<void> {
    const admin = getSupabaseAdminClient();
    const { error } = await admin.auth.admin.updateUserById(userId, {
      ban_duration: banned ? "876000h" : "none",
    });

    if (error) {
      throw new Error(`Failed to update Auth ban state: ${error.message}`);
    }
  }

  async getCollegeById(collegeId: string): Promise<CollegeSummary | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("colleges")
      .select("id, name, is_partner, is_active")
      .eq("id", collegeId)
      .maybeSingle();

    if (error || !data) {
      return null;
    }

    return {
      id: data.id as string,
      name: data.name as string,
      isPartner: Boolean(data.is_partner),
      isActive: Boolean(data.is_active),
    };
  }

  async assignRole(
    userId: string,
    role: AppRole,
    collegeId: string | null,
    assignedBy: string
  ): Promise<UserRoleRecord> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("user_roles")
      .upsert(
        {
          user_id: userId,
          role,
          college_id: collegeId,
          assigned_by: assignedBy,
        },
        { onConflict: "user_id,role,college_id" }
      )
      .select("id, user_id, role, college_id")
      .single();

    if (error || !data) {
      throw new Error(`Failed to assign role: ${error?.message ?? "unknown"}`);
    }

    return {
      id: data.id as string,
      userId: data.user_id as string,
      role: data.role as AppRole,
      collegeId: (data.college_id as string | null) ?? null,
    };
  }
}

export const defaultUsersRepository = new SupabaseUsersRepository();
