import { cache } from "react";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { ApiError } from "@/shared/lib/api-response";
import { isSupabaseConfigured } from "@/shared/lib/env";
import { extractTrustedRequestMeta } from "@/shared/lib/request-meta";
import { JsonLd } from "@/shared/components/seo/JsonLd";
import { buildBreadcrumbSchema } from "@/shared/lib/seo/json-ld";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { buildCanonicalUrl } from "@/shared/lib/seo/seo.config";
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

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const { record } = await loadCertificateForRequest(code);
  if (!record) {
    return buildPageMetadata({
      title: "Certificate Verification",
      description: "Verify Nexorium Ed Tech credentials.",
      path: `/verify/${code}`,
      noIndex: true,
    });
  }
  const isIssued = record.status === "issued";
  return buildPageMetadata({
    title: `Verified Credential: ${record.studentName} — ${record.courseTitle}`,
    description: `Certificate ${record.certificateNumber} issued by Nexorium Ed Tech.`,
    path: `/verify/${code}`,
    noIndex: !isIssued,
    ...(isIssued
      ? { ogImageUrl: buildCanonicalUrl(`/verify/${code}/opengraph-image`) }
      : {}),
  });
}

export default async function PublicVerifyPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const { record, errorState } = await loadCertificateForRequest(code);

  return (
    <>
      <JsonLd
        data={buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Verify Certificate", path: `/verify/${code}` },
        ])}
      />
      <PublicCertificateVerifyView record={record} errorState={errorState} />
    </>
  );
}
