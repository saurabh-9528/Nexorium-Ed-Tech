import type {
  AccountStatus,
  UserRoleRecord,
} from "@/modules/auth/types/auth.types";

export interface UserProfileDTO {
  id: string;
  email: string;
  fullName: string;
  mobile: string | null;
  accountStatus: AccountStatus;
  isActive: boolean;
  sessionRevokedAt?: string | null;
  roles: UserRoleRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface CollegeSummary {
  id: string;
  name: string;
  isPartner: boolean;
  isActive: boolean;
}
