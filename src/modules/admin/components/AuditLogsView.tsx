import { Shield } from "lucide-react";
import { Badge } from "@/shared/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import type { AuditLogDTO } from "@/modules/admin/types/admin.types";

export function AuditLogsView({
  logs,
  total,
}: {
  logs: AuditLogDTO[];
  total: number;
}) {
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <Shield className="h-6 w-6" />
          Security Audit Logs
        </h1>
        <p className="text-sm text-slate-600">
          Immutable, PII-scrubbed audit trail ({total} records).
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Events</CardTitle>
          <CardDescription>
            Secrets and raw PII are automatically redacted prior to persistence.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {logs.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">No audit logs found.</p>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary">{log.actorRole}</Badge>
                    <span className="font-mono font-semibold text-slate-900">
                      {log.action}
                    </span>
                  </div>
                  <p className="text-slate-600">
                    Target: {log.targetType} ({log.targetId ?? "n/a"})
                  </p>
                </div>
                <span className="text-slate-500">
                  {new Date(log.createdAt).toLocaleString("en-IN")}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
