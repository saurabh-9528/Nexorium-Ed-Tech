import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  AccountDeletionRequestDTO,
  DeletionRequestStatus,
  LifecycleProfileState,
  RecoveryTokenRecord,
} from "@/modules/account-lifecycle/types/account-lifecycle.types";

function mapRequestRow(row: Record<string, unknown>): AccountDeletionRequestDTO {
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
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export interface AccountLifecycleRepository {
  getProfileStateById(userId: string): Promise<LifecycleProfileState | null>;
  getProfileStateByEmail(email: string): Promise<LifecycleProfileState | null>;
  getActiveRequestByUserId(userId: string): Promise<AccountDeletionRequestDTO | null>;
  getRequestById(requestId: string): Promise<AccountDeletionRequestDTO | null>;
  createDeletionRequest(params: {
    userId: string;
    requestedAt: string;
    recoveryDeadline: string;
    reason: string | null;
  }): Promise<AccountDeletionRequestDTO>;
  markRequestStatus(
    requestId: string,
    status: DeletionRequestStatus,
    extra?: { recoveredAt?: string | null; cancelledAt?: string | null }
  ): Promise<AccountDeletionRequestDTO>;
  markProfileDeactivated(
    userId: string,
    deactivatedAt: string,
    sessionRevokedAt: string
  ): Promise<void>;
  clearProfileDeactivated(userId: string): Promise<void>;
  countActiveSuperAdmins(): Promise<number>;
  setAuthBan(userId: string, banned: boolean): Promise<void>;
  createRecoveryToken(params: {
    requestId: string;
    userId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<RecoveryTokenRecord>;
  getRecoveryTokenByHash(tokenHash: string): Promise<RecoveryTokenRecord | null>;
  consumeRecoveryToken(tokenId: string, consumedAt: string): Promise<boolean>;
  releaseRecoveryToken(tokenId: string, consumedAt: string): Promise<boolean>;
}

export class SupabaseAccountLifecycleRepository implements AccountLifecycleRepository {
  private async mapProfileWithRoles(
    profile: Record<string, unknown>
  ): Promise<LifecycleProfileState> {
    const admin = getSupabaseAdminClient();
    const userId = profile.id as string;
    const { data: roles } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", userId);

    return {
      id: userId,
      email: profile.email as string,
      accountStatus: profile.account_status as "pending" | "active" | "suspended",
      isActive: Boolean(profile.is_active),
      deactivatedAt: (profile.deactivated_at as string | null) ?? null,
      sessionRevokedAt: (profile.session_revoked_at as string | null) ?? null,
      roles: (roles ?? []).map((r) => r.role as string),
    };
  }

  async getProfileStateById(userId: string): Promise<LifecycleProfileState | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("profiles")
      .select("id, email, account_status, is_active, deactivated_at, session_revoked_at")
      .eq("id", userId)
      .maybeSingle();

    if (error || !data) return null;
    return this.mapProfileWithRoles(data as Record<string, unknown>);
  }

  async getProfileStateByEmail(email: string): Promise<LifecycleProfileState | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("profiles")
      .select("id, email, account_status, is_active, deactivated_at, session_revoked_at")
      // Exact case-insensitive match (profiles.email is citext). Never use
      // ILIKE with user input here: `%`/`_` wildcards could match another user.
      .eq("email", email.trim().toLowerCase())
      .maybeSingle();

    if (error || !data) return null;
    return this.mapProfileWithRoles(data as Record<string, unknown>);
  }

  async getActiveRequestByUserId(userId: string): Promise<AccountDeletionRequestDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("account_deletion_requests")
      .select("*")
      .eq("user_id", userId)
      .in("status", ["pending_recovery", "awaiting_admin_review"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) return null;
    return mapRequestRow(data as Record<string, unknown>);
  }

  async getRequestById(requestId: string): Promise<AccountDeletionRequestDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("account_deletion_requests")
      .select("*")
      .eq("id", requestId)
      .maybeSingle();

    if (error || !data) return null;
    return mapRequestRow(data as Record<string, unknown>);
  }

  async createDeletionRequest(params: {
    userId: string;
    requestedAt: string;
    recoveryDeadline: string;
    reason: string | null;
  }): Promise<AccountDeletionRequestDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("account_deletion_requests")
      .insert({
        user_id: params.userId,
        status: "pending_recovery",
        requested_at: params.requestedAt,
        recovery_deadline: params.recoveryDeadline,
        request_reason: params.reason,
        lifecycle_version: 1,
      })
      .select("*")
      .single();

    if (error || !data) {
      const msg = error?.message ?? "unknown";
      if (error?.code === "23505" || msg.includes("uq_active_deletion_request_per_user")) {
        throw new Error("DUPLICATE_ACTIVE_REQUEST");
      }
      throw new Error(`Failed to create deletion request: ${msg}`);
    }

    return mapRequestRow(data as Record<string, unknown>);
  }

  async markRequestStatus(
    requestId: string,
    status: DeletionRequestStatus,
    extra?: { recoveredAt?: string | null; cancelledAt?: string | null }
  ): Promise<AccountDeletionRequestDTO> {
    const admin = getSupabaseAdminClient();
    const payload: Record<string, unknown> = { status };
    if (extra?.recoveredAt !== undefined) payload.recovered_at = extra.recoveredAt;
    if (extra?.cancelledAt !== undefined) payload.cancelled_at = extra.cancelledAt;

    const { data, error } = await admin
      .from("account_deletion_requests")
      .update(payload)
      .eq("id", requestId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to update deletion request: ${error?.message ?? "unknown"}`);
    }

    return mapRequestRow(data as Record<string, unknown>);
  }

  async markProfileDeactivated(
    userId: string,
    deactivatedAt: string,
    sessionRevokedAt: string
  ): Promise<void> {
    const admin = getSupabaseAdminClient();
    const { error } = await admin
      .from("profiles")
      .update({
        deactivated_at: deactivatedAt,
        session_revoked_at: sessionRevokedAt,
      })
      .eq("id", userId);

    if (error) {
      throw new Error(`Failed to deactivate profile: ${error.message}`);
    }
  }

  async clearProfileDeactivated(userId: string): Promise<void> {
    const admin = getSupabaseAdminClient();
    const { error } = await admin
      .from("profiles")
      .update({ deactivated_at: null })
      .eq("id", userId);

    if (error) {
      throw new Error(`Failed to restore profile: ${error.message}`);
    }
  }

  async countActiveSuperAdmins(): Promise<number> {
    const admin = getSupabaseAdminClient();
    const { data: rolesData, error: rolesErr } = await admin
      .from("user_roles")
      .select("user_id")
      .eq("role", "super_admin");

    if (rolesErr || !rolesData || rolesData.length === 0) return 0;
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

  async setAuthBan(userId: string, banned: boolean): Promise<void> {
    const admin = getSupabaseAdminClient();
    const { error } = await admin.auth.admin.updateUserById(userId, {
      ban_duration: banned ? "876000h" : "none",
    });

    if (error) {
      throw new Error(`Failed to update Auth ban state: ${error.message}`);
    }
  }

  async createRecoveryToken(params: {
    requestId: string;
    userId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<RecoveryTokenRecord> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("account_recovery_tokens")
      .insert({
        request_id: params.requestId,
        user_id: params.userId,
        token_hash: params.tokenHash,
        expires_at: params.expiresAt,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to create recovery token: ${error?.message ?? "unknown"}`);
    }

    return {
      id: data.id as string,
      requestId: data.request_id as string,
      userId: data.user_id as string,
      tokenHash: data.token_hash as string,
      expiresAt: data.expires_at as string,
      consumedAt: (data.consumed_at as string | null) ?? null,
      createdAt: data.created_at as string,
    };
  }

  async getRecoveryTokenByHash(tokenHash: string): Promise<RecoveryTokenRecord | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("account_recovery_tokens")
      .select("*")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (error || !data) return null;
    return {
      id: data.id as string,
      requestId: data.request_id as string,
      userId: data.user_id as string,
      tokenHash: data.token_hash as string,
      expiresAt: data.expires_at as string,
      consumedAt: (data.consumed_at as string | null) ?? null,
      createdAt: data.created_at as string,
    };
  }

  async consumeRecoveryToken(tokenId: string, consumedAt: string): Promise<boolean> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("account_recovery_tokens")
      .update({ consumed_at: consumedAt })
      .eq("id", tokenId)
      .is("consumed_at", null)
      .select("id")
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to consume recovery token: ${error.message}`);
    }
    return Boolean(data?.id);
  }

  async releaseRecoveryToken(tokenId: string, consumedAt: string): Promise<boolean> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("account_recovery_tokens")
      .update({ consumed_at: null })
      .eq("id", tokenId)
      .eq("consumed_at", consumedAt)
      .select("id")
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to release recovery token: ${error.message}`);
    }
    return Boolean(data?.id);
  }
}

export const defaultAccountLifecycleRepository =
  new SupabaseAccountLifecycleRepository();
