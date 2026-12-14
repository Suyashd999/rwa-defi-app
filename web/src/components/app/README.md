# components/app: shared screen primitives

Tailwind v4 + shadcn (`@base-ui/react`, use the `render` prop, not `asChild`). Tokens only (no raw hex), spacing on the
4/8/12/16/24/32/48/64 scale (`p-1 p-2 p-3 p-4 p-6 p-8 p-12 p-16`), sentence case, one radius scale, light only.
Import as `@/components/app/<file>`.

## Layout

| Export (file) | Props | Notes |
|---|---|---|
| `PageHeader` (`page-header.tsx`) | `title`, `description?`, `actions?`, `status?`, `className?` | Renders the page's only `<h1>` (28/36, 32/40 from 1024). Not a `<header>` element (e2e scopes `header` to the site header). |
| `PageShell` (`page-header.tsx`) | `children`, `className?` | `flex flex-col gap-12`, with 32 under the `PageHeader`. Wrap the whole tab: `<PageShell><PageHeader/> ... </PageShell>`. |
| `Section` (`section.tsx`) | `title`, `description?`, `actions?`, `id?`, `children`, `className?` | `<section>` with an h2 (20/28) and 24 to the content. Cards inside use h3. `id` is the anchor target (e.g. `risk`). |
| `Panel` (`panel.tsx`) | `title?`, `className?`, any div props | The one inset: `--secondary`, radius 6, padding 16, plain ink text. Previews, formulas, runbook steps, grouped forms. Never card in panel in card. |
| `StatGrid` (`stat-grid.tsx`) | `columns?: 2..6` (default 4), `featured?: boolean`, `children`, `className?` | Equal columns from `lg` (from `xl` for 5 and 6), 2-up below, gap 24 (12 under 640). `featured` makes the first card a full row below the breakpoint (Portfolio net worth). |
| `KeyValue` (`key-value.tsx`) | `label`, `value`, `layout?: "row" \| "stacked"`, `mono?`, `className?`, `valueClassName?` | Label element is immediately followed by the value element (siblings). `row` = label left / value right with a hairline; `stacked` = 13/500 label over a 16 value. |
| `KeyValueGrid` (`key-value.tsx`) | `columns?: 2 \| 3 \| 4`, `children`, `className?` | Grid of stacked `KeyValue`s; 2 columns on phones. |
| `DataTable` (`data-table.tsx`, client) | `children` (`TableHeader`/`TableBody`/`TableFooter`), `aria-label?`, `bare?`, `stickyFirstColumn?`, `className?` | Card with zero padding around `ui/table`. Under 768 scrolls inside its own box, first column sticky, 24px fade at the cut edge. Keep column order and cell count; every body cell stays a `<td>`; numeric columns `className="text-right tabular-nums"`; addresses/hashes `type-mono`. `bare` skips the Card. |
| `EmptyState` (`empty-state.tsx`) | `icon?: LucideIcon`, `title`, `description?`, `action?`, `panel?` (default true), `className?` | Left-aligned, inside a `Panel`. Title is a noun phrase; at most one secondary action. No dashed borders. |
| `Notice` (`notice.tsx`) | `tone?: "info" \| "warning" \| "danger"`, `title?`, `children?`, `action?`, `icon?`, `className?` | Replaces ad-hoc `Alert` looks. Soft state fill, 16px icon in the state colour, ink text. Role is `status` for info, `alert` otherwise. |
| `Field` (`field.tsx`, client) | `label`, `helper?`, `error?`, `children: ReactNode \| ((p: { id, "aria-describedby", "aria-invalid" }) => ReactNode)`, `className?` | Label above (14/500, `htmlFor` wired), helper or error (14px) under. Pass a function child to wire the ids onto an `Input`/`SelectTrigger`. `TokenAmountInput` already does this itself. |
| `FormPanel` (`form-panel.tsx`) | `title`, `description?`, `role?`, `children`, `preview?`, `actions?`, `reason?`, `id?`, `className?` | A top-level `Card` for one form: fields, `preview` in a `Panel`, an action row (ONE primary), then the one-line disabled `reason`. Never inside another card; inside a card use `Panel` or hairline groups. `role` is a top-right chip (a neutral `Badge`). |
| `AppFooter` (`app-footer.tsx`) | none | Already mounted by `(app)/layout.tsx`. |
| `MobileNavSheet` (`mobile-nav-sheet.tsx`) | none | Already mounted by `SiteHeader`. |

## Shared components (top-level, props unchanged)

- `StatCard` `{ label, value, sub?, icon?, tone?: "default"|"good"|"warn"|"bad", loading?, size?: "default"|"lg", className? }`. New `size="lg"` takes the h1 size (Portfolio net worth). Keep the label immediately followed by the value.
- `HfGauge` `{ hf, className?, compact? }`: keeps `data-level` and the "Health factor" name; readout 28/32 (20/28 compact), label beside it, 6px track with ticks at HF 1.0 and 1.5.
- `TokenAmountInput` same props; label above, 44px field, unit and MAX (32px tonal) inside, error under with `aria-describedby`.
- `ConnectGate`, `UnsupportedNetwork`, `KycBadge`, `AssetStatusBadge` keep their props.

## ui/* changes that affect tab code

- `Button`: one pair. `default` = filled teal; `secondary`, `outline`, `ghost` all = the tonal secondary; `destructive` = tonal with a danger label; `link` = link look. Sizes: default 44, `sm`/`xs` 32 (44 under 768), `icon` 44. Do not add colour classes to buttons.
- `Badge`: variants `neutral | success | warning | danger | info` (legacy `default/secondary/outline/ghost/link` = neutral, `destructive` = danger). Do not pass `bg-*`/`text-*` colour classes.
- `Card`: padding is vertical on the card and horizontal on `CardHeader`/`CardContent`/`CardFooter`; use `className="p-0 gap-0"` for edge-to-edge content. `data-slot="card"` stays.
- `Tabs`: ink pill indicator slides by transform; `variant` is ignored. `Alert`: variants `default | info | warning | destructive | danger`.
- `Skeleton` is static (no pulse). `Progress` track is 4px.

## Type and layout utilities (globals.css)

`type-h1 type-h2 type-h3 type-label type-helper type-stat type-stat-lg type-mono`, `app-container` (page container, gutters 24/48/80), `link` (running-text link), `tabular-nums` (Tailwind). Sizes: `text-xs` = 13px, `text-sm` = 14, `text-base` = 16. Headings are weight 500 (`font-medium`, never `font-semibold`).

State colour tokens (Tailwind names): `success`, `warning`, `warning-fill` (fills only), `danger`, `info`, each with `-soft`; plus `foreground-soft` (running text), `muted-foreground` (labels and meta), `line-strong`, `wash`, `scrim`.

## Audit

Run in your own folders until empty (a match inside a state-token class is fine):

```
rg 'emerald|amber-|red-[0-9]|rose-|zinc-|sky-|green-[0-9]|dark:|uppercase|tracking-wide|font-semibold|text-\[1[01]px\]|opacity-50|\b(p|gap|space-y|m[tbxy]?)-(1\.5|2\.5|3\.5|5|7)\b' web/src/components/<tab> 'web/src/app/(app)/<tab>'
```
