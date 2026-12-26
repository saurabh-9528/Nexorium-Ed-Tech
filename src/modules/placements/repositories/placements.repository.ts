import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type { CollegePlacementSummaryDTO } from "@/modules/placements/types/placements.types";

export interface PlacementsRepository {
  getCollegePlacementSummary(collegeId: string): Promise<CollegePlacementSummaryDTO>;
}

export class SupabasePlacementsRepository implements PlacementsRepository {
  async getCollegePlacementSummary(
    collegeId: string
  ): Promise<CollegePlacementSummaryDTO> {
    const admin = getSupabaseAdminClient();
    const { data: students, error: studentsError } = await admin
      .from("student_profiles")
      .select("user_id")
      .eq("college_id", collegeId);

    if (studentsError) {
      throw new Error(`Failed to load college students: ${studentsError.message}`);
    }

    const studentIds = (students ?? []).map((s) => s.user_id as string);
    if (studentIds.length === 0) {
      return {
        collegeId,
        totalApplications: 0,
        shortlistedCount: 0,
        interviewingCount: 0,
        offeredCount: 0,
      };
    }

    const { data: apps, error: appsError } = await admin
      .from("opportunity_applications")
      .select("status")
      .in("student_id", studentIds);

    if (appsError) {
      throw new Error(`Failed to load college placement applications: ${appsError.message}`);
    }

    const rows = apps ?? [];
    return {
      collegeId,
      totalApplications: rows.length,
      shortlistedCount: rows.filter((r) => r.status === "shortlisted").length,
      interviewingCount: rows.filter((r) => r.status === "interviewing").length,
      offeredCount: rows.filter((r) => r.status === "offered").length,
    };
  }
}

export const defaultPlacementsRepository = new SupabasePlacementsRepository();
