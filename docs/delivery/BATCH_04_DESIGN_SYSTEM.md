# Nexorium Ed Tech — Design System (Batch 04)

Implemented via Tailwind CSS v4 tokens in `src/app/globals.css` and shared primitives under `src/shared/components/ui/`.

## Color Palette (Light Theme)

| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--nx-primary` | `#047857` | Primary buttons, brand mark, active links, focus ring |
| `--nx-primary-hover` | `#065F46` | Primary hover, soft badge text |
| `--nx-primary-soft` | `#ECFDF5` | Soft highlights, icon containers, CTA banner |
| `--nx-accent` | `#C2410C` | Credential accent actions, secondary emphasis |
| `--nx-accent-soft` | `#FFF7ED` | Warning/credential soft background |
| `--background` | `#FAFAF9` | Global page background |
| `--surface` | `#FFFFFF` | Cards, headers, inputs, footer |
| `--foreground` | `#1C1917` | Primary readable text |
| `--text-secondary` | `#57534E` | Descriptions and secondary navigation |
| `--text-muted` | `#6B7280` | Meta labels, copyright |
| `--border` | `#E7E5E4` | Subtle card, input, and divider borders |
| `--error` | `#B91C1C` | Destructive buttons and error alerts |
| `--warning` | `#92400E` | Pending/warning badges |
| `--success` | `#15803D` | Verified/success badges |

## Typography & Accessibility

- **Font stack:** System sans with `"Noto Sans", "Noto Sans Devanagari", sans-serif` fallback for crisp Hindi/Unicode rendering.
- **Skip link:** Root `layout.tsx` includes a keyboard-accessible "Skip to main content" link targeting `#main-content`.
- **Focus & motion:** Global `:focus-visible` ring (`#047857`) and `@media (prefers-reduced-motion: reduce)` reset.
