import { describe, expect, it } from "vitest";
import {
  buildBreadcrumbSchema,
  buildCourseSchema,
  buildOrganizationSchema,
  safeSerializeJsonLd,
} from "@/shared/lib/seo/json-ld";

describe("seo/json-ld", () => {
  it("builds valid EducationalOrganization schema", () => {
    const org = buildOrganizationSchema();
    expect(org["@type"]).toBe("EducationalOrganization");
    expect(org.name).toBe("Nexorium Ed Tech");
  });

  it("builds Course schema with INR pricing", () => {
    const schema = buildCourseSchema({
      id: "c-1",
      title: "Cloud Architecture",
      slug: "cloud-architecture",
      subtitle: null,
      description: "Learn AWS & distributed systems",
      level: "intermediate",
      pricePaise: 249900,
      requiresVerifiedStudent: true,
      status: "published",
      instructorId: "inst-1",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    });

    expect(schema["@type"]).toBe("Course");
    expect((schema.offers as Record<string, unknown>).price).toBe("2499.00");
    expect((schema.offers as Record<string, unknown>).priceCurrency).toBe("INR");
  });

  it("builds BreadcrumbList with 1-based positions", () => {
    const bc = buildBreadcrumbSchema([
      { name: "Home", path: "/" },
      { name: "Courses", path: "/courses" },
    ]);
    const items = bc.itemListElement as Array<{ position: number; name: string }>;
    expect(items).toHaveLength(2);
    expect(items[0]?.position).toBe(1);
    expect(items[1]?.position).toBe(2);
  });

  it("escapes </script> XSS payloads safely in JSON-LD", () => {
    const serialized = safeSerializeJsonLd({
      title: "</script><script>alert(1)</script>",
    });
    expect(serialized).not.toContain("</script>");
    expect(serialized).toContain("\\u003c/script>");
  });
});
