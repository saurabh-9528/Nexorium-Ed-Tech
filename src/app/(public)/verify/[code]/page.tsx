import type { Metadata } from "next";
import { isSupabaseConfigured } from "@/shared/lib/env";
import { JsonLd } from "@/shared/components/seo/JsonLd";
import { buildBreadcrumbSchema } from "@/shared/lib/seo/json-ld";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { buildCanonicalUrl } from "@/shared/lib/seo/seo.config";
import { verifyCertificateByCode } from "@/modules/certificates/services/certificates.service";
import { PublicCertificateVerifyView } from "@/modules/certificates/components/PublicCertificateVerifyView";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;

  try {
    if (!isSupabaseConfigured()) {
      return buildPageMetadata({
        title: "Certificate Verification",
        description: "Verify Nexorium Ed Tech credentials.",
        path: `/verify/${code}`,
        noIndex: true,
      });
    }
    const record = await verifyCertificateByCode(code);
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
  } catch {
    return buildPageMetadata({
      title: "Certificate Verification",
      description: "Verify Nexorium Ed Tech credentials.",
      path: `/verify/${code}`,
      noIndex: true,
    });
  }
}

export default async function PublicVerifyPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  let record = null;
  try {
    if (isSupabaseConfigured()) {
      record = await verifyCertificateByCode(code);
    }
  } catch {
    record = null;
  }

  return (
    <>
      <JsonLd
        data={buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Verify Certificate", path: `/verify/${code}` },
        ])}
      />
      <PublicCertificateVerifyView record={record} />
    </>
  );
}
