import { cache } from "react";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { ApiError } from "@/shared/lib/api-response";
import { isSupabaseConfigured } from "@/shared/lib/env";
import { extractTrustedRequestMeta } from "@/shared/lib/request-meta";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { verifyCertificateByCode } from "@/modules/certificates/services/certificates.service";
import {
  PublicCertificateVerifyView,
  type CertificateVerifyErrorState,
} from "@/modules/certificates/components/PublicCertificateVerifyView";

export const dynamic = "force-dynamic";

const loadCertificateForRequest = cache(async (code: string) => {
  if (!isSupabaseConfigured()) {
    return { record: null, errorState: "service_unavailable" as CertificateVerifyErrorState };
  }
  const meta = extractTrustedRequestMeta(await headers());
  try {
    const record = await verifyCertificateByCode(code, meta.ipAddress);
    return { record, errorState: undefined };
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 404) {
      return { record: null, errorState: "not_found" as CertificateVerifyErrorState };
    }
    if (err instanceof ApiError && err.statusCode === 429) {
      return { record: null, errorState: "rate_limited" as CertificateVerifyErrorState };
    }
    return { record: null, errorState: "service_unavailable" as CertificateVerifyErrorState };
  }
});

/**
 * Alias route metadata (QA-BUG-006): always noindex/nofollow and canonicalized
 * to `/verify/[code]` so search engines never index duplicate verification URLs.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  return buildPageMetadata({
    title: "Certificate Verification",
    description: "Verify Nexorium Ed Tech credentials.",
    path: `/verify/${code}`,
    noIndex: true,
  });
}

export default async function PublicCertificatesVerifyAliasPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const { record, errorState } = await loadCertificateForRequest(code);
  return <PublicCertificateVerifyView record={record} errorState={errorState} />;
}
