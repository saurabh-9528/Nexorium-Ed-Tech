export type CourseLevel = "beginner" | "intermediate" | "advanced";
export type CourseStatus = "draft" | "published" | "archived";
export type LessonContentType = "video" | "article" | "resource";

export interface CourseDTO {
  id: string;
  title: string;
  slug: string;
  subtitle: string | null;
  description: string;
  level: CourseLevel;
  pricePaise: number;
  requiresVerifiedStudent: boolean;
  status: CourseStatus;
  instructorId: string;
  createdAt: string;
  updatedAt: string;
}

export interface LessonDTO {
  id: string;
  moduleId: string;
  title: string;
  contentType: LessonContentType;
  markdownContent: string | null;
  muxPlaybackId: string | null;
  playbackUrl: string | null;
  isFreePreview: boolean;
  durationSeconds: number;
  sortOrder: number;
  isLocked: boolean;
}

export interface CourseModuleDTO {
  id: string;
  courseId: string;
  title: string;
  sortOrder: number;
  lessons: LessonDTO[];
}

export interface CourseDetailDTO extends CourseDTO {
  modules: CourseModuleDTO[];
}
