import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { CourseDetailView } from "@/modules/courses/components/CourseDetailView";
import type { CourseDetailDTO } from "@/modules/courses/types/courses.types";

function makeCourse(overrides: Partial<CourseDetailDTO> = {}): CourseDetailDTO {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    title: "System Design Basics",
    slug: "system-design-basics",
    subtitle: "Learn system design",
    description: "A practical course.",
    level: "beginner",
    pricePaise: 199900,
    requiresVerifiedStudent: true,
    status: "published",
    instructorId: "instructor-1",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    modules: [],
    ...overrides,
  };
}

function render(props: {
  isAuthenticated?: boolean;
  isEnrolled?: boolean;
  isVerifiedStudent?: boolean;
  course?: CourseDetailDTO;
}): string {
  return renderToString(
    React.createElement(CourseDetailView, {
      course: props.course ?? makeCourse(),
      isAuthenticated: props.isAuthenticated ?? true,
      isEnrolled: props.isEnrolled ?? false,
      isVerifiedStudent: props.isVerifiedStudent ?? true,
    })
  );
}

describe("CourseDetailView paid checkout UI gates", () => {
  it("TC-001: eligible verified student sees the paid enroll checkout button with INR amount", () => {
    const html = render({});
    expect(html).toContain('data-testid="paid-enroll-button"');
    expect(html).toContain("Enroll (₹1,999)");
  });

  it("TC-002: unauthenticated student is directed to sign in with return path", () => {
    const html = render({ isAuthenticated: false, isVerifiedStudent: false });
    expect(html).toContain("Sign in to Enroll");
    expect(html).toContain("/login?next=/courses/system-design-basics");
    expect(html).not.toContain('data-testid="paid-enroll-button"');
  });

  it("TC-003: unverified student sees verification CTA instead of checkout", () => {
    const html = render({ isVerifiedStudent: false });
    expect(html).toContain("Verify College to Enroll");
    expect(html).not.toContain('data-testid="paid-enroll-button"');
  });

  it("TC-004: already enrolled student sees learning access", () => {
    const html = render({ isEnrolled: true });
    expect(html).toContain("Continue Learning");
    expect(html).not.toContain('data-testid="paid-enroll-button"');
  });

  it("TC-005: free course still shows free enrollment action", () => {
    const html = render({
      course: makeCourse({ pricePaise: 0, requiresVerifiedStudent: false }),
      isVerifiedStudent: false,
    });
    expect(html).toContain("Enroll Free");
    expect(html).toContain("Free Course");
    expect(html).not.toContain('data-testid="paid-enroll-button"');
  });
});
