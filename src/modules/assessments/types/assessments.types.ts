export type SubmissionStatus =
  | "submitted"
  | "graded"
  | "resubmission_requested";

export interface AssignmentDTO {
  id: string;
  courseId: string;
  moduleId: string | null;
  title: string;
  instructions: string;
  dueAt: string | null;
  maxScore: number;
  allowFileUpload: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SubmissionDTO {
  id: string;
  assignmentId: string;
  studentId: string;
  submissionText: string | null;
  fileStoragePath: string | null;
  status: SubmissionStatus;
  score: number | null;
  feedback: string | null;
  gradedBy: string | null;
  submittedAt: string;
  gradedAt: string | null;
}

/**
 * Student-safe submission view returned by GET /api/v1/assessments/[assignmentId]/submission/me
 * and hydrated into My Learning. Excludes internal storage paths and grader PII.
 */
export interface StudentSubmissionViewDTO {
  id: string;
  assignmentId: string;
  assignmentTitle: string;
  assignmentInstructions: string;
  dueAt: string | null;
  maxScore: number;
  status: SubmissionStatus;
  submissionText: string | null;
  hasFile: boolean;
  submittedFileName: string | null;
  score: number | null;
  percentage: number | null;
  feedback: string | null;
  submittedAt: string;
  gradedAt: string | null;
  canResubmit: boolean;
}

export interface StudentAssignmentSubmissionResponse {
  assignmentId: string;
  assignmentTitle: string;
  assignmentInstructions: string;
  dueAt: string | null;
  maxScore: number;
  allowFileUpload: boolean;
  submission: StudentSubmissionViewDTO | null;
  canSubmit: boolean;
}

export interface SubmissionFileAccessDTO {
  assignmentId: string;
  fileName: string;
  url: string;
  expiresAt: string;
}

export interface SubmissionCountsDTO {
  total: number;
  pending: number;
  graded: number;
  resubmissionRequested: number;
}
