import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  AssignmentDTO,
  SubmissionDTO,
  SubmissionStatus,
} from "@/modules/assessments/types/assessments.types";
import type { CreateAssignmentInput } from "@/modules/assessments/schemas/assessments.schema";

export const SUBMISSION_BUCKET = "assignment-submissions";

function mapAssignmentRow(row: Record<string, unknown>): AssignmentDTO {
  return {
    id: row.id as string,
    courseId: row.course_id as string,
    moduleId: (row.module_id as string | null) ?? null,
    title: row.title as string,
    instructions: row.instructions as string,
    dueAt: (row.due_at as string | null) ?? null,
    maxScore: Number(row.max_score),
    allowFileUpload: Boolean(row.allow_file_upload),
    createdBy: row.created_by as string,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

function mapSubmissionRow(row: Record<string, unknown>): SubmissionDTO {
  return {
    id: row.id as string,
    assignmentId: row.assignment_id as string,
    studentId: row.student_id as string,
    submissionText: (row.submission_text as string | null) ?? null,
    fileStoragePath: (row.file_storage_path as string | null) ?? null,
    status: row.status as SubmissionStatus,
    score: row.score !== null && row.score !== undefined ? Number(row.score) : null,
    feedback: (row.feedback as string | null) ?? null,
    gradedBy: (row.graded_by as string | null) ?? null,
    submittedAt: row.submitted_at as string,
    gradedAt: (row.graded_at as string | null) ?? null,
  };
}

export interface AssessmentsRepository {
  getCourseOwnershipInfo(
    courseId: string
  ): Promise<{ id: string; instructorId: string } | null>;
  isStudentEnrolled(courseId: string, studentId: string): Promise<boolean>;
  createAssignment(
    courseId: string,
    createdBy: string,
    input: CreateAssignmentInput
  ): Promise<AssignmentDTO>;
  listCourseAssignments(courseId: string): Promise<AssignmentDTO[]>;
  getAssignmentById(assignmentId: string): Promise<AssignmentDTO | null>;
  getSubmission(
    assignmentId: string,
    studentId: string
  ): Promise<SubmissionDTO | null>;
  getSubmissionById(submissionId: string): Promise<SubmissionDTO | null>;
  upsertSubmission(params: {
    assignmentId: string;
    studentId: string;
    submissionText: string | null;
    fileStoragePath: string | null;
  }): Promise<SubmissionDTO>;
  listSubmissionsForAssignment(assignmentId: string): Promise<SubmissionDTO[]>;
  gradeSubmission(
    submissionId: string,
    params: {
      status: "graded" | "resubmission_requested";
      score: number | null;
      feedback: string;
      gradedBy: string;
    }
  ): Promise<SubmissionDTO>;
  uploadSubmissionFile(
    storagePath: string,
    buffer: Buffer,
    contentType: string
  ): Promise<void>;
}

export class SupabaseAssessmentsRepository implements AssessmentsRepository {
  async getCourseOwnershipInfo(courseId: string) {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("courses")
      .select("id, instructor_id")
      .eq("id", courseId)
      .maybeSingle();

    if (!data) return null;
    return { id: data.id as string, instructorId: data.instructor_id as string };
  }

  async isStudentEnrolled(courseId: string, studentId: string): Promise<boolean> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("enrollments")
      .select("id")
      .eq("course_id", courseId)
      .eq("student_id", studentId)
      .in("status", ["active", "completed"])
      .maybeSingle();

    return Boolean(data);
  }

  async createAssignment(
    courseId: string,
    createdBy: string,
    input: CreateAssignmentInput
  ): Promise<AssignmentDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("assignments")
      .insert({
        course_id: courseId,
        module_id: input.moduleId ?? null,
        title: input.title,
        instructions: input.instructions,
        due_at: input.dueAt ?? null,
        max_score: input.maxScore,
        allow_file_upload: input.allowFileUpload,
        created_by: createdBy,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to create assignment: ${error?.message ?? "unknown"}`);
    }
    return mapAssignmentRow(data as Record<string, unknown>);
  }

  async listCourseAssignments(courseId: string): Promise<AssignmentDTO[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("assignments")
      .select("*")
      .eq("course_id", courseId)
      .order("created_at", { ascending: true });

    if (error) {
      throw new Error(`Failed to list assignments: ${error.message}`);
    }
    return (data ?? []).map((r) => mapAssignmentRow(r as Record<string, unknown>));
  }

  async getAssignmentById(assignmentId: string): Promise<AssignmentDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("assignments")
      .select("*")
      .eq("id", assignmentId)
      .maybeSingle();

    return data ? mapAssignmentRow(data as Record<string, unknown>) : null;
  }

  async getSubmission(
    assignmentId: string,
    studentId: string
  ): Promise<SubmissionDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("submissions")
      .select("*")
      .eq("assignment_id", assignmentId)
      .eq("student_id", studentId)
      .maybeSingle();

    return data ? mapSubmissionRow(data as Record<string, unknown>) : null;
  }

  async getSubmissionById(submissionId: string): Promise<SubmissionDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("submissions")
      .select("*")
      .eq("id", submissionId)
      .maybeSingle();

    return data ? mapSubmissionRow(data as Record<string, unknown>) : null;
  }

  async upsertSubmission(params: {
    assignmentId: string;
    studentId: string;
    submissionText: string | null;
    fileStoragePath: string | null;
  }): Promise<SubmissionDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("submissions")
      .upsert(
        {
          assignment_id: params.assignmentId,
          student_id: params.studentId,
          submission_text: params.submissionText,
          file_storage_path: params.fileStoragePath,
          status: "submitted",
          submitted_at: new Date().toISOString(),
        },
        { onConflict: "assignment_id,student_id" }
      )
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to save submission: ${error?.message ?? "unknown"}`);
    }
    return mapSubmissionRow(data as Record<string, unknown>);
  }

  async listSubmissionsForAssignment(assignmentId: string): Promise<SubmissionDTO[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("submissions")
      .select("*")
      .eq("assignment_id", assignmentId)
      .order("submitted_at", { ascending: false });

    if (error) {
      throw new Error(`Failed to list submissions: ${error.message}`);
    }
    return (data ?? []).map((r) => mapSubmissionRow(r as Record<string, unknown>));
  }

  async gradeSubmission(
    submissionId: string,
    params: {
      status: "graded" | "resubmission_requested";
      score: number | null;
      feedback: string;
      gradedBy: string;
    }
  ): Promise<SubmissionDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("submissions")
      .update({
        status: params.status,
        score: params.score,
        feedback: params.feedback,
        graded_by: params.gradedBy,
        graded_at: new Date().toISOString(),
      })
      .eq("id", submissionId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to grade submission: ${error?.message ?? "unknown"}`);
    }
    return mapSubmissionRow(data as Record<string, unknown>);
  }

  async uploadSubmissionFile(
    storagePath: string,
    buffer: Buffer,
    contentType: string
  ): Promise<void> {
    const admin = getSupabaseAdminClient();
    const { error } = await admin.storage
      .from(SUBMISSION_BUCKET)
      .upload(storagePath, buffer, {
        contentType,
        upsert: false,
      });

    if (error) {
      throw new Error(`Submission file upload failed: ${error.message}`);
    }
  }
}

export const defaultAssessmentsRepository = new SupabaseAssessmentsRepository();
