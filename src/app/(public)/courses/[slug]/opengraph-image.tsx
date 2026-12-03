import { ImageResponse } from "next/og";
import { getCourseDetailBySlug } from "@/modules/courses/services/courses.service";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function CourseOpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  let title = "Nexorium Ed Tech Course";
  let level = "Industry Program";

  try {
    const course = await getCourseDetailBySlug(slug, null);
    title = course.title;
    level = `${course.level.toUpperCase()} LEVEL`;
  } catch {
    // Fallback branding when course lookup is unavailable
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
          background: "linear-gradient(135deg, #0f172a 0%, #1e293b 100%)",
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
          <span style={{ fontSize: 28, fontWeight: 700, color: "#38bdf8" }}>
            NEXORIUM ED TECH
          </span>
          <span
            style={{
              fontSize: 20,
              padding: "8px 18px",
              borderRadius: 999,
              backgroundColor: "rgba(255,255,255,0.12)",
            }}
          >
            {level}
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 56, fontWeight: 800, lineHeight: 1.15 }}>
            {title}
          </div>
          <div style={{ fontSize: 24, color: "#cbd5e1" }}>
            Structured Learning • Mentored Projects • Verifiable Certificate
          </div>
        </div>

        <div style={{ fontSize: 20, color: "#94a3b8" }}>
          nexorium.in/courses/{slug}
        </div>
      </div>
    ),
    { ...size }
  );
}
