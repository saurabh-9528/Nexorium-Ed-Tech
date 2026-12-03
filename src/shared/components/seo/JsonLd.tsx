import { safeSerializeJsonLd } from "@/shared/lib/seo/json-ld";

export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeSerializeJsonLd(data) }}
    />
  );
}
