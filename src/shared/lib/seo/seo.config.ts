export const SEO_CONFIG = {
  siteName: "Nexorium Ed Tech",
  defaultTitle: "Nexorium Ed Tech — Pan-India Skills, Verified Students, Internships & Placements",
  titleTemplate: "%s | Nexorium Ed Tech",
  defaultDescription:
    "Pan-India EdTech and career platform connecting students from partner, non-partner, and regional colleges with industry courses, real-world projects, verified certificates, internships, and placements.",
  keywords: [
    "Nexorium Ed Tech",
    "Indian EdTech platform",
    "college student internships India",
    "verified student certificates",
    "campus placements India",
    "engineering projects and courses",
    "pan-India college connectivity",
  ],
  locale: "en_IN",
  twitterHandle: "@nexorium_edtech",
  socialProfiles: [
    "https://www.linkedin.com/company/nexorium-ed-tech",
    "https://x.com/nexorium_edtech",
    "https://github.com/nexorium-ed-tech",
  ],
} as const;

export function getCanonicalBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!raw) {
    return "https://nexorium.in";
  }
  return raw.replace(/\/+$/, "");
}

export function buildCanonicalUrl(path: string): string {
  const base = getCanonicalBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return normalizedPath === "/" ? base : `${base}${normalizedPath}`;
}
