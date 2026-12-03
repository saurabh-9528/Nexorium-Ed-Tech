import {
  buildCanonicalUrl,
  getCanonicalBaseUrl,
  SEO_CONFIG,
} from "@/shared/lib/seo/seo.config";
import type { CourseDTO } from "@/modules/courses/types/courses.types";

/**
 * Escapes '<' as '\u003c' to prevent </script> breakout XSS in JSON-LD tags.
 */
export function safeSerializeJsonLd(schema: Record<string, unknown>): string {
  return JSON.stringify(schema).replace(/</g, "\\u003c");
}

export function buildOrganizationSchema(): Record<string, unknown> {
  const baseUrl = getCanonicalBaseUrl();
  return {
    "@context": "https://schema.org",
    "@type": "EducationalOrganization",
    name: SEO_CONFIG.siteName,
    url: baseUrl,
    logo: `${baseUrl}/icon.png`,
    description: SEO_CONFIG.defaultDescription,
    areaServed: {
      "@type": "Country",
      name: "India",
    },
    sameAs: [...SEO_CONFIG.socialProfiles],
  };
}

export function buildWebSiteSchema(): Record<string, unknown> {
  const baseUrl = getCanonicalBaseUrl();
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SEO_CONFIG.siteName,
    url: baseUrl,
    potentialAction: {
      "@type": "SearchAction",
      target: `${baseUrl}/courses?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };
}

export function buildCourseSchema(course: CourseDTO): Record<string, unknown> {
  const baseUrl = getCanonicalBaseUrl();
  const courseUrl = buildCanonicalUrl(`/courses/${course.slug}`);
  const priceInr = (course.pricePaise / 100).toFixed(2);

  return {
    "@context": "https://schema.org",
    "@type": "Course",
    name: course.title,
    description: course.description,
    url: courseUrl,
    educationalLevel: course.level,
    courseMode: "online",
    provider: {
      "@type": "EducationalOrganization",
      name: SEO_CONFIG.siteName,
      url: baseUrl,
    },
    offers: {
      "@type": "Offer",
      price: priceInr,
      priceCurrency: "INR",
      availability:
        course.status === "published"
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
      url: courseUrl,
    },
  };
}

export interface BreadcrumbItem {
  name: string;
  path: string;
}

export function buildBreadcrumbSchema(
  items: BreadcrumbItem[]
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: buildCanonicalUrl(item.path),
    })),
  };
}

export interface FaqItem {
  question: string;
  answer: string;
}

export function buildFaqSchema(faqs: FaqItem[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: f.answer,
      },
    })),
  };
}
