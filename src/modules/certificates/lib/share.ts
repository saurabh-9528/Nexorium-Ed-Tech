import { buildCanonicalUrl } from "@/shared/lib/seo/seo.config";

export interface CertificateShareParams {
  courseTitle: string;
  certificateNumber: string;
  verificationCode: string;
  issuedAt: string;
}

export function buildCertificateVerificationUrl(verificationCode: string): string {
  return buildCanonicalUrl(`/verify/${encodeURIComponent(verificationCode)}`);
}

export function buildLinkedInAddProfileUrl(
  params: CertificateShareParams
): string {
  const issuedDate = new Date(params.issuedAt);
  const issueYear = Number.isNaN(issuedDate.getTime())
    ? new Date().getUTCFullYear()
    : issuedDate.getUTCFullYear();
  const issueMonth = Number.isNaN(issuedDate.getTime())
    ? new Date().getUTCMonth() + 1
    : issuedDate.getUTCMonth() + 1;

  const certUrl = buildCertificateVerificationUrl(params.verificationCode);

  const searchParams = new URLSearchParams({
    startTask: "CERTIFICATION_NAME",
    name: params.courseTitle,
    organizationName: "Nexorium Ed Tech",
    issueYear: String(issueYear),
    issueMonth: String(issueMonth),
    certUrl,
    certId: params.certificateNumber,
  });

  return `https://www.linkedin.com/profile/add?${searchParams.toString()}`;
}

export function buildSocialShareUrls(params: CertificateShareParams): {
  verificationUrl: string;
  linkedInAddUrl: string;
  linkedInShareUrl: string;
  xShareUrl: string;
  whatsappShareUrl: string;
  embedBadgeHtml: string;
} {
  const verificationUrl = buildCertificateVerificationUrl(params.verificationCode);
  const linkedInAddUrl = buildLinkedInAddProfileUrl(params);
  const shareText = `I earned a verified certificate for "${params.courseTitle}" from Nexorium Ed Tech! Verify here:`;

  const linkedInShareUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(verificationUrl)}`;
  const xShareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(verificationUrl)}`;
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText} ${verificationUrl}`)}`;

  const escapedTitle = params.courseTitle.replace(/"/g, "&quot;");
  const embedBadgeHtml = `<a href="${verificationUrl}" target="_blank" rel="noopener noreferrer">Verified by Nexorium Ed Tech — ${escapedTitle} (${params.certificateNumber})</a>`;

  return {
    verificationUrl,
    linkedInAddUrl,
    linkedInShareUrl,
    xShareUrl,
    whatsappShareUrl,
    embedBadgeHtml,
  };
}
