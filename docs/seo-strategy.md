# SEO Strategy & Authority Infrastructure — Nexorium Ed Tech

## 1. On-Page SEO Architecture

- **Canonical Base URL & Metadata Templates (`src/shared/lib/seo/`):**
  - `SEO_CONFIG` centralizes `Nexorium Ed Tech`, `%s | Nexorium Ed Tech` title template, `en_IN` Open Graph locale, and India-focused keywords.
  - `buildPageMetadata()` generates canonical URLs, Open Graph tags, Twitter/X `summary_large_image` cards, and explicit `robots` directives (`noindex, nofollow` for invalid/revoked or private views).
- **JSON-LD Schema.org Structured Data (`src/shared/lib/seo/json-ld.ts`):**
  - `EducationalOrganization` embedded in root `layout.tsx`.
  - `WebSite` (`SearchAction` targeting `/courses?q=`) and `FAQPage` embedded on `/`.
  - `Course` + `Offer` (INR pricing) and `BreadcrumbList` embedded on `/courses/[slug]`.
  - All JSON-LD serialization escapes `<` as `\u003c` via `safeSerializeJsonLd()` to prevent `</script>` XSS injection.
- **Semantic HTML5 & Core Web Vitals:**
  - Public landing pages use semantic landmarks (`<header>`, `<main>`, `<section>`, `<footer>`), single `<h1>` per route, and server-rendered content for fast LCP and zero CLS.

---

## 2. Technical SEO & Crawlability

- **`src/app/robots.ts`:**
  - Allows crawling of `/`, `/courses`, `/colleges`, `/careers`, and `/verify`.
  - Explicitly disallows `/dashboard/`, `/api/`, `/auth/`, `/login`, `/register`, `/forgot-password`, and `/reset-password` so authenticated workspaces and APIs are never indexed.
- **`src/app/sitemap.ts`:**
  - Dynamically lists static landing pages and all `status = 'published'` `/courses/[slug]` URLs.
  - Never includes private student profiles, draft courses, or unverified certificate codes.
- **Search Console Verification Steps:**
  1. Set `NEXT_PUBLIC_APP_URL=https://nexorium.in` in Vercel Production.
  2. Verify domain ownership in **Google Search Console** and **Bing Webmaster Tools** via DNS TXT record.
  3. Submit `https://nexorium.in/sitemap.xml` and monitor index coverage.

---

## 3. Off-Page SEO & Organic Backlink Playbook

1. **LinkedIn Credential Backlinks (`CertificateShareActions.tsx`):**
   - Students earn 1-click **"Add to LinkedIn Profile"** buttons pre-filling `CERTIFICATION_NAME`, `organizationName=Nexorium Ed Tech`, `certId`, and `certUrl=https://nexorium.in/verify/<code>`, generating high-trust organic backlinks and dynamic `next/og` verification cards.
2. **Pan-India College Discovery (`/colleges`):**
   - Public, zero-PII directory of Indian colleges and universities drives long-tail organic search traffic for regional college names + internships/skills.
3. **Public Opportunities Preview (`/careers`):**
   - Indexes active internships and placement drives (organization, role, stipend/CTC) while gating applications behind verified student profiles.
4. **UTM Attribution:**
   - Outbound social shares and partner links can be tracked with PostHog (`utm_source`, `utm_medium`, `utm_campaign`) without storing PII.
