import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import {
  buildSafeResumeStoragePath,
  validateResumePdfBuffer,
} from "@/shared/lib/file-validation";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import {
  defaultOpportunitiesRepository,
  type OpportunitiesRepository,
} from "@/modules/internships/repositories/opportunities.repository";
import { evaluateOpportunityEligibility } from "@/modules/internships/services/eligibility.service";
import type { CreateOpportunityInput } from "@/modules/internships/schemas/internships.schema";
import type {
  ApplicationStatus,
  OpportunityType,
  OpportunityWithEligibilityDTO,
} from "@/modules/internships/types/internships.types";
import {
  emitApplicationStatusChangedEvent,
  emitApplicationSubmittedEvent,
  type BusinessEventProducerDeps,
} from "@/modules/notifications/events";

export interface CareerServiceDeps {
  repo: OpportunitiesRepository;
  audit: typeof writeAuditLog;
  notificationDeps?: BusinessEventProducerDeps;
}

const defaultDeps: CareerServiceDeps = {
  repo: defaultOpportunitiesRepository,
  audit: writeAuditLog,
};

export async function createOpportunity(
  actor: AuthenticatedContext,
  type: OpportunityType,
  input: CreateOpportunityInput,
  meta: RequestMeta,
  deps: CareerServiceDeps = defaultDeps
) {
  const canPost =
    actor.activeRoles.includes("partner") ||
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");
  if (!canPost) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Partner or admin role is required to post opportunities."
    );
  }

  if (input.targetCollegeId) {
    const exists = await deps.repo.collegeExistsAndActive(input.targetCollegeId);
    if (!exists) {
      throw new ApiError(404, "NOT_FOUND", "Target college not found or inactive.");
    }
  }

  const created = await deps.repo.createOpportunity(actor.userId, type, input);

  await deps.audit({
    actorId: actor.userId,
    actorRole: actor.activeRoles[0] ?? "partner",
    action: `career.${type}.created`,
    targetType: "opportunity",
    targetId: created.id,
    metadata: {
      organizationName: created.organizationName,
      targetCollegeId: created.targetCollegeId,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return created;
}

export async function listOpportunitiesForViewer(
  viewer: AuthenticatedContext,
  type: OpportunityType,
  deps: CareerServiceDeps = defaultDeps
): Promise<OpportunityWithEligibilityDTO[]> {
  const opportunities = await deps.repo.listOpenOpportunities(type);
  const isStudent = viewer.activeRoles.includes("student");
  const studentProfile = isStudent
    ? await deps.repo.getStudentEligibilityProfile(viewer.userId)
    : null;

  return opportunities.map((opp) => {
    if (!isStudent) {
      return { ...opp, isEligible: true, ineligibilityReasons: [] };
    }
    const evalResult = evaluateOpportunityEligibility(opp, studentProfile);
    return {
      ...opp,
      isEligible: evalResult.isEligible,
      ineligibilityReasons: evalResult.reasons,
    };
  });
}

export async function applyToOpportunity(
  actor: AuthenticatedContext,
  opportunityId: string,
  expectedType: OpportunityType,
  resumeFile: { buffer: Buffer; mimeType: string },
  coverNote: string | null,
  meta: RequestMeta,
  deps: CareerServiceDeps = defaultDeps
) {
  if (!actor.activeRoles.includes("student")) {
    throw new ApiError(403, "FORBIDDEN", "Student role is required to apply.");
  }

  const opportunity = await deps.repo.getOpportunityById(opportunityId);
  if (!opportunity || opportunity.opportunityType !== expectedType) {
    throw new ApiError(404, "NOT_FOUND", "Opportunity not found.");
  }

  const studentProfile = await deps.repo.getStudentEligibilityProfile(actor.userId);
  const eligibility = evaluateOpportunityEligibility(opportunity, studentProfile);
  if (!eligibility.isEligible) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      eligibility.reasons[0] ?? "You are not eligible for this opportunity.",
      { reasons: eligibility.reasons }
    );
  }

  const existing = await deps.repo.getExistingApplication(
    opportunityId,
    actor.userId
  );
  if (existing) {
    throw new ApiError(
      409,
      "CONFLICT",
      "You have already applied to this opportunity."
    );
  }

  const validatedResume = validateResumePdfBuffer(
    resumeFile.buffer,
    resumeFile.mimeType
  );
  const storagePath = buildSafeResumeStoragePath(actor.userId);
  await deps.repo.uploadResumeToStorage(storagePath, validatedResume.buffer);

  const created = await deps.repo.createApplication({
    opportunityId,
    studentId: actor.userId,
    resumeStoragePath: storagePath,
    coverNote,
  });

  await deps.audit({
    actorId: actor.userId,
    actorRole: "student",
    action: "career.application.submitted",
    targetType: "opportunity_application",
    targetId: created.id,
    metadata: { opportunityId, opportunityType: expectedType },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  await emitApplicationSubmittedEvent(
    {
      applicationId: created.id,
      opportunityId,
      opportunityType: expectedType,
      opportunityTitle: opportunity.title,
      partnerId: opportunity.partnerId,
      studentId: actor.userId,
    },
    deps.notificationDeps
  );

  return created;
}

export async function listPartnerOpportunityApplications(
  actor: AuthenticatedContext,
  opportunityId: string,
  deps: CareerServiceDeps = defaultDeps
) {
  const opportunity = await deps.repo.getOpportunityById(opportunityId);
  if (!opportunity) {
    throw new ApiError(404, "NOT_FOUND", "Opportunity not found.");
  }

  const isAdmin =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");
  const isOwnerPartner =
    actor.activeRoles.includes("partner") && opportunity.partnerId === actor.userId;

  if (!isAdmin && !isOwnerPartner) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "You are not authorized to view applications for this opportunity."
    );
  }

  return deps.repo.listApplicationsForOpportunity(opportunityId);
}

export async function updateApplicationStatus(
  actor: AuthenticatedContext,
  applicationId: string,
  status: ApplicationStatus,
  partnerNotes: string | null,
  meta: RequestMeta,
  deps: CareerServiceDeps = defaultDeps
) {
  const application = await deps.repo.getApplicationById(applicationId);
  if (!application) {
    throw new ApiError(404, "NOT_FOUND", "Application not found.");
  }

  const opportunity = await deps.repo.getOpportunityById(application.opportunityId);
  if (!opportunity) {
    throw new ApiError(404, "NOT_FOUND", "Opportunity not found.");
  }

  const isAdmin =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");
  const isOwnerPartner =
    actor.activeRoles.includes("partner") && opportunity.partnerId === actor.userId;

  if (!isAdmin && !isOwnerPartner) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "You are not authorized to update applications for this opportunity."
    );
  }

  const updated = await deps.repo.updateApplicationStatus(
    applicationId,
    status,
    partnerNotes
  );

  await deps.audit({
    actorId: actor.userId,
    actorRole: isAdmin ? "admin" : "partner",
    action: "career.application.status_updated",
    targetType: "opportunity_application",
    targetId: applicationId,
    metadata: {
      opportunityId: opportunity.id,
      fromStatus: application.status,
      toStatus: status,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  if (application.status !== status) {
    await emitApplicationStatusChangedEvent(
      {
        applicationId,
        opportunityType: opportunity.opportunityType,
        opportunityTitle: opportunity.title,
        studentId: application.studentId,
        fromStatus: application.status,
        toStatus: status,
      },
      deps.notificationDeps
    );
  }

  return updated;
}
