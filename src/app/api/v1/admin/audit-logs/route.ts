import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { listAuditLogsQuerySchema } from "@/modules/admin/schemas/admin.schema";
import { listAuditLogs } from "@/modules/admin/services/admin.service";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireRole(["super_admin", "platform_admin"]);
    const raw = Object.fromEntries(request.nextUrl.searchParams.entries());
    const filters = listAuditLogsQuerySchema.parse(raw);
    const { items, total } = await listAuditLogs(actor, filters);
    return apiSuccess(items, 200, {
      page: filters.page,
      limit: filters.limit,
      total,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
