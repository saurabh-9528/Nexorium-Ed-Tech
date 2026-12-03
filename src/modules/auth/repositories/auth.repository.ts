import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  AccountStatus,
  AppRole,
  AuthUserProfile,
  UserRoleRecord,
} from "@/modules/auth/types/auth.types";

export interface AuthRepository {
  getProfileById(userId: string): Promise<AuthUserProfile | null>;
  getRolesByUserId(userId: string): Promise<UserRoleRecord[]>;
  isPartnerCollegeActive(collegeId: string): Promise<boolean>;
}

export class SupabaseAuthRepository implements AuthRepository {
  async getProfileById(userId: string): Promise<AuthUserProfile | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("profiles")
      .select("id, email, full_name, mobile, account_status, is_active")
      .eq("id", userId)
      .maybeSingle();

    if (error || !data) {
      return null;
    }

    return {
      id: data.id as string,
      email: data.email as string,
      fullName: data.full_name as string,
      mobile: (data.mobile as string | null) ?? null,
      accountStatus: data.account_status as AccountStatus,
      isActive: Boolean(data.is_active),
    };
  }

  async getRolesByUserId(userId: string): Promise<UserRoleRecord[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("user_roles")
      .select("id, user_id, role, college_id")
      .eq("user_id", userId);

    if (error || !data) {
      return [];
    }

    return data.map((row) => ({
      id: row.id as string,
      userId: row.user_id as string,
      role: row.role as AppRole,
      collegeId: (row.college_id as string | null) ?? null,
    }));
  }

  async isPartnerCollegeActive(collegeId: string): Promise<boolean> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("colleges")
      .select("id, is_partner, is_active")
      .eq("id", collegeId)
      .maybeSingle();

    if (error || !data) {
      return false;
    }

    return Boolean(data.is_partner) && Boolean(data.is_active);
  }
}

export const defaultAuthRepository = new SupabaseAuthRepository();
