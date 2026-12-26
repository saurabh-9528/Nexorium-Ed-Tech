import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  CollegeAdminAnalyticsDTO,
  PlatformAnalyticsDTO,
  StudentAnalyticsDTO,
} from "@/modules/analytics/types/analytics.types";

export interface AnalyticsRepository {
  getStudentAnalytics(userId: string): Promise<StudentAnalyticsDTO>;
  getCollegeAdminAnalytics(collegeId: string): Promise<CollegeAdminAnalyticsDTO>;
  getPlatformAnalytics(): Promise<PlatformAnalyticsDTO>;
}

export class SupabaseAnalyticsRepository implements AnalyticsRepository {
  async getStudentAnalytics(userId: string): Promise<StudentAnalyticsDTO> {
    const admin = getSupabaseAdminClient();
    const [
      { data: enrollments, error: enrError },
      { data: submissions, error: subError },
      { count: certCount, error: certError },
      { data: apps, error: appError },
    ] = await Promise.all([
      admin
        .from("enrollments")
        .select("progress_percent")
        .eq("student_id", userId)
        .in("status", ["active", "completed"]),
      admin
        .from("submissions")
        .select("score")
        .eq("student_id", userId)
        .eq("status", "graded")
        .not("score", "is", null),
      admin
        .from("certificates")
        .select("id", { count: "exact", head: true })
        .eq("student_id", userId)
        .eq("status", "issued"),
      admin
        .from("opportunity_applications")
        .select("status")
        .eq("student_id", userId),
    ]);

    if (enrError || subError || certError || appError) {
      throw new Error(
        `Failed to load student analytics: ${(enrError ?? subError ?? certError ?? appError)?.message}`
      );
    }

    const enrRows = enrollments ?? [];
    const avgProgress =
      enrRows.length > 0
        ? Math.round(
            enrRows.reduce((acc, r) => acc + Number(r.progress_percent ?? 0), 0) /
              enrRows.length
          )
        : 0;

    const gradedRows = submissions ?? [];
    const avgScore =
      gradedRows.length > 0
        ? Math.round(
            gradedRows.reduce((acc, r) => acc + Number(r.score ?? 0), 0) /
              gradedRows.length
          )
        : null;

    const applicationsByStatus: Record<string, number> = {};
    for (const app of apps ?? []) {
      const st = String(app.status);
      applicationsByStatus[st] = (applicationsByStatus[st] ?? 0) + 1;
    }

    return {
      scope: "student",
      enrolledCoursesCount: enrRows.length,
      averageProgressPercent: avgProgress,
      gradedAssignmentsAverageScore: avgScore,
      earnedCertificatesCount: certCount ?? 0,
      applicationsByStatus,
    };
  }

  async getCollegeAdminAnalytics(
    collegeId: string
  ): Promise<CollegeAdminAnalyticsDTO> {
    const admin = getSupabaseAdminClient();
    const { data: students, error: studentsError } = await admin
      .from("student_profiles")
      .select("user_id, verification_status")
      .eq("college_id", collegeId);

    if (studentsError) {
      throw new Error(`Failed to load college students: ${studentsError.message}`);
    }

    const rows = students ?? [];
    const verifiedStudentsCount = rows.filter(
      (r) => r.verification_status === "verified"
    ).length;
    const pendingStudentsCount = rows.filter(
      (r) => r.verification_status === "pending_review"
    ).length;

    const studentIds = rows.map((r) => r.user_id as string);
    if (studentIds.length === 0) {
      return {
        scope: "college_admin",
        collegeId,
        verifiedStudentsCount: 0,
        pendingStudentsCount: 0,
        completedEnrollmentsCount: 0,
        totalApplicationsCount: 0,
        offeredCount: 0,
      };
    }

    const [{ count: completedCount, error: completedError }, { data: apps, error: appsError }] =
      await Promise.all([
        admin
          .from("enrollments")
          .select("id", { count: "exact", head: true })
          .in("student_id", studentIds)
          .eq("status", "completed"),
        admin
          .from("opportunity_applications")
          .select("status")
          .in("student_id", studentIds),
      ]);

    if (completedError || appsError) {
      throw new Error(
        `Failed to load college analytics: ${(completedError ?? appsError)?.message}`
      );
    }

    const appRows = apps ?? [];
    return {
      scope: "college_admin",
      collegeId,
      verifiedStudentsCount,
      pendingStudentsCount,
      completedEnrollmentsCount: completedCount ?? 0,
      totalApplicationsCount: appRows.length,
      offeredCount: appRows.filter((a) => a.status === "offered").length,
    };
  }

  async getPlatformAnalytics(): Promise<PlatformAnalyticsDTO> {
    const admin = getSupabaseAdminClient();
    const [
      usersCount,
      verifiedCount,
      partnerColleges,
      nonPartnerColleges,
      activeEnrollments,
      capturedTx,
      issuedCerts,
      offersCount,
    ] = await Promise.all([
      admin.from("profiles").select("id", { count: "exact", head: true }),
      admin
        .from("student_profiles")
        .select("id", { count: "exact", head: true })
        .eq("verification_status", "verified"),
      admin
        .from("colleges")
        .select("id", { count: "exact", head: true })
        .eq("is_partner", true),
      admin
        .from("colleges")
        .select("id", { count: "exact", head: true })
        .eq("is_partner", false),
      admin
        .from("enrollments")
        .select("id", { count: "exact", head: true })
        .in("status", ["active", "completed"]),
      admin
        .from("payment_transactions")
        .select("amount_paise")
        .eq("status", "captured"),
      admin
        .from("certificates")
        .select("id", { count: "exact", head: true })
        .eq("status", "issued"),
      admin
        .from("opportunity_applications")
        .select("id", { count: "exact", head: true })
        .eq("status", "offered"),
    ]);

    const grossCapturedRevenuePaise = (capturedTx.data ?? []).reduce(
      (sum, tx) => sum + Number(tx.amount_paise ?? 0),
      0
    );

    return {
      scope: "platform",
      totalUsersCount: usersCount.count ?? 0,
      verifiedStudentsCount: verifiedCount.count ?? 0,
      partnerCollegesCount: partnerColleges.count ?? 0,
      nonPartnerCollegesCount: nonPartnerColleges.count ?? 0,
      activeEnrollmentsCount: activeEnrollments.count ?? 0,
      grossCapturedRevenuePaise,
      issuedCertificatesCount: issuedCerts.count ?? 0,
      placementOffersCount: offersCount.count ?? 0,
    };
  }
}

export const defaultAnalyticsRepository = new SupabaseAnalyticsRepository();
