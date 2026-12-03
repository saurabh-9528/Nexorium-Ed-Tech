export interface AuditLogDTO {
  id: string;
  actorId: string | null;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
}

export interface PlatformHealthOverviewDTO {
  pendingCollegeRequests: number;
  pendingStudentVerifications: number;
  openOpportunities: number;
  recentAuditCount: number;
}
