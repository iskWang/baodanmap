---
name: BaoDanMap
description: Bright, calm Taiwanese personal insurance coverage dock and traceable side-by-side clause verification workspace (V2).
colors:
  teal-jade: "#0f766e"
  teal-jade-deep: "#0c5f59"
  teal-tint: "#e6f6f4"
  teal-border: "#99dad3"
  persimmon-warm: "#9a3f15"
  persimmon-tint: "#fdf1ea"
  persimmon-border: "#edc3ad"
  porcelain-canvas: "#f7f8f6"
  pure-surface: "#ffffff"
  stone-subtle: "#f1f3f0"
  stone-muted: "#e9ede8"
  hairline-border: "#dfe4de"
  border-strong: "#c2cbc2"
  ink-primary: "#172126"
  ink-secondary: "#44535c"
  ink-muted: "#63737d"
  contract-active-bg: "#e4f6ec"
  contract-active-fg: "#135e3a"
  contract-lapsed-bg: "#fef3d6"
  contract-lapsed-fg: "#855200"
  contract-terminated-bg: "#feeceb"
  contract-terminated-fg: "#a32018"
  clause-ready-bg: "#e6f6f4"
  clause-ready-fg: "#0d5e58"
  clause-draft-bg: "#fdf3dc"
  clause-draft-fg: "#7f4f00"
  clause-missing-bg: "#edf0ee"
  clause-missing-fg: "#4a5961"
typography:
  pane-title:
    fontFamily: "\"Noto Sans TC\", \"PingFang TC\", \"Hiragino Sans\", \"Microsoft JhengHei\", system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 700
    lineHeight: 1.3
  section-heading:
    fontFamily: "\"Noto Sans TC\", \"PingFang TC\", \"Hiragino Sans\", \"Microsoft JhengHei\", system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 700
    lineHeight: 1.35
  body:
    fontFamily: "\"Noto Sans TC\", \"PingFang TC\", \"Hiragino Sans\", \"Microsoft JhengHei\", system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "\"Noto Sans TC\", \"PingFang TC\", \"Hiragino Sans\", \"Microsoft JhengHei\", system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.3
spacing:
  xs: "6px"
  sm: "10px"
  md: "16px"
  lg: "20px"
  xl: "28px"
rounded:
  sm: "8px"
  md: "12px"
  lg: "18px"
  pill: "999px"
components:
  button-primary:
    backgroundColor: "{colors.teal-jade}"
    textColor: "{colors.pure-surface}"
    rounded: "{rounded.sm}"
    padding: "9px 15px"
  button-primary-hover:
    backgroundColor: "{colors.teal-jade-deep}"
  button-secondary:
    backgroundColor: "{colors.teal-tint}"
    textColor: "{colors.teal-jade}"
    rounded: "{rounded.sm}"
    padding: "9px 15px"
  dock-tile:
    backgroundColor: "{colors.stone-subtle}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.md}"
    padding: "11px 6px"
  dock-tile-hit:
    backgroundColor: "{colors.teal-jade}"
    textColor: "{colors.pure-surface}"
    rounded: "{rounded.md}"
    padding: "11px 6px"
---

# Design System: BaoDanMap

## Overview

**Creative North Star: "The Sunlit Clinic Desk"**

BaoDanMap V2 replaces the old V1 orienteering map and avoids monochrome all-blue SaaS card walls. It feels like a bright, calm, modern Taiwanese/Japanese personal medical-record and finance tool: crisp pure-white work panes resting over a sunlit warm-neutral porcelain ground, guided by a single-row 8-domain geometric SVG icon dock above a balanced 50/50 two-column workspace.

Every screen is built for real-world clarity under mild medical stress—minimal prose, unified 20px stroke iconography, unmistakable dual-status separation, and purposeful 250ms motion that dims unrelated coverage domains in place without shifting layout.

