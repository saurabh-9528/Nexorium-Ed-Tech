import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import {
  createCourseSchema,
  listCoursesQuerySchema,
} from "@/modules/courses/schemas/courses.schema";
import {
  createCourse,
  listPublishedCourses,
} from "@/modules/courses/services/courses.service";

export async function GET(request: NextRequest) {
  try {
    const raw = Object.fromEntries(request.nextUrl.searchParams.entries());
    const filters = listCoursesQuerySchema.parse(raw);
    const { items, total } = await listPublishedCourses(filters);
    return apiSuccess(items, 200, {
      page: filters.page,
      limit: filters.limit,
      total,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole(["instructor", "platform_admin", "super_admin"]);
    const body = await request.json();
    const input = createCourseSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const created = await createCourse(actor, input, meta);
    return apiSuccess(created, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
