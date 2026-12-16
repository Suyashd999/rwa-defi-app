---
name: RWA Vault
description: Tokenized real-world assets with compliant trading and collateralized lending, in a calm light product UI.
colors:
  ground: "oklch(0.985 0.003 260)"
  ink: "oklch(0.21 0.02 265)"
  panel: "oklch(1 0 0)"
  well: "oklch(0.967 0.004 260)"
  ink-muted: "oklch(0.5 0.02 262)"
  hairline: "oklch(0.915 0.006 260)"
  indigo: "oklch(0.51 0.21 277)"
  indigo-ring: "oklch(0.51 0.21 277 / 0.45)"
  on-indigo: "oklch(1 0 0)"
  destructive: "oklch(0.53 0.2 27)"
  positive: "oklch(0.5 0.13 155)"
  positive-soft: "oklch(0.97 0.03 155)"
  positive-border: "oklch(0.88 0.07 155)"
  caution: "oklch(0.53 0.13 60)"
  caution-soft: "oklch(0.98 0.04 85)"
  caution-border: "oklch(0.89 0.09 80)"
  negative: "oklch(0.52 0.19 27)"
  negative-soft: "oklch(0.97 0.02 25)"
  negative-border: "oklch(0.89 0.06 25)"
  info: "oklch(0.5 0.15 255)"
  info-soft: "oklch(0.97 0.02 255)"
  info-border: "oklch(0.89 0.05 255)"
typography:
  hero-figure:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 600
    lineHeight: "36px"
    fontFeature: "\"tnum\""
  page-title:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: "32px"
    letterSpacing: "-0.015em"
  stat-value:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: "32px"
    fontFeature: "\"tnum\""
  detail-title:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: "28px"
  section-title:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: "24px"
  body:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "20px"
  small:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "18px"
  label:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: "16px"
  mono:
    fontFamily: "Geist Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: "16px"
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
  xl: "10px"
  2xl: "12px"
  full: "9999px"
spacing:
  unit: "4px"
  well: "12px"
  card-sm: "16px"
  card: "20px"
  dialog: "24px"
  section: "32px"
  page-x-phone: "16px"
  page-x-tablet: "24px"
  page-x-desktop: "32px"
  page-max: "1280px"
components:
  button-primary:
    backgroundColor: "{colors.indigo}"
    textColor: "{colors.on-indigo}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "0 14px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "color-mix(in oklch, oklch(0.51 0.21 277), black 12%)"
  button-outline:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "0 14px"
    height: "36px"
  button-outline-hover:
    backgroundColor: "{colors.well}"
  button-secondary:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    height: "36px"
  button-destructive:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.destructive}"
    rounded: "{rounded.lg}"
    height: "36px"
  button-destructive-hover:
    backgroundColor: "{colors.destructive}"
    textColor: "{colors.on-indigo}"
  button-disabled:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.lg}"
  button-sm:
    height: "32px"
    padding: "0 12px"
  button-lg:
    height: "40px"
    padding: "0 16px"
  chip-positive:
    backgroundColor: "{colors.positive-soft}"
    textColor: "{colors.positive}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0 8px"
    height: "22px"
  chip-caution:
    backgroundColor: "{colors.caution-soft}"
    textColor: "{colors.caution}"
    rounded: "{rounded.md}"
    height: "22px"
  chip-negative:
    backgroundColor: "{colors.negative-soft}"
    textColor: "{colors.negative}"
    rounded: "{rounded.md}"
    height: "22px"
  chip-info:
    backgroundColor: "{colors.info-soft}"
    textColor: "{colors.info}"
    rounded: "{rounded.md}"
    height: "22px"
  chip-neutral:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.md}"
    height: "22px"
  panel:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "{spacing.card}"
  stat-tile:
    backgroundColor: "{colors.panel}"
    typography: "{typography.stat-value}"
    rounded: "{rounded.xl}"
    padding: "16px 20px"
  input:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "4px 12px"
    height: "36px"
  table-head:
    backgroundColor: "color-mix(in oklch, oklch(0.967 0.004 260) 60%, transparent)"
    textColor: "{colors.ink-muted}"
    typography: "{typography.label}"
    padding: "0 16px"
    height: "40px"
  table-row:
    typography: "{typography.body}"
    padding: "12px 16px"
    height: "48px"
  dialog:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.2xl}"
    padding: "{spacing.dialog}"
    width: "448px"
  tooltip:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    typography: "{typography.small}"
    rounded: "{rounded.md}"
    padding: "6px 10px"
  header:
    backgroundColor: "{colors.panel}"
    height: "56px"
  nav-tab-active:
    textColor: "{colors.ink}"
    typography: "{typography.body}"
