import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PageLoadingState } from "@/shared/components/states/PageLoadingState";
import { PageErrorState } from "@/shared/components/states/PageErrorState";
import { AccessDeniedState } from "@/shared/components/states/AccessDeniedState";
import { NotFoundState } from "@/shared/components/states/NotFoundState";
import { AnalyticsSkeleton } from "@/modules/analytics/components/AnalyticsSkeleton";
import GlobalError from "@/app/global-error";
import RootError from "@/app/error";
import DashboardError from "@/app/(dashboard)/error";
import DashboardAnalyticsError from "@/app/(dashboard)/dashboard/analytics/error";

describe("DEF-012 reusable loading, error, access-denied, and not-found states", () => {
  it("PageLoadingState exposes accessible status announcements and respects reduced motion", () => {
    const html = renderToStaticMarkup(
      <PageLoadingState label="Loading your dashboard..." cardCount={4} />
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Loading your dashboard...");
    expect(html).toContain("motion-reduce:animate-none");
    expect(html).not.toContain("₹");
  });

  it("AnalyticsSkeleton matches layout with accessible label and zero fabricated metrics", () => {
    const html = renderToStaticMarkup(<AnalyticsSkeleton />);
    expect(html).toContain('role="status"');
    expect(html).toContain("Loading analytics and reports...");
    expect(html).toContain("lg:grid-cols-4");
    expect(html).toContain("motion-reduce:animate-none");
    expect(html).not.toMatch(/\d+%/);
  });

  it("PageErrorState renders alert role, retry action, and safe navigation links", () => {
    const html = renderToStaticMarkup(
      <PageErrorState
        title="We couldn't load your dashboard"
        description="Please try again."
        onRetry={vi.fn()}
        primaryHref="/dashboard"
        primaryLabel="Return to Dashboard"
        secondaryHref="/"
        secondaryLabel="Go Home"
      />
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("We couldn&#x27;t load your dashboard");
    expect(html).toContain("Try again");
    expect(html).toContain('href="/dashboard"');
    expect(html).toContain('href="/"');
  });

  it("AccessDeniedState renders accessible alert without granting navigation privileges", () => {
    const html = renderToStaticMarkup(
      <AccessDeniedState
        title="Analytics access denied"
        description="You don't have permission to view role-scoped analytics for this account."
      />
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("Analytics access denied");
    expect(html).toContain('href="/dashboard"');
    expect(html).toContain("Return to Dashboard");
  });

  it("NotFoundState displays 404 indicator, heading, and recovery links", () => {
    const html = renderToStaticMarkup(<NotFoundState />);
    expect(html).toContain("404");
    expect(html).toContain("Page not found");
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/courses"');
  });

  it("GlobalError renders standalone html/body fallback without leaking error details", () => {
    const html = renderToStaticMarkup(
      <GlobalError
        error={new Error("FATAL_DB_CONN postgres://secret@internal:5432/prod")}
        reset={vi.fn()}
      />
    );
    expect(html).toContain("<html");
    expect(html).toContain("<body");
    expect(html).toContain('role="alert"');
    expect(html).toContain("Something went wrong");
    expect(html).toContain("Try again");
    expect(html).not.toContain("FATAL_DB_CONN");
    expect(html).not.toContain("postgres://");
    expect(html).not.toContain("secret");
  });

  it("RootError suppresses internal stack/exception details", () => {
    const html = renderToStaticMarkup(
      <RootError
        error={new Error("ECONNREFUSED 127.0.0.1:5432 password=topsecret")}
        reset={vi.fn()}
      />
    );
    expect(html).toContain("Something went wrong");
    expect(html).toContain("Try again");
    expect(html).not.toContain("ECONNREFUSED");
    expect(html).not.toContain("topsecret");
  });

  it("DashboardError and DashboardAnalyticsError suppress internal database errors", () => {
    const dashHtml = renderToStaticMarkup(
      <DashboardError
        error={new Error("relation public.secret_table does not exist")}
        reset={vi.fn()}
      />
    );
    expect(dashHtml).toContain("We couldn&#x27;t load your dashboard");
    expect(dashHtml).not.toContain("secret_table");

    const analyticsHtml = renderToStaticMarkup(
      <DashboardAnalyticsError
        error={new Error("SELECT * FROM private.payments")}
        reset={vi.fn()}
      />
    );
    expect(analyticsHtml).toContain("We couldn&#x27;t load your analytics");
    expect(analyticsHtml).not.toContain("SELECT *");
    expect(analyticsHtml).not.toContain("private.payments");
  });
});
