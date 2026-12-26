export type EnrollmentStatus = "active" | "completed" | "revoked";

export interface EnrollmentDTO {
  id: string;
  studentId: string;
  courseId: string;
  status: EnrollmentStatus;
  progressPercent: number;
  enrolledAt: string;
  completedAt: string | null;
}

export interface EnrollmentWithCourseDTO extends EnrollmentDTO {
  courseTitle: string;
  courseSlug: string;
  courseLevel: string;
}

export interface LessonPlaybackProgressDTO {
  lessonId: string;
  enrollmentId: string;
  lastPositionSeconds: number;
  isCompleted: boolean;
  completedAt: string | null;
  updatedAt: string;
}