**Key Characteristics:**
- Bright warm-neutral porcelain ground (`#f7f8f6`) paired with crisp white panes (`#ffffff`)—never monochrome blue or dark-mode drama.
- Single-row 8-domain SVG icon dock on desktop (4×2 thumb dock on mobile) with smooth in-place dimming during live keyword search.
- Strict separation between Contract Validity (`●` circular dot) and Clause Readiness (`■` / `□` / `▫` square glyphs) across all three zones.
- Zero claim verdicts, zero upsell/gap-analysis copy, and zero stored OCR photos.

## Colors

A bright, calm palette anchored by Deep Teal-Jade for active focus and Warm Persimmon-Amber strictly for active medical-event stages and boundary callouts.

### Primary
- **Teal-Jade** (`#0f766e`): Primary actions, active navigation state, matched 8-domain icon dock tiles, and keyboard focus rings.
- **Teal-Jade Deep** (`#0c5f59`): Hover state for primary buttons.
- **Teal Tint** (`#e6f6f4`) & **Teal Border** (`#99dad3`): Secondary buttons, selected guided choices, and personal-space status pill.

### Secondary
- **Persimmon-Warm** (`#9a3f15`): Active medical-event stage tags, keyword match counters, Layer 2 triggers, and neutral boundary notices (≥6:1 contrast on warm tint and white).
- **Persimmon Tint** (`#fdf1ea`) & **Persimmon Border** (`#edc3ad`): Soft warm surfaces for Synthetic Demo pills and neutral legal/medical boundary banners.

### Neutral
- **Porcelain Canvas** (`#f7f8f6`): Page background—warm-neutral and sunlit so white panes read cleanly without cool blue fatigue.
- **Pure Surface** (`#ffffff`): Topbar, icon dock container, and split-desk work panes.
- **Stone Subtle** (`#f1f3f0`) & **Stone Muted** (`#e9ede8`): Inset preview columns, form backgrounds, and footer.
- **Ink Primary** (`#172126`), **Ink Secondary** (`#44535c`), **Ink Muted** (`#63737d`): High-contrast Traditional Chinese typography scale (≥4.5:1 on light grounds).

### Named Rules
**The No-Monochrome-Blue Rule.** Keep the page canvas warm-neutral (`#f7f8f6`) and reserve Deep Teal-Jade (`#0f766e`) strictly for interactive focus and primary controls, balanced by Warm Persimmon (`#9a3f15`) on event callouts and boundary reminders.
**The Dual-Glyph Separation Rule.** Contract validity badges always pair text with circular dots (`●`), while clause readiness badges always pair text with square glyphs (filled `■` for ready, dashed `□` for draft, outlined `▫` for missing) so status never relies on hue alone.

## Typography

**Body & UI Font:** `Noto Sans TC` with platform Traditional Chinese fallbacks (`PingFang TC`, `Hiragino Sans`, `Microsoft JhengHei`, `system-ui`), using `font-variant-numeric: tabular-nums` so counts, ROC dates, and page numbers align cleanly.

### Hierarchy
- **Pane Title** (`700`, `1.0625rem` / `17px`, `1.3` line-height): Primary heading for each split-desk work pane.
- **Section Heading** (`700`, `0.9375rem` / `15px`, `1.35` line-height): Layer 1 / Layer 2 guided sections and policy group headers.
- **Body** (`400`, `0.875rem` / `14px`, `1.55` line-height, max measure `72ch` on verbatim clauses): Policy summaries, guided options, and verbatim clause text.
- **Label** (`700`, `0.75rem` / `12px`, `1.3` line-height): Dual-status badges, quick symptom chips, and source locators.

## Layout

- **Three-Zone Navigation:** Desktop displays a sticky `min-height: 60px` white top bar with integrated search, 3-zone segmented nav (`首頁總覽` / `就醫事件` / `保單與條款庫`), and Demo/Personal toggle; mobile (`< 900px`) shifts navigation to a thumb-reachable 3-tab bottom bar.
- **Mobile-First Breakpoints:** All responsive rules in `frontend/src/styles.css` use `@media (min-width: 640px)` and `@media (min-width: 900px)`.
- **8-Domain Icon Dock:** 4×2 grid on mobile, expanding to a single 8-column horizontal row (`repeat(8, 1fr)`) at `≥ 900px`.
- **Split Desk:** Single column on mobile (with a `就醫重點` / `對應條文` segmented tab on `/events` Stage B), expanding to a balanced `1fr 1fr` two-column desk at `≥ 900px`.

