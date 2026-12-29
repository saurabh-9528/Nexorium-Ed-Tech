export const DELETION_REQUEST_STATUSES = [
  "pending_recovery",
  "recovered",
  "awaiting_admin_review",
  "approved_deleted",
  "rejected",
  "cancelled",
] as const;

export type DeletionRequestStatus = (typeof DELETION_REQUEST_STATUSES)[number];

export const PROCESSING_STATUSES = [
  "none",
  "processing",
  "completed",
  "failed",
] as const;

export type ProcessingStatus = (typeof PROCESSING_STATUSES)[number];

export interface AccountDeletionRequestDTO {
  id: string;
  userId: string;
  status: DeletionRequestStatus;
  requestedAt: string;
  recoveryDeadline: string;
  cancelledAt: string | null;
  recoveredAt: string | null;
  requestReason: string | null;
  lifecycleVersion: number;
  adminDecisionBy?: string | null;
  adminDecisionAt?: string | null;
  rejectionReason?: string | null;
  processingStatus?: ProcessingStatus;
  processingStartedAt?: string | null;
  processingCompletedAt?: string | null;
  processingError?: string | null;
  processingAttempts?: number;
  storageCleanedAt?: string | null;
  authAnonymizedAt?: string | null;
  emailReleasedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecoveryTokenRecord {
  id: string;
  requestId: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

export interface LifecycleProfileState {
  id: string;
  email: string;
  accountStatus: "pending" | "active" | "suspended";
  isActive: boolean;
  deactivatedAt: string | null;
  sessionRevokedAt: string | null;
  roles: string[];
}
