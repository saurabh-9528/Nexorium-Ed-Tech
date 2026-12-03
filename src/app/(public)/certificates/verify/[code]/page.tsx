import { verifyCertificateByCode } from "@/modules/certificates/services/certificates.service";
import { PublicCertificateVerifyView } from "@/modules/certificates/components/PublicCertificateVerifyView";

export const dynamic = "force-dynamic";

export default async function PublicCertificatesVerifyAliasPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  let record = null;
  try {
    record = await verifyCertificateByCode(code);
  } catch {
    record = null;
  }
  return <PublicCertificateVerifyView record={record} />;
}