## Elevation & Depth

Soft, low-offset ambient shadows separate primary work panes from the porcelain canvas without heavy drop-shadow clutter.

**Shadow Vocabulary:**
- **Pane Ambient:** `0 4px 18px rgba(23, 33, 38, 0.04)` — default resting elevation for `.v2-pane`, `.v2-dock-section`, and `.v2-subbar`.
- **Focus Lift:** `0 10px 24px rgba(15, 118, 110, 0.14)` — applied exclusively to matched/selected tiles in `.v2-dock-tile.is-hit`.

## Shapes

- Gently curved corners: `8px` (`sm`) on buttons, inputs, and badges; `12px` (`md`) on dock tiles and inset cards; `18px` (`lg`) on primary work panes; `999px` (`pill`) on quick symptom chips and status pills.
- Crisp `1px` (`#dfe4de`) borders define containers; active focus steps up to `1.5px` (`#0f766e`). Never use one-sided colored stripes on rounded cards.

## Components

- **8-Domain Icon Dock (`v2-dock-tile`):** Unified 20px stroke SVG icon + domain label + count. Matched items lift (`translateY(-3px)`) in Deep Teal-Jade (`#0f766e`); unmatched items dim in place (`opacity: 0.32; filter: saturate(0.35)`) over `250ms cubic-bezier(0.22, 1, 0.36, 1)` without reordering.
- **Dual-Status Badges (`ContractStatusBadge`, `ClauseReadinessBadge`):** Compact `6px` rounded pills pairing `●` dots (contract validity) and `■`/`□`/`▫` squares (clause readiness) with explicit Traditional Chinese labels.
- **Expandable Policy Row (`v2-policy-row`):** Hairline-divided row inside `.v2-pane` (never nested shadowed cards) that rotates its chevron and reveals benefit focus, endorsement reminders, and direct PDF/URL links.
- **Two-Layer Guided Controls (`v2-choice-btn`, `v2-choice-card`):** Tactile selectable pills and hint cards with expandable `2-2-6 vs. 2-2-7` plain-language tooltips.
- **Side-by-Side Comparison Desk (`v2-split-desk`):** Pure 50/50 desk pairing de-identified clinical facts + auto-saving personal memo on the left against verbatim clause excerpts, page numbers, PDF/URL links, and `已檢視` checkboxes on the right.

## Do's and Don'ts

### Do:
- **Do** keep all 8 coverage domains in fixed order (`01 住院` through `08 其他／未分類`) and dim unmatched tiles in place during keyword search.
- **Do** display `尚無此分類建檔紀錄，不代表您無相關保障` inside every empty territory view.
- **Do** display `僅供參考，不得要求醫師依此改寫診斷書或處置` on every clause preview and comparison surface.
- **Do** separate contract validity (`●`) and clause readiness (`■`/`□`/`▫`) with both distinct labels and distinct shapes.
- **Do** draw all icons from `frontend/src/components/Icons.tsx` in the unified `1.85px` geometric stroke style, and honor `prefers-reduced-motion: reduce`.
- **Do** write responsive rules in `frontend/src/styles.css` strictly Mobile-First (`@media (min-width: ...)`).

### Don't:
- **Don't** introduce claim verdicts (`支持`/`矛盾`/`不足`/`可理賠`/`符合給付`), gap-analysis, or upsell copy anywhere in the UI.
- **Don't** wash the page in monochrome blue or reintroduce V1 topographic contours / Course Magenta.
- **Don't** place kickers/eyebrows above headings, one-sided colored stripes on rounded cards, or nested shadowed cards inside panes.
- **Don't** store original or masked OCR photos; one-shot OCR must extract form text and immediately discard the image.
