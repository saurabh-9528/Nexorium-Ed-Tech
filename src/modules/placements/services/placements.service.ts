import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import {
  defaultOpportunitiesRepository,
  RESUMES_BUCKET,
  type OpportunitiesRepository,
} from "@/modules/internships/repositories/opportunities.repository";
import {
  defaultPlacementsRepository,
  type PlacementsRepository,
} from "@/modules/placements/repositories/placements.repository";

export interface PlacementsServiceDeps {
  repo: PlacementsRepository;
  oppRepo?: OpportunitiesRepository;
  createResumeSignedUrl?: (storagePath: string, expiresInSeconds: number) => Promise<string>;
  audit?: typeof writeAuditLog;
}

const defaultDeps: PlacementsServiceDeps = {
  repo: defaultPlacementsRepository,
  oppRepo: defaultOpportunitiesRepository,
  audit: writeAuditLog,
};

export async function getCollegePlacementSummary(
  actor: AuthenticatedContext,
  requestedCollegeId?: string | null,
  deps: PlacementsServiceDeps = defaultDeps
) {
  const isPlatformAdmin =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");

  if (isPlatformAdmin) {
    if (!requestedCollegeId) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "collegeId query parameter is required for platform admins."
      );
    }
    return deps.repo.getCollegePlacementSummary(requestedCollegeId);
  }

  if (actor.activeRoles.includes("college_admin") && actor.partnerCollegeId) {
    if (requestedCollegeId && requestedCollegeId !== actor.partnerCollegeId) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "College admins can only view placement summaries for their own partner college."
      );
    }
    return deps.repo.getCollegePlacementSummary(actor.partnerCollegeId);
  }

  throw new ApiError(
    403,
    "FORBIDDEN",
    "Partner college admin or platform admin privileges required."
  );
}

async function defaultCreateResumeSignedUrl(
  storagePath: string,
  expiresInSeconds: number
): Promise<string> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.storage
    .from(RESUMES_BUCKET)
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new Error(`Failed to create resume signed URL: ${error?.message ?? "unknown"}`);
  }
  return data.signedUrl;
}

export async function getPartnerApplicationResumeUrl(
  actor: AuthenticatedContext,
  applicationId: string,
  meta: RequestMeta,
  deps: PlacementsServiceDeps = defaultDeps
): Promise<{ signedUrl: string; expiresInSeconds: number }> {
  const oppRepo = deps.oppRepo ?? defaultOpportunitiesRepository;
  const application = await oppRepo.getApplicationById(applicationId);
  if (!application) {
    throw new ApiError(404, "NOT_FOUND", "Application not found.");
  }

  const opportunity = await oppRepo.getOpportunityById(application.opportunityId);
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
      "You are not authorized to access this applicant's resume."
    );
  }

  const expiresInSeconds = 300;
  const signFn = deps.createResumeSignedUrl ?? defaultCreateResumeSignedUrl;
  const signedUrl = await signFn(application.resumeStoragePath, expiresInSeconds);

  const auditFn = deps.audit ?? writeAuditLog;
  await auditFn({
    actorId: actor.userId,
    actorRole: isAdmin ? "admin" : "partner",
    action: "career.resume.accessed",
    targetType: "opportunity_application",
    targetId: applicationId,
    metadata: { opportunityId: opportunity.id },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return { signedUrl, expiresInSeconds };
}
