import { Award, ShieldAlert, ShieldCheck } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { CertificateShareActions } from "@/modules/certificates/components/CertificateShareActions";
import type { PublicCertificateVerificationDTO } from "@/modules/certificates/types/certificates.types";

export type CertificateVerifyErrorState =
  | "not_found"
  | "rate_limited"
  | "service_unavailable";

export function PublicCertificateVerifyView({
  record,
  errorState,
}: {
  record: PublicCertificateVerificationDTO | null;
  errorState?: CertificateVerifyErrorState;
}) {
  if (!record) {
    const resolvedError = errorState ?? "not_found";
    const copy =
      resolvedError === "rate_limited"
        ? {
            title: "Too Many Verification Requests",
            description:
              "We are receiving too many verification checks right now. Please wait a moment and try again.",
          }
        : resolvedError === "service_unavailable"
          ? {
              title: "Verification Temporarily Unavailable",
              description:
                "We could not confirm this certificate due to a temporary service issue. This does not mean the certificate is invalid. Please try again shortly.",
            }
          : {
              title: "Certificate Not Found",
              description:
                "No certificate matches this verification code. Check the link and try again.",
            };

    return (
      <main id="main-content" className="mx-auto max-w-xl px-6 py-16">
        <Alert
          variant={resolvedError === "not_found" ? "destructive" : "default"}
          data-testid={`certificate-error-${resolvedError}`}
        >
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-5 w-5" aria-hidden="true" />
            <div>
              <AlertTitle as="h1">{copy.title}</AlertTitle>
              <AlertDescription>{copy.description}</AlertDescription>
            </div>
          </div>
        </Alert>
      </main>
    );
  }

  const isIssued = record.status === "issued";

  return (
    <main id="main-content" className="mx-auto max-w-2xl px-6 py-16">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle as="h1" className="flex items-center gap-2">
              <Award className="h-5 w-5 text-amber-600" aria-hidden="true" />
              Nexorium Certificate Verification
            </CardTitle>
            <Badge variant={isIssued ? "success" : "destructive"}>
              {isIssued ? "Verified & Valid" : "Revoked"}
            </Badge>
          </div>
          <CardDescription>
            Official credential verification record.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {isIssued ? (
            <Alert variant="success">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5" />
                <AlertDescription>
                  This certificate is authentic and currently active.
                </AlertDescription>
              </div>
            </Alert>
          ) : (
            <Alert variant="destructive">
              <AlertDescription>
                This certificate was revoked on{" "}
                {record.revokedAt
                  ? new Date(record.revokedAt).toLocaleDateString("en-IN")
                  : "record"}
                . Reason: {record.revocationReason ?? "Not specified"}
              </AlertDescription>
            </Alert>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium uppercase text-slate-500">Recipient</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {record.studentName}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase text-slate-500">Course</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {record.courseTitle}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase text-slate-500">
                Certificate Number
              </p>
              <p className="mt-1 font-mono text-sm text-slate-800">
                {record.certificateNumber}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase text-slate-500">Issued Date</p>
              <p className="mt-1 text-sm text-slate-800">
                {new Date(record.issuedAt).toLocaleDateString("en-IN")}
              </p>
            </div>
          </div>

          {isIssued && (
            <div className="border-t pt-4">
              <p className="mb-1 text-xs font-medium uppercase text-slate-500">
                Share Verified Credential
              </p>
              <CertificateShareActions
                courseTitle={record.courseTitle}
                certificateNumber={record.certificateNumber}
                verificationCode={record.verificationCode}
                issuedAt={record.issuedAt}
              />
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
