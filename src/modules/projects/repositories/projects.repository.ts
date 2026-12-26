import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  MilestoneStatus,
  ProjectDifficulty,
  ProjectDTO,
  ProjectMemberDTO,
  ProjectMilestoneDTO,
  ProjectStatus,
  ProjectWithDetailsDTO,
  TeamRole,
} from "@/modules/projects/types/projects.types";
import type {
  CreateMilestoneInput,
  CreateProjectInput,
} from "@/modules/projects/schemas/projects.schema";

function mapProjectRow(row: Record<string, unknown>): ProjectDTO {
  return {
    id: row.id as string,
    title: row.title as string,
    description: row.description as string,
    domain: row.domain as string,
    difficulty: row.difficulty as ProjectDifficulty,
    maxTeamSize: Number(row.max_team_size),
    mentorId: (row.mentor_id as string | null) ?? null,
    courseId: (row.course_id as string | null) ?? null,
    status: row.status as ProjectStatus,
    createdBy: row.created_by as string,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

function mapMemberRow(row: Record<string, unknown>): ProjectMemberDTO {
  return {
    id: row.id as string,
    projectId: row.project_id as string,
    studentId: row.student_id as string,
    roleInTeam: row.role_in_team as TeamRole,
    joinedAt: row.joined_at as string,
  };
}

function mapMilestoneRow(row: Record<string, unknown>): ProjectMilestoneDTO {
  return {
    id: row.id as string,
    projectId: row.project_id as string,
    title: row.title as string,
    description: row.description as string,
    dueAt: (row.due_at as string | null) ?? null,
    submissionUrl: (row.submission_url as string | null) ?? null,
    status: row.status as MilestoneStatus,
    mentorFeedback: (row.mentor_feedback as string | null) ?? null,
    reviewedBy: (row.reviewed_by as string | null) ?? null,
    updatedAt: row.updated_at as string,
  };
}

export interface ProjectsRepository {
  listProjectsWithDetails(): Promise<ProjectWithDetailsDTO[]>;
  getProjectById(projectId: string): Promise<ProjectDTO | null>;
  getCourseInstructorId?(courseId: string): Promise<string | null>;
  getStudentVerificationStatus(studentId: string): Promise<string | null>;
  createProject(createdBy: string, input: CreateProjectInput): Promise<ProjectDTO>;
  listProjectMembers(projectId: string): Promise<ProjectMemberDTO[]>;
  addProjectMember(
    projectId: string,
    studentId: string,
    roleInTeam: TeamRole
  ): Promise<ProjectMemberDTO>;
  createMilestone(
    projectId: string,
    input: CreateMilestoneInput
  ): Promise<ProjectMilestoneDTO>;
  getMilestoneById(milestoneId: string): Promise<ProjectMilestoneDTO | null>;
  submitMilestoneUrl(
    milestoneId: string,
    submissionUrl: string
  ): Promise<ProjectMilestoneDTO>;
  reviewMilestone(
    milestoneId: string,
    params: {
      status: "approved" | "changes_requested";
      mentorFeedback: string;
      reviewedBy: string;
    }
  ): Promise<ProjectMilestoneDTO>;
}

export class SupabaseProjectsRepository implements ProjectsRepository {
  async listProjectsWithDetails(): Promise<ProjectWithDetailsDTO[]> {
    const admin = getSupabaseAdminClient();
    const { data: projects, error } = await admin
      .from("projects")
      .select("*")
      .in("status", ["open", "in_progress", "completed"])
      .order("created_at", { ascending: false });

    if (error) {
      throw new Error(`Failed to list projects: ${error.message}`);
    }

    const projectIds = (projects ?? []).map((p) => p.id as string);
    if (projectIds.length === 0) return [];

    const [{ data: members, error: membersError }, { data: milestones, error: milestonesError }] =
      await Promise.all([
        admin.from("project_members").select("*").in("project_id", projectIds),
        admin.from("project_milestones").select("*").in("project_id", projectIds),
      ]);

    if (membersError) {
      throw new Error(`Failed to load project members: ${membersError.message}`);
    }
    if (milestonesError) {
      throw new Error(`Failed to load project milestones: ${milestonesError.message}`);
    }

    const mappedMembers = (members ?? []).map((m) =>
      mapMemberRow(m as Record<string, unknown>)
    );
    const mappedMilestones = (milestones ?? []).map((ms) =>
      mapMilestoneRow(ms as Record<string, unknown>)
    );

    return (projects ?? []).map((p) => {
      const dto = mapProjectRow(p as Record<string, unknown>);
      return {
        ...dto,
        members: mappedMembers.filter((m) => m.projectId === dto.id),
        milestones: mappedMilestones.filter((ms) => ms.projectId === dto.id),
      };
    });
  }

  async getProjectById(projectId: string): Promise<ProjectDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("projects")
      .select("*")
      .eq("id", projectId)
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to load project: ${error.message}`);
    }
    return data ? mapProjectRow(data as Record<string, unknown>) : null;
  }

  async getCourseInstructorId(courseId: string): Promise<string | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("courses")
      .select("instructor_id")
      .eq("id", courseId)
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to load course instructor: ${error.message}`);
    }
    return (data?.instructor_id as string | undefined) ?? null;
  }

  async getStudentVerificationStatus(studentId: string): Promise<string | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("student_profiles")
      .select("verification_status")
      .eq("user_id", studentId)
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to check student verification status: ${error.message}`);
    }
    return (data?.verification_status as string | undefined) ?? null;
  }

  async createProject(
    createdBy: string,
    input: CreateProjectInput
  ): Promise<ProjectDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("projects")
      .insert({
        title: input.title,
        description: input.description,
        domain: input.domain,
        difficulty: input.difficulty,
        max_team_size: input.maxTeamSize,
        mentor_id: input.mentorId ?? null,
        course_id: input.courseId ?? null,
        created_by: createdBy,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to create project: ${error?.message ?? "unknown"}`);
    }
    return mapProjectRow(data as Record<string, unknown>);
  }

  async listProjectMembers(projectId: string): Promise<ProjectMemberDTO[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("project_members")
      .select("*")
      .eq("project_id", projectId)
      .order("joined_at", { ascending: true });

    if (error) {
      throw new Error(`Failed to list project members: ${error.message}`);
    }
    return (data ?? []).map((m) => mapMemberRow(m as Record<string, unknown>));
  }

  async addProjectMember(
    projectId: string,
    studentId: string,
    roleInTeam: TeamRole
  ): Promise<ProjectMemberDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("project_members")
      .insert({
        project_id: projectId,
        student_id: studentId,
        role_in_team: roleInTeam,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to join project: ${error?.message ?? "unknown"}`);
    }
    return mapMemberRow(data as Record<string, unknown>);
  }

  async createMilestone(
    projectId: string,
    input: CreateMilestoneInput
  ): Promise<ProjectMilestoneDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("project_milestones")
      .insert({
        project_id: projectId,
        title: input.title,
        description: input.description,
        due_at: input.dueAt ?? null,
        status: "pending",
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to create milestone: ${error?.message ?? "unknown"}`);
    }
    return mapMilestoneRow(data as Record<string, unknown>);
  }

  async getMilestoneById(
    milestoneId: string
  ): Promise<ProjectMilestoneDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("project_milestones")
      .select("*")
      .eq("id", milestoneId)
      .maybeSingle();

    return data ? mapMilestoneRow(data as Record<string, unknown>) : null;
  }

  async submitMilestoneUrl(
    milestoneId: string,
    submissionUrl: string
  ): Promise<ProjectMilestoneDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("project_milestones")
      .update({
        submission_url: submissionUrl,
        status: "submitted",
      })
      .eq("id", milestoneId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to submit milestone: ${error?.message ?? "unknown"}`);
    }
    return mapMilestoneRow(data as Record<string, unknown>);
  }

  async reviewMilestone(
    milestoneId: string,
    params: {
      status: "approved" | "changes_requested";
      mentorFeedback: string;
      reviewedBy: string;
    }
  ): Promise<ProjectMilestoneDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("project_milestones")
      .update({
        status: params.status,
        mentor_feedback: params.mentorFeedback,
        reviewed_by: params.reviewedBy,
      })
      .eq("id", milestoneId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to review milestone: ${error?.message ?? "unknown"}`);
    }
    return mapMilestoneRow(data as Record<string, unknown>);
  }
}

export const defaultProjectsRepository = new SupabaseProjectsRepository();
