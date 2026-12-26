import { headers } from "next/headers";
import { ApiError } from "@/shared/lib/api-response";
import { extractTrustedRequestMeta } from "@/shared/lib/request-meta";
import { verifyCertificateByCode } from "@/modules/certificates/services/certificates.service";
import {
  PublicCertificateVerifyView,
  type CertificateVerifyErrorState,
} from "@/modules/certificates/components/PublicCertificateVerifyView";

export const dynamic = "force-dynamic";

export default async function PublicCertificatesVerifyAliasPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const meta = extractTrustedRequestMeta(await headers());
  let record = null;
  let errorState: CertificateVerifyErrorState | undefined;
  try {
    record = await verifyCertificateByCode(code, meta.ipAddress);
  } catch (err) {
    record = null;
    if (err instanceof ApiError && err.statusCode === 404) {
      errorState = "not_found";
    } else if (err instanceof ApiError && err.statusCode === 429) {
      errorState = "rate_limited";
    } else {
      errorState = "service_unavailable";
    }
  }
  return <PublicCertificateVerifyView record={record} errorState={errorState} />;
}