---

# Design System: RWA Vault

## Overview

**Creative North Star: "The Ranked Desk"**

RWA Vault is the category standard for a lending and trading app, executed at Linear's level of craft: a calm, light product surface where every page ranks one job above everything else. A visitor, often watching a projector in a lit room, reads which wallet and role is acting, then the page's one job and its key numbers, then the detail tables. Nothing competes for attention that does not earn it: the ground is a cool near-white, panels are white with one hairline, ink is near-black, and a single indigo marks what you can do next.

Colour is a language, not decoration. Indigo is reserved for the primary action, the current tab and keyboard focus. Green, amber, red and blue appear only as states, always as a soft tint with readable text and a word that names the state. Numbers are set in tabular figures so columns of money line up and health factors read at a glance. A blocked action never just greys out: it turns into a dashed outline and says why, directly beneath it.

This world replaced the earlier dark shadcn look, a wall of equal-weight dark cards, and it refuses that look's habits: no dark theme, no neon, glow, glass or gradients, no uppercase tracked micro-labels, no panels nested in panels.

**Key Characteristics:**
- Light only: cool near-white ground, white hairline panels, near-black ink.
- One accent (indigo) for action, current location and focus; four state hues for meaning only.
- Geist Sans throughout, tabular figures for every amount; Geist Mono only for addresses, hashes and references.
- Page header, at most four stat tiles, then the primary work area, then secondary sections.
- Disabled is explained: dashed outline plus an inline 13px reason.
- Hairline-soft elevation for panels; one clear overlay shadow for dialogs, menus and toasts.

## Colors

A cool, near-neutral ledger lit by one indigo accent, with four state hues that only ever carry meaning.

