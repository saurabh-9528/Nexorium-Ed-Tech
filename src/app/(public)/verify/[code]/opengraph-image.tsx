import { ImageResponse } from "next/og";
import { verifyCertificateByCode } from "@/modules/certificates/services/certificates.service";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function VerifyCertificateOpenGraphImage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;

  let studentName = "Verified Student";
  let courseTitle = "Nexorium Ed Tech Credential";
  let certificateNumber = "NX-VERIFIED";
  let isIssued = false;

  try {
    const record = await verifyCertificateByCode(code);
    studentName = record.studentName;
    courseTitle = record.courseTitle;
    certificateNumber = record.certificateNumber;
    isIssued = record.status === "issued";
  } catch {
    // Safe fallback card
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          background: "linear-gradient(135deg, #0f172a 0%, #064e3b 100%)",
          color: "#ffffff",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <span style={{ fontSize: 28, fontWeight: 700, color: "#34d399" }}>
            NEXORIUM ED TECH
          </span>
          <span
            style={{
              fontSize: 22,
              fontWeight: 700,
              padding: "8px 20px",
              borderRadius: 999,
              backgroundColor: isIssued ? "#10b981" : "#ef4444",
              color: "#ffffff",
            }}
          >
            {isIssued ? "VERIFIED CREDENTIAL" : "CREDENTIAL STATUS"}
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ fontSize: 24, color: "#a7f3d0" }}>Awarded To</div>
          <div style={{ fontSize: 54, fontWeight: 800 }}>{studentName}</div>
          <div style={{ fontSize: 30, color: "#e2e8f0" }}>{courseTitle}</div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 20,
            color: "#cbd5e1",
          }}
        >
          <span>Certificate ID: {certificateNumber}</span>
          <span>nexorium.in/verify</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
