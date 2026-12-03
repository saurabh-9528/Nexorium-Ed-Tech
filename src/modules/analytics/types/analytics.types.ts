export interface StudentAnalyticsDTO {
  scope: "student";
  enrolledCoursesCount: number;
  averageProgressPercent: number;
  gradedAssignmentsAverageScore: number | null;
  earnedCertificatesCount: number;
  applicationsByStatus: Record<string, number>;
}

export interface CollegeAdminAnalyticsDTO {
  scope: "college_admin";
  collegeId: string;
  verifiedStudentsCount: number;
  pendingStudentsCount: number;
  completedEnrollmentsCount: number;
  totalApplicationsCount: number;
  offeredCount: number;
}

export interface PlatformAnalyticsDTO {
  scope: "platform";
  totalUsersCount: number;
  verifiedStudentsCount: number;
  partnerCollegesCount: number;
  nonPartnerCollegesCount: number;
  activeEnrollmentsCount: number;
  grossCapturedRevenuePaise: number;
  issuedCertificatesCount: number;
  placementOffersCount: number;
}

export type RoleScopedAnalyticsDTO =
  | StudentAnalyticsDTO
  | CollegeAdminAnalyticsDTO
  | PlatformAnalyticsDTO;
