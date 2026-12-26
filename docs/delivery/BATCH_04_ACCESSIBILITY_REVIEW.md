# Nexorium Ed Tech — Accessibility Review (Batch 04)

- **Target:** WCAG 2.2 AA (honest partial review — automated checks and visual inspection performed; full manual screen-reader audit still recommended prior to public launch).
- **Implemented Improvements:**
  - Skip-to-main-content link in `src/app/layout.tsx` targeting `#main-content`.
  - High-contrast Emerald `#047857` / Stone `#1C1917` / `#FAFAF9` palette with global `:focus-visible` indicator.
  - `@media (prefers-reduced-motion: reduce)` handling in `src/app/globals.css`.
  - Removed nested `<Link><Button>` / `<a><Button>` interactive markup (`BUG-012`).
  - Accessible mobile navigation toggle (`aria-label`, `aria-expanded`, `aria-controls`, `Escape` close).
  - Explicit form labels, `role="alert"` on error banners, and non-color-only status badges.
  - Devanagari/Unicode font fallback (`Noto Sans Devanagari`).
