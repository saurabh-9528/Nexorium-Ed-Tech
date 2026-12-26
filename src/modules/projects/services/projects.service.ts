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
import {
  emitProjectMemberJoinedEvent,
  emitProjectMilestoneCreatedEvent,
  emitProjectMilestoneReviewedEvent,
  emitProjectMilestoneSubmittedEvent,
  type BusinessEventProducerDeps,
} from "@/modules/notifications/events";

export interface ProjectsServiceDeps {
  repo: ProjectsRepository;
  audit: typeof writeAuditLog;
  notificationDeps?: BusinessEventProducerDeps;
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

  if (project.status !== "open") {
    throw new ApiError(
      422,
      "UNPROCESSABLE_ENTITY",
      "This project is no longer open for new team members."
    );
  }

  const verificationStatus = await deps.repo.getStudentVerificationStatus(actor.userId);
  if (verificationStatus !== "verified") {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Verified student status is required to join a project team."
    );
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

  await emitProjectMemberJoinedEvent(
    {
      memberRowId: added.id,
      projectId,
      projectTitle: project.title,
      studentId: actor.userId,
      mentorId: project.mentorId,
    },
    deps.notificationDeps
  );

  return added;
}

async function canManageProject(
  actor: AuthenticatedContext,
  project: { mentorId: string | null; createdBy: string; courseId: string | null },
  repo: ProjectsRepository
): Promise<boolean> {
  if (
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin")
  ) {
    return true;
  }
  if (project.mentorId === actor.userId && actor.activeRoles.includes("mentor")) {
    return true;
  }
  if (actor.activeRoles.includes("instructor")) {
    if (project.createdBy === actor.userId) {
      return true;
    }
    if (project.courseId && repo.getCourseInstructorId) {
      const courseInstructorId = await repo.getCourseInstructorId(project.courseId);
      if (courseInstructorId && courseInstructorId === actor.userId) {
        return true;
      }
    }
  }
  if (actor.activeRoles.includes("mentor") && project.createdBy === actor.userId) {
    return true;
  }
  return false;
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

  const authorized = await canManageProject(actor, project, deps.repo);
  if (!authorized) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only the assigned mentor, owning course instructor, or admin can add milestones."
    );
  }

  const created = await deps.repo.createMilestone(projectId, input);
  await emitProjectMilestoneCreatedEvent(
    {
      milestoneId: created.id,
      projectId,
      milestoneTitle: created.title,
    },
    deps.notificationDeps
  );
  return created;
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

  const project = await deps.repo.getProjectById(milestone.projectId);
  if (!project || project.status === "archived") {
    throw new ApiError(404, "NOT_FOUND", "Project not found or archived.");
  }

  const members = await deps.repo.listProjectMembers(milestone.projectId);
  if (!members.some((m) => m.studentId === actor.userId)) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only project team members can submit milestone work."
    );
  }

  const updated = await deps.repo.submitMilestoneUrl(milestoneId, submissionUrl);
  const reviewerId =
    project.mentorId ??
    (project.createdBy !== actor.userId ? project.createdBy : null);
  await emitProjectMilestoneSubmittedEvent(
    {
      milestoneId: updated.id,
      projectId: updated.projectId,
      milestoneTitle: updated.title,
      recipientReviewerId: reviewerId,
      submittedVersion: updated.updatedAt.replace(/[^a-zA-Z0-9_.-]/g, "-"),
    },
    deps.notificationDeps
  );
  return updated;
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

  const authorized = await canManageProject(actor, project, deps.repo);
  if (!authorized) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only the assigned mentor, owning course instructor, or admin can review milestones."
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

  await emitProjectMilestoneReviewedEvent(
    {
      milestoneId: updated.id,
      projectId: project.id,
      milestoneTitle: updated.title,
      decision,
      reviewVersion: updated.updatedAt.replace(/[^a-zA-Z0-9_.-]/g, "-"),
    },
    deps.notificationDeps
  );

  return updated;
}
