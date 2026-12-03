import type { Metadata } from "next";
import {
  buildCanonicalUrl,
  SEO_CONFIG,
} from "@/shared/lib/seo/seo.config";

export interface PageMetadataInput {
  title: string;
  description: string;
  path: string;
  keywords?: readonly string[];
  noIndex?: boolean;
  ogImageUrl?: string;
}

export function buildPageMetadata(input: PageMetadataInput): Metadata {
  const canonicalUrl = buildCanonicalUrl(input.path);
  const keywords = input.keywords
    ? [...input.keywords]
    : [...SEO_CONFIG.keywords];

  return {
    title: input.title,
    description: input.description,
    keywords,
    alternates: {
      canonical: canonicalUrl,
    },
    robots: input.noIndex
      ? { index: false, follow: false }
      : { index: true, follow: true },
    openGraph: {
      title: input.title,
      description: input.description,
      url: canonicalUrl,
      siteName: SEO_CONFIG.siteName,
      locale: SEO_CONFIG.locale,
      type: "website",
      ...(input.ogImageUrl
        ? {
            images: [
              {
                url: input.ogImageUrl,
                width: 1200,
                height: 630,
                alt: input.title,
              },
            ],
          }
        : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: input.title,
      description: input.description,
      creator: SEO_CONFIG.twitterHandle,
      ...(input.ogImageUrl ? { images: [input.ogImageUrl] } : {}),
    },
  };
}
