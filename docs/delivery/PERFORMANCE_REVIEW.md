# Performance & Build Review (Batch 05)

- **Production build:** Next.js 15.5.29 — **63/63 static pages**, shared First Load JS **103 kB**.
- **SEO Caching (`BUG-011`):** `/sitemap.xml` converted from `force-dynamic` to **ISR (`revalidate = 3600` / 1h)**.
- **Pagination:** Bounded DB-backed pagination active on `/courses`, `/colleges`, `/sitemap.xml`, `/dashboard/admin/audit-logs`, and `/api/v1/notifications/me`.
- **Stale request protection:** `requestIdRef` guards added to `CourseCatalogView`, `PublicCollegesDirectory`, and `AuditLogsView`.
- **Polling hygiene:** `NotificationBell` polls every 60s only when `document.visibilityState === "visible"`, with in-flight guard and cleanup on unmount.
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` implemented globally in `src/app/globals.css`.
- **Lighthouse:** Not executed in offline sandbox; run post-staging deploy against live HTTPS origin.
