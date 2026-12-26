import { invokeWorker } from "@/modules/notifications/services/notification-worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export function GET(request: Request) {
  return invokeWorker(request);
}

export const POST = GET;
