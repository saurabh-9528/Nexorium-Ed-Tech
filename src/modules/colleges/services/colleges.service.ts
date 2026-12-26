import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import {
  defaultCollegesRepository,
  normalizeCollegeName,
  type CollegesRepository,
} from "@/modules/colleges/repositories/colleges.repository";
import type {
  CreateCollegeAdditionRequestInput,
  ReviewCollegeAdditionRequestInput,
  SearchCollegesQuery,
} from "@/modules/colleges/schemas/colleges.schema";
import type {
  ApprovedStudentRosterEntry,
  CollegeRequestStatus,
} from "@/modules/colleges/types/colleges.types";
import {
  emitCollegeRequestDecisionEvent,
  emitCollegeRequestSubmittedEvent,
  type BusinessEventProducerDeps,
} from "@/modules/notifications/events";

export interface CollegesServiceDeps {
  repo: CollegesRepository;
  audit: typeof writeAuditLog;
  notificationDeps?: BusinessEventProducerDeps;
}

const defaultDeps: CollegesServiceDeps = {
  repo: defaultCollegesRepository,
  audit: writeAuditLog,
};

export async function searchColleges(
  filters: SearchCollegesQuery,
  deps: CollegesServiceDeps = defaultDeps
) {
  return deps.repo.searchColleges(filters);
}

export async function submitCollegeAdditionRequest(
  userId: string,
  input: CreateCollegeAdditionRequestInput,
  meta: RequestMeta,
  deps: CollegesServiceDeps = defaultDeps
) {
  const normalized = normalizeCollegeName(input.collegeName);
  const existingCollege = await deps.repo.findMatchingCollege(
    normalized,
    input.state,
    input.district
  );
  if (existingCollege) {
    throw new ApiError(
      409,
      "CONFLICT",
      "This college already exists in the directory. Please select it directly."
    );
  }

  const existingPending = await deps.repo.findPendingRequestDuplicate(
    input.collegeName,
    input.state,
    input.district
  );
  if (existingPending) {
    return existingPending;
  }

  const created = await deps.repo.createAdditionRequest({
    requestedBy: userId,
    proposedName: input.collegeName,
    universityName: input.universityName,
    state: input.state,
    district: input.district,
    websiteUrl: input.websiteUrl ? input.websiteUrl : null,
    aisheCode: input.aisheCode ?? null,
  });

  await deps.audit({
    actorId: userId,
    actorRole: "student",
    action: "colleges.addition_request.submitted",
    targetType: "college_addition_request",
    targetId: created.id,
    metadata: {
      state: created.state,
      district: created.district,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  await emitCollegeRequestSubmittedEvent(
    {
      requestId: created.id,
      requesterUserId: userId,
      proposedName: created.proposedName,
    },
    deps.notificationDeps
  );

  return created;
}

export async function listCollegeAdditionRequests(
  actor: AuthenticatedContext,
  status?: CollegeRequestStatus,
  page = 1,
  limit = 20,
  deps: CollegesServiceDeps = defaultDeps
) {
  const isAdmin =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");
  if (!isAdmin) {
    throw new ApiError(403, "FORBIDDEN", "Admin privileges required.");
  }
  return deps.repo.listAdditionRequests(status, page, limit);
}

export async function reviewCollegeAdditionRequest(
  actor: AuthenticatedContext,
  requestId: string,
  input: ReviewCollegeAdditionRequestInput,
  meta: RequestMeta,
  deps: CollegesServiceDeps = defaultDeps
) {
  const isAdmin =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");
  if (!isAdmin) {
    throw new ApiError(403, "FORBIDDEN", "Admin privileges required.");
  }

  const req = await deps.repo.getAdditionRequestById(requestId);
  if (!req) {
    throw new ApiError(404, "NOT_FOUND", "College addition request not found.");
  }

  if (req.status !== "pending") {
    throw new ApiError(
      422,
      "UNPROCESSABLE_ENTITY",
      `Request has already been processed (${req.status}).`
    );
  }

  let updated;
  let resolvedCollegeId: string | null = null;

  if (input.decision === "approved" && deps.repo.approveAdditionRequestAtomic) {
    const atomic = await deps.repo.approveAdditionRequestAtomic({
      requestId,
      reviewedBy: actor.userId,
      isPartner: input.isPartner,
      emailDomain: input.emailDomain ?? null,
      reviewerNotes: input.reviewerNotes ?? null,
    });
    if (atomic.outcome === "not_found") {
      throw new ApiError(404, "NOT_FOUND", "College addition request not found.");
    }
    if (atomic.outcome === "already_processed") {
      throw new ApiError(
        422,
        "UNPROCESSABLE_ENTITY",
        `Request has already been processed (${atomic.currentStatus}).`
      );
    }
    updated = atomic.request;
    resolvedCollegeId = atomic.collegeId;
  } else {
    if (input.decision === "approved") {
      const newCollege = await deps.repo.createCollege({
        name: req.proposedName,
        universityName: req.universityName,
        state: req.state,
        district: req.district,
        aisheCode: req.aisheCode,
        isPartner: input.isPartner,
        allowedEmailDomains: input.emailDomain ? [input.emailDomain] : [],
      });
      resolvedCollegeId = newCollege.id;
    }

    updated = await deps.repo.updateAdditionRequestStatus(requestId, {
      status: input.decision,
      resolvedCollegeId,
      reviewedBy: actor.userId,
      reviewerNotes: input.reviewerNotes ?? null,
      rejectionReason:
        input.decision === "rejected" ? (input.reviewerNotes ?? "Rejected") : null,
    });
  }

  await deps.audit({
    actorId: actor.userId,
    actorRole: actor.activeRoles.includes("super_admin")
      ? "super_admin"
      : "platform_admin",
    action: `colleges.addition_request.${input.decision}`,
    targetType: "college_addition_request",
    targetId: requestId,
    metadata: {
      resolvedCollegeId,
      isPartner: input.isPartner,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  await emitCollegeRequestDecisionEvent(
    {
      requestId,
      requesterUserId: req.requestedBy,
      proposedName: req.proposedName,
      decision: input.decision,
      rejectionReason:
        input.decision === "rejected" ? (input.reviewerNotes ?? "Rejected") : null,
    },
    deps.notificationDeps
  );

  return updated;
}

export async function uploadApprovedStudentRoster(
  actor: AuthenticatedContext,
  collegeId: string,
  entries: ApprovedStudentRosterEntry[],
  meta: RequestMeta,
  deps: CollegesServiceDeps = defaultDeps
) {
  const isPlatformAdmin =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");
  const isScopedPartnerAdmin =
    actor.activeRoles.includes("college_admin") &&
    actor.partnerCollegeId === collegeId;

  if (!isPlatformAdmin && !isScopedPartnerAdmin) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "You are not authorized to manage the approved student roster for this college."
    );
  }

  const college = await deps.repo.getCollegeById(collegeId);
  if (!college || !college.isActive) {
    throw new ApiError(404, "NOT_FOUND", "College not found or inactive.");
  }

  if (!college.isPartner) {
    throw new ApiError(
      422,
      "UNPROCESSABLE_ENTITY",
      "Approved student rosters are supported only for partner colleges."
    );
  }

  const upsertedCount = await deps.repo.upsertApprovedStudents(collegeId, entries);

  await deps.audit({
    actorId: actor.userId,
    actorRole: isPlatformAdmin ? "platform_admin" : "college_admin",
    action: "colleges.approved_roster.uploaded",
    targetType: "college",
    targetId: collegeId,
    metadata: { entryCount: upsertedCount },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return { collegeId, upsertedCount };
}
