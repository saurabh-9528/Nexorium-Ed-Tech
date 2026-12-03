import Link from "next/link";
import { Award, ExternalLink } from "lucide-react";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { CertificateShareActions } from "@/modules/certificates/components/CertificateShareActions";
import type { CertificateDTO } from "@/modules/certificates/types/certificates.types";

export function StudentCertificatesView({
  certificates,
}: {
  certificates: CertificateDTO[];
}) {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-6 py-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Certificates</h1>
          <p className="text-sm text-slate-600">
            Cryptographically verifiable completion credentials issued by Nexorium Ed Tech.
          </p>
        </div>
        <Link href="/dashboard/courses">
          <Button variant="outline">Back to Learning</Button>
        </Link>
      </div>

      {certificates.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500">
            Complete a course (100% progress) to earn your verified certificate.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {certificates.map((cert) => (
            <Card key={cert.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Award className="h-5 w-5 text-amber-600" />
                    {cert.certificateNumber}
                  </CardTitle>
                  <Badge
                    variant={cert.status === "issued" ? "success" : "destructive"}
                  >
                    {cert.status}
                  </Badge>
                </div>
                <CardDescription>
                  Issued on {new Date(cert.issuedAt).toLocaleDateString("en-IN")}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="font-mono text-xs text-slate-500">
                    Verification Code: {cert.verificationCode}
                  </p>
                  <Link href={`/verify/${cert.verificationCode}`}>
                    <Button size="sm" variant="outline">
                      <ExternalLink className="h-4 w-4" />
                      Public Verification Page
                    </Button>
                  </Link>
                </div>
                {cert.status === "issued" && (
                  <CertificateShareActions
                    courseTitle={`Nexorium Credential ${cert.certificateNumber}`}
                    certificateNumber={cert.certificateNumber}
                    verificationCode={cert.verificationCode}
                    issuedAt={cert.issuedAt}
                  />
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
