import { apiSuccess } from "@/shared/lib/api-response";

export async function GET() {
  return apiSuccess({
    status: "ok",
    service: "nexorium-ed-tech",
    timestamp: new Date().toISOString(),
  });
}
