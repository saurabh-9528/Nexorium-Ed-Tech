export type ProjectDifficulty = "beginner" | "intermediate" | "advanced";
export type ProjectStatus = "open" | "in_progress" | "completed" | "archived";
export type TeamRole = "lead" | "member";
export type MilestoneStatus =
  | "pending"
  | "submitted"
  | "approved"
  | "changes_requested";

export interface ProjectDTO {
  id: string;
  title: string;
  description: string;
  domain: string;
  difficulty: ProjectDifficulty;
  maxTeamSize: number;
  mentorId: string | null;
  courseId: string | null;
  status: ProjectStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMemberDTO {
  id: string;
  projectId: string;
  studentId: string;
  roleInTeam: TeamRole;
  joinedAt: string;
}

export interface ProjectMilestoneDTO {
  id: string;
  projectId: string;
  title: string;
  description: string;
  dueAt: string | null;
  submissionUrl: string | null;
  status: MilestoneStatus;
  mentorFeedback: string | null;
  reviewedBy: string | null;
  updatedAt: string;
}

export interface ProjectWithDetailsDTO extends ProjectDTO {
  members: ProjectMemberDTO[];
  milestones: ProjectMilestoneDTO[];
}