### Primary
- **Action Indigo** (oklch(0.51 0.21 277), about #4f4cda): primary buttons, the active nav tab's 2px underline, the line-tab underline, focus outlines and rings, links, progress fill, the wordmark's square mark, text caret. Hover darkens it by mixing 12% black. Text on it is white (6.2:1).
- **Indigo Ring** (oklch(0.51 0.21 277 / 0.45)): the 3px focus halo on inputs and select triggers only.

### Neutral
- **Cool Ground** (oklch(0.985 0.003 260), about #f9fafc): the page background behind everything.
- **Panel White** (oklch(1 0 0)): cards, the header bar, inputs, outline buttons, dialogs, menus, toasts.
- **Ink** (oklch(0.21 0.02 265), about #141822): primary text, headings, values; also the tooltip fill.
- **Muted Ink** (oklch(0.5 0.02 262), about #5d646f, 6.0:1 on white): descriptions, labels, table headers, helper text, disabled reasons, disabled button text.
- **Well** (oklch(0.967 0.004 260), about #f2f4f7): table header tint (60%), row hover (40%), inset wells inside panels, segmented-tab track, secondary button fill, neutral chips, skeletons, progress track.
- **Hairline** (oklch(0.915 0.006 260), about #e1e3e7): every border, divider and input outline; the default border colour for all elements.

### State
Each state has a text colour, a `-soft` tint background and a `-border` 1px border, exposed as `text-positive`, `bg-positive-soft`, `border-positive-border` (and the same for caution, negative, info). Every state text colour holds at least 5:1 on its own soft tint.
- **Positive** (oklch(0.5 0.13 155), about #007840): healthy, verified, confirmed, approved, tokenized, repaid. Soft #e6fcec, border #b3e6c4.
- **Caution** (oklch(0.53 0.13 60), about #a05600): at risk, pending, changes requested, guard warnings. Soft #fff7db, border #fad596.
- **Negative** (oklch(0.52 0.19 27), about #be2323): liquidatable, rejected, disputed, written off, KYC expired, errors. Soft #fff0ee, border #ffccc7.
- **Info** (oklch(0.5 0.15 255), about #1762b6): system accounts, informational callouts. Soft #ecf6ff, border #c5ddfc.
- **Destructive** (oklch(0.53 0.2 27), about #c51e21): text and hover fill of destructive buttons; invalid-field borders.

### Named Rules
**The One Accent Rule.** Indigo means "act here" or "you are here" and nothing else. If indigo appears on something that is neither an action, the current location nor focus, it is wrong.

**The Tint Plus Word Rule.** A state is always a soft tint, a readable state-coloured text and a word that names it. Colour alone never carries status, and the raw Tailwind palette (emerald, amber, red, sky and so on) never appears in components.

## Typography

**Body Font:** Geist Sans (via `geist/font`, fallback ui-sans-serif, system-ui) for every role, headings included.
**Mono Font:** Geist Mono (fallback ui-monospace, SFMono-Regular, Menlo) only for wallet addresses, transaction and document hashes, and work-order references.

The scale is fixed rem with no fluid type; the body default is 14px. Every amount, price, percentage, health factor and numeric table column uses tabular figures (`tabular-nums`).

### Hierarchy
- **Hero figure** (600, 30px / 36px, tabular): at most one per page, at `lg` and up only (the Portfolio net-worth tile); it is the stat value scaled up.
- **Page title** (600, 24px / 32px, -0.015em, balanced wrap): the single `h1` in the shared page header.
- **Stat value** (600, 24px / 32px, tabular, truncates): the number in a stat tile; a state tone colours only this value.
- **Detail title** (600, 18px / 28px): the heading of a focused detail panel (review detail, journey detail) and admin section headings. Dialog titles use 18px / 24px.
- **Section title** (600, 16px / 24px): panel titles and section `h2`s; 15px in compact panels.
- **Body** (400, 14px / 20px): text, table cells, buttons (500), inputs (16px on phones to prevent zoom, 14px from `md`).
- **Small** (400, 13px / 18px): panel descriptions, stat sub-lines, helper text, disabled reasons, tooltips, small buttons. The most used size in the build.
- **Label** (500, 12px / 16px, sentence case, Muted Ink): field labels, stat-tile labels, table headers, chips.
- **Mono** (400, 12–14px): addresses and hashes, usually 12px or 13px muted; references in a detail heading may run 14–16px semibold.

### Named Rules
**The Sentence Case Label Rule.** Labels are 12px medium sentence case in Muted Ink. No uppercase, no letter-spaced micro-labels, no eyebrow kickers above headings.

**The Tabular Figures Rule.** If it is a number someone will compare, it is set in tabular figures.

## Layout

- **Page column:** centred, max 1280px (`max-w-7xl`), horizontal padding 16px on phones, 24px from `sm`, 32px from `lg`; 32px top and bottom padding. The header bar uses the same column.
- **Page order:** page header (title, one-line description capped at 70ch, primary action right-aligned from `sm`, stacked below on phones), then up to four stat tiles, then the primary work area, then secondary sections. Page sections are separated by 32px (`space-y-8`); groups inside a section by 24px; panel internals by 16–20px.
- **Stat rows:** 2 columns on phones, 4 from `lg`.
- **Work grids:** collapse to one column below `lg`. Two-column layouts are asymmetric, e.g. a 20rem rail beside a fluid column (Journey) or 3fr / 2fr (detail and form plus preview).
- **Sticky rails:** a secondary column that holds the page's actions or detail sticks at 80px from the top (`top-20`), capped at the viewport height minus 96px and scrolls internally.
- **Breakpoints:** Tailwind defaults (`sm` 640, `md` 768, `lg` 1024, `xl` 1280); checked at 390px phone, 1440×900 desktop. No horizontal page overflow at 390px.
- **Spacing rhythm:** 4px base. Panel padding 20px (16px compact), wells 12–16px, dialogs 24px.

## Elevation & Depth

Depth is mostly tonal: white panels on a cool ground, separated by one hairline. Shadows are faint and structural; there is exactly one clear overlay shadow.

**Shadow Vocabulary**
- **xs** (`0 1px 2px rgb(16 24 40 / 0.04)`): resting panels, stat tiles, inputs, select triggers, outline and destructive buttons, the active segmented tab.
- **md** (`0 4px 12px -2px rgb(16 24 40 / 0.1)`): tooltips.
- **lg** (`0 12px 32px -8px rgb(16 24 40 / 0.18)`): dialogs, select menus, the mobile nav panel, toasts.

Dialog overlay is slate at 40% (`rgb(15 23 42 / 0.4)`), with no blur.

### Named Rules
**The One Overlay Shadow Rule.** Anything that floats above the page (dialog, menu, mobile nav, toast) takes `shadow-lg`; nothing resting on the page does. No glow, no glass, no coloured halos.

## Shapes

Gently rounded, tightening as elements shrink: dialogs 12px, panels, alerts, menus and toasts 10px, buttons, inputs, wells and the segmented-tab track 8px, chips, tooltips, tab segments, skeletons and the wordmark mark 6px, small inline elements 4px; progress tracks, the active-nav underline and empty-state icon discs are fully round. Borders are always 1px Hairline (or a state `-border`); dashed borders are reserved for disabled buttons.

### Named Rules
**The Flat Panel Rule.** Panels never nest inside panels. Grouping inside a panel uses a Well (8px radius, Well fill, 12–16px padding) or a hairline divider. No one-sided coloured borders.

## Components

### Buttons
Quiet, compact, decisive. Radius 8px, 14px medium text, 1px border (transparent unless the variant draws one), 150ms ease-out colour transitions, a 1px press-down on `:active`.
- **Sizes:** default 36px tall (14px side padding), `sm` 32px (12px padding, 13px text), `lg` 40px (16px padding), `xs` 24px (12px text, 6px radius); square icon buttons 24/32/36/40px.
- **Primary:** Action Indigo fill, white text; hover mixes 12% black into the indigo.
- **Outline** (the most used variant): Panel White, Hairline border, Ink text, `shadow-xs`; hover Well fill.
- **Secondary:** Well fill, Ink text; hover mixes 6% ink into the fill.
- **Ghost:** no fill; hover Well. Used for icon buttons (menu toggle, dialog close).
- **Destructive:** Panel White, negative-border, Destructive text, `shadow-xs`; on hover or focus it fills solid Destructive with white text.
- **Link:** indigo text, underline on hover (4px offset).
- **Focus:** a solid 2px Action Indigo ring with a 2px offset on the ground colour (destructive uses a destructive ring).
- **Disabled:** primary, outline, secondary and destructive take a dashed Hairline border, transparent fill, Muted Ink text and no shadow; ghost and link only switch to Muted Ink text. Disabled buttons ignore the pointer entirely (`pointer-events-none`), so hover styles never fire on them. A disabled guarded action also shows its reason in a tooltip and as 13px Muted Ink text directly under the button; an allowed-with-warning action shows a caution line with a triangle icon instead.

### Chips (badges)
22px tall, 6px radius, 8px side padding, 12px medium text, 1px border, optional 12px leading icon. State chips use the state's soft tint, border and text (`positive`, `caution`, `negative`, `info`); `neutral` is Well with Muted Ink; `default` is indigo at 10% with indigo text; `outline` is white with a Hairline. The header KYC chip collapses to its icon below `lg` (the text stays as screen-reader text and title), and each state uses a differently shaped shield icon so it is never colour-only.

### Panels (cards)
White, 1px Hairline, 10px radius, `shadow-xs`, 20px padding and gap (16px when `size="sm"`). The header is a grid: title (16px semibold) with an optional 13px Muted Ink description on the left and actions top-right. An optional footer sits on a 40% Well tint above a hairline.

### Stat tiles
A compact panel (16px vertical, 16px/20px horizontal padding): a 12px label above a 24px semibold tabular value, an optional 13px sub-line and an optional 20px muted icon top-right. The tone (`good`, `warn`, `bad`) colours only the value. Loading shows a 32px skeleton bar in place of the value.

### Inputs and selects
36px tall (32px small select), 8px radius, Panel White, 1px Hairline, `shadow-xs`, 12px side padding. Hover darkens the border slightly (18% ink mixed in). Focus switches the border to Action Indigo and adds a 3px Indigo Ring halo. Invalid: Destructive border with a 3px 20% destructive halo. Disabled inputs take the Well fill at 60% opacity. Labels sit above the field (12px medium, Muted Ink). Select menus are 10px-radius white popovers with `shadow-lg`; items are 6px-radius rows highlighted with Well and a trailing check.

### Tables
Always inside a panel and always wrapped in a horizontal scroll container (`overflow-x-auto`), so on phones the table scrolls inside its panel, never the page. Header row 40px, 60% Well tint, 12px medium Muted Ink sentence-case labels. Body rows 48px with hairline dividers and a 40% Well hover; cells 16px horizontal and 12px vertical padding, 14px text. Header and body cells are `nowrap` by default; columns that must wrap opt out. Numeric columns are right-aligned and tabular; the first column is the identifier. A wide table may pin its action column to the right edge (`sticky right-0`) with a left hairline and a faint leftward edge shadow (`-8px 0 8px -8px rgb(16 24 40 / 0.12)`), keeping the row's own fill (Well in the header, Panel White in the body); the Market order book's Buy column is the instance.

### Navigation (header)
A sticky 56px white bar with a bottom hairline, above everything at `z-40`. Left: the wordmark, a 24px indigo 6px-radius square holding a white vault icon beside "RWA Vault" in 15px semibold tight tracking. Then the primary nav, one `<nav aria-label="Primary">`. Right: notifications bell, KYC chip, the RainbowKit connect button (light theme, borders and 8px radius matched, no shadow; chain shown as an icon on large screens, account as avatar on small).
- **From `md`:** tabs fill the bar's height. Each is 14px medium Muted Ink with an inner 6px-radius hover pill in Well; the active tab is Ink with a 2px fully-rounded indigo underline on the bar's bottom edge and `aria-current="page"`. The row scrolls horizontally with a hidden scrollbar rather than wrapping.
- **Below `md`:** the tabs move behind a ghost Menu icon button at the far right of the bar (it toggles to an X). The panel drops under the bar full-width: white, bottom hairline, `shadow-lg`, 8px padding, 40px link rows with 8px radius; the active link sits on Well. It closes on Escape (focus returns to the button), on any outside pointer press, and on navigation.
- **Focus:** an inset 2px indigo ring.

### Tabs (in-page)
Two variants. **Segmented** (default): a 36px Well track with 4px padding and 8px radius; the selected segment is a white, 6px-radius raised piece with `shadow-xs` and a hairline ring. **Line**: a hairline baseline with a 2px indigo underline under the active tab. Focus is a solid 2px indigo ring with 1px offset.

### Alerts and callouts
10px radius, 1px border, 16px by 12px padding, an optional 16px leading lucide icon in a two-column grid. State variants (`caution`, `destructive`, `info`, `positive`) use the state's soft tint and border with a semibold state-coloured title and an Ink description; the default variant is a white panel with a Muted Ink description. Used for the page's next-action callout and for warnings. Caution is the most common variant.

### Dialogs
Centred white panel, 12px radius, hairline border, `shadow-lg`, 24px padding, 448px max width from `sm` (full width minus 32px on phones) and scrollable within the viewport. Title 18px semibold, description 14px Muted Ink, ghost close button top-right. Footer actions are right-aligned in a row from `sm` and stack in reverse on phones (primary on top). Opens and closes with a 150ms fade and 95% zoom over the 40% slate overlay.

### Tooltips
Inverted: Ink fill, ground-coloured 13px text, 6px radius, 10px by 6px padding, max 320px wide, `shadow-md`, with a matching arrow. They appear immediately (no delay) and carry disabled reasons.

### Address labels
A wallet address as a 12px Geist Mono short form on a Well chip (6px radius, 6px by 2px padding, never wrapping) with the full address in its title, followed on the demo chain by the persona name in 12px Muted Ink, then a 24px ghost copy button (the icon turns to a positive check for 1.5s). In dense table cells the `compact` form hides the persona visually but keeps it as screen-reader text and in the chip's title.

### Health factor gauge (signature)
The health factor value in 16px semibold tabular, coloured by level, with a caption chip on the right (Healthy, At risk, Liquidatable soon, No debt), above a 6px fully-rounded Well track whose fill takes the same state colour. Full scale is HF 2.0. Levels: positive above 1.5, caution 1.1–1.5, negative below 1.1. With no price it shows an em dash and "Price unavailable" over an empty track.

### Empty states
A panel with centred content: a 40px round Well disc holding a muted info icon, a 14px medium title saying what is missing, a 13px Muted Ink description (max 448px) naming the next step, then the action.

### Feedback
- **Skeletons:** Well-coloured pulse blocks, 6px radius, shaped like the content they replace.
- **Progress:** a 6px round Well track with an indigo (or state) fill that animates width over 200ms ease-out.
- **Toasts:** bottom-right, white, hairline border, 10px radius, `shadow-lg`; only the 16px state icon carries colour (positive check, info, caution triangle, negative octagon, muted spinner while loading).

## Do's and Don'ts

### Do:
- **Do** keep the page order: page header, up to four stat tiles, the primary work area, then secondary sections, with 32px between sections.
- **Do** reserve Action Indigo (oklch(0.51 0.21 277)) for primary actions, the current tab and focus.
- **Do** show state as soft tint, state text and a 1px state border, with a word that names the state.
- **Do** set every amount, price, percentage and numeric column in tabular figures.
- **Do** explain every disabled action with a 13px Muted Ink reason directly under it, alongside the dashed disabled button.
- **Do** keep keyboard focus visible: a solid 2px indigo outline or ring with a 2px offset (inputs: indigo border plus a 3px 45% indigo halo).
- **Do** put tables inside a panel in an `overflow-x-auto` container with `nowrap` cells, so phones scroll the table and never the page.
- **Do** use 10px radius for panels, 8px for buttons and inputs, 6px for chips, 12px for dialogs.
- **Do** keep transitions to 150ms ease-out on colour, background and opacity, and honour `prefers-reduced-motion`.
- **Do** use lucide-react for every icon.

### Don't:
- **Don't** ship a dark theme or any `dark:` styles; the app is light only.
- **Don't** use raw Tailwind palette colours (emerald, amber, red, sky and so on) in components; use the state tokens.
- **Don't** use gradients, glow, glass, backdrop blur or coloured shadows.
- **Don't** use uppercase or letter-spaced micro-labels or eyebrow kickers above headings.
- **Don't** nest panels inside panels or use one-sided coloured border accents.
- **Don't** put more than four stat tiles in a row.
- **Don't** give resting elements the overlay shadow; `shadow-lg` is for floating layers only.
- **Don't** use Geist Mono for anything but addresses, hashes and references.
- **Don't** use emoji as icons.
