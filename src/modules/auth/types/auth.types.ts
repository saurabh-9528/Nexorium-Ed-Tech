export const APP_ROLES = [
  "super_admin",
  "platform_admin",
  "college_admin",
  "instructor",
  "mentor",
  "student",
  "partner",
] as const;

export type AppRole = (typeof APP_ROLES)[number];

export const ACCOUNT_STATUSES = ["pending", "active", "suspended"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export interface UserRoleRecord {
  id: string;
  userId: string;
  role: AppRole;
  collegeId: string | null;
}

export interface AuthUserProfile {
  id: string;
  email: string;
  fullName: string;
  mobile: string | null;
  accountStatus: AccountStatus;
  isActive: boolean;
  sessionRevokedAt?: string | null;
  deactivatedAt?: string | null;
}

export interface AuthenticatedContext {
  userId: string;
  email: string;
  profile: AuthUserProfile;
  roles: UserRoleRecord[];
  activeRoles: AppRole[];
  partnerCollegeId: string | null;
}

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
}
