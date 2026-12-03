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
