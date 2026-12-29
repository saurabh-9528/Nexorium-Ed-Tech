import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { listEligibleDeletionRequests } from "@/modules/account-lifecycle/services/account-anonymization.service";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireRole(["super_admin", "platform_admin"]);
    const sp = request.nextUrl.searchParams;
    const page = Math.max(1, Number(sp.get("page") ?? 1) || 1);
    const limit = Math.min(100, Math.max(1, Number(sp.get("limit") ?? 20) || 20));
    const status = sp.get("status") ?? undefined;
    const query = sp.get("q") ?? undefined;
    const result = await listEligibleDeletionRequests(actor, page, limit, undefined, {
      status,
      query,
    });
    return apiSuccess(result, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
