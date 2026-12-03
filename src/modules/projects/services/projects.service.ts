import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import {
  defaultProjectsRepository,
  type ProjectsRepository,
} from "@/modules/projects/repositories/projects.repository";
import type {
  CreateMilestoneInput,
  CreateProjectInput,
} from "@/modules/projects/schemas/projects.schema";

export interface ProjectsServiceDeps {
  repo: ProjectsRepository;
  audit: typeof writeAuditLog;
}

const defaultDeps: ProjectsServiceDeps = {
  repo: defaultProjectsRepository,
  audit: writeAuditLog,
};

export async function listProjects(deps: ProjectsServiceDeps = defaultDeps) {
  return deps.repo.listProjectsWithDetails();
}

export async function createProject(
  actor: AuthenticatedContext,
  input: CreateProjectInput,
  meta: RequestMeta,
  deps: ProjectsServiceDeps = defaultDeps
) {
  const isStaff =
    actor.activeRoles.includes("mentor") ||
    actor.activeRoles.includes("instructor") ||
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");

  if (!isStaff) {
    if (!actor.activeRoles.includes("student") || !input.mentorId) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Mentor/instructor role or an assigned mentorId for verified capstone teams is required."
      );
    }
    const verStatus = await deps.repo.getStudentVerificationStatus(actor.userId);
    if (verStatus !== "verified") {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Verified student status is required to create a capstone project."
      );
    }
  }

  const mentorId =
    input.mentorId ??
    (actor.activeRoles.includes("mentor") ? actor.userId : null);

  const created = await deps.repo.createProject(actor.userId, {
    ...input,
    mentorId,
  });

  await deps.audit({
    actorId: actor.userId,
    actorRole: actor.activeRoles[0] ?? "mentor",
    action: "project.created",
    targetType: "project",
    targetId: created.id,
    metadata: { domain: created.domain, maxTeamSize: created.maxTeamSize },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return created;
}

export async function joinProjectTeam(
  actor: AuthenticatedContext,
  projectId: string,
  meta: RequestMeta,
  deps: ProjectsServiceDeps = defaultDeps
) {
  if (!actor.activeRoles.includes("student")) {
    throw new ApiError(403, "FORBIDDEN", "Student role is required to join a project.");
  }

  const project = await deps.repo.getProjectById(projectId);
  if (!project || project.status === "archived") {
    throw new ApiError(404, "NOT_FOUND", "Project not found or archived.");
  }

  const members = await deps.repo.listProjectMembers(projectId);
  if (members.some((m) => m.studentId === actor.userId)) {
    throw new ApiError(409, "CONFLICT", "You are already a member of this project.");
  }

  if (members.length >= project.maxTeamSize) {
    throw new ApiError(
      422,
      "UNPROCESSABLE_ENTITY",
      "Project team has reached maximum capacity."
    );
  }

  const roleInTeam = members.length === 0 ? "lead" : "member";
  const added = await deps.repo.addProjectMember(
    projectId,
    actor.userId,
    roleInTeam
  );

  await deps.audit({
    actorId: actor.userId,
    actorRole: "student",
    action: "project.member.joined",
    targetType: "project",
    targetId: projectId,
    metadata: { roleInTeam },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return added;
}

export async function createMilestone(
  actor: AuthenticatedContext,
  projectId: string,
  input: CreateMilestoneInput,
  deps: ProjectsServiceDeps = defaultDeps
) {
  const project = await deps.repo.getProjectById(projectId);
  if (!project) {
    throw new ApiError(404, "NOT_FOUND", "Project not found.");
  }

  const isAdminOrStaff =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin") ||
    actor.activeRoles.includes("instructor") ||
    project.mentorId === actor.userId ||
    project.createdBy === actor.userId;

  if (!isAdminOrStaff) {
    throw new ApiError(403, "FORBIDDEN", "Not authorized to add milestones.");
  }

  return deps.repo.createMilestone(projectId, input);
}

export async function submitMilestoneWork(
  actor: AuthenticatedContext,
  milestoneId: string,
  submissionUrl: string,
  deps: ProjectsServiceDeps = defaultDeps
) {
  const milestone = await deps.repo.getMilestoneById(milestoneId);
  if (!milestone) {
    throw new ApiError(404, "NOT_FOUND", "Milestone not found.");
  }

  const members = await deps.repo.listProjectMembers(milestone.projectId);
  if (!members.some((m) => m.studentId === actor.userId)) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only project team members can submit milestone work."
    );
  }

  return deps.repo.submitMilestoneUrl(milestoneId, submissionUrl);
}

export async function reviewMilestone(
  actor: AuthenticatedContext,
  milestoneId: string,
  decision: "approved" | "changes_requested",
  feedback: string,
  meta: RequestMeta,
  deps: ProjectsServiceDeps = defaultDeps
) {
  const milestone = await deps.repo.getMilestoneById(milestoneId);
  if (!milestone) {
    throw new ApiError(404, "NOT_FOUND", "Milestone not found.");
  }

  const project = await deps.repo.getProjectById(milestone.projectId);
  if (!project) {
    throw new ApiError(404, "NOT_FOUND", "Project not found.");
  }

  const isAdmin =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");
  const isAssignedMentor =
    actor.activeRoles.includes("mentor") && project.mentorId === actor.userId;
  const isInstructor = actor.activeRoles.includes("instructor");

  if (!isAdmin && !isAssignedMentor && !isInstructor) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only the assigned mentor, instructor, or admin can review milestones."
    );
  }

  const updated = await deps.repo.reviewMilestone(milestoneId, {
    status: decision,
    mentorFeedback: feedback,
    reviewedBy: actor.userId,
  });

  await deps.audit({
    actorId: actor.userId,
    actorRole: actor.activeRoles[0] ?? "mentor",
    action: "project.milestone.reviewed",
    targetType: "project_milestone",
    targetId: milestoneId,
    metadata: { projectId: project.id, decision },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return updated;
}
