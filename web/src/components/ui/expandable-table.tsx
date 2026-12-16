"use client"

import * as React from "react"
import { ChevronDown } from "lucide-react"

import { Button } from "@/components/ui/button"
import { setExpanded } from "@/components/ui/expandable-state"
import { Table, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"

/**
 * Expandable table: a compact, hairline-row table where the collapsed row carries only the ranked columns and a
 * click (anywhere on the row, or the chevron button in the last cell) opens a details panel beneath it.
 *
 *   <ExpandableTable header={<><TableHead>Asset</TableHead>...</>}>
 *     <ExpandableRow id="inv" label="INV-ACME" colSpan={6} cells={<><TableCell>...</TableCell>...</>} details={...} />
 *   </ExpandableTable>
 *
 * Each row renders its own <tbody> (row + details row), which is valid HTML and lets `testId` / `domId` wrap both.
 * Details are mounted only while open.
 */

export type ExpandedState = {
  isOpen: (id: string) => boolean
  setOpen: (id: string, open: boolean) => void
  toggle: (id: string) => void
}

/**
 * Parent-controlled open state. Pass the result as `expanded` to every row of a table.
 * `multiple` defaults to true; `multiple: false` allows a single open row at a time.
 */
export function useExpanded({
  multiple = true,
  initial = [],
}: { multiple?: boolean; initial?: readonly string[] } = {}): ExpandedState {
  const [open, setOpenIds] = React.useState<readonly string[]>(initial)
  const setOpen = React.useCallback(
    (id: string, next: boolean) => setOpenIds((prev) => setExpanded(prev, id, next, multiple)),
    [multiple],
  )
  const toggle = React.useCallback(
    (id: string) => setOpenIds((prev) => setExpanded(prev, id, !prev.includes(id), multiple)),
    [multiple],
  )
  const isOpen = React.useCallback((id: string) => open.includes(id), [open])
  return React.useMemo(() => ({ isOpen, setOpen, toggle }), [isOpen, setOpen, toggle])
}

/**
 * `header` is the consumer's <TableHead> cells (data columns plus the actions column, if any); the sr-only
 * "Details" column for the toggle button is appended automatically. `footer` goes in a <tfoot> (add one extra
 * empty cell or span for the toggle column).
 */
export function ExpandableTable({
  header,
  children,
  footer,
  className,
  ...props
}: {
  header: React.ReactNode
  children: React.ReactNode
  footer?: React.ReactNode
} & Omit<React.ComponentProps<"table">, "children">) {
  return (
    <Table className={className} {...props}>
      <TableHeader>
        <TableRow>
          {header}
          <TableHead className="w-12">
            <span className="sr-only">Details</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      {children}
      {footer}
    </Table>
  )
}

const INTERACTIVE = "a,button,input,select,textarea,label,summary,[role=button],[role=link],[role=checkbox]"

export type ExpandableRowProps = {
  /** Stable id (used by `useExpanded`). */
  id: string
  /** Names the toggle: "Show details for <label>" / "Hide details for <label>". */
  label: string
  /** The row's <TableCell> elements (data columns, in header order), excluding `actions` and the toggle. */
  cells: React.ReactNode
  /** Rendered only while open, inside a padded panel (use DetailsGrid / DetailsSection / DetailsField). */
  details: React.ReactNode
  /** Number of columns the consumer's header declares (data + actions). The toggle column is added for you. */
  colSpan: number
  /** Primary action cell content; always visible. Clicks inside it never toggle the row. */
  actions?: React.ReactNode
  /** Class for the actions <td> (default right-aligned). */
  actionsClassName?: string
  /** Initial open state when uncontrolled. */
  defaultOpen?: boolean
  /** Controlled state shared via `useExpanded`; takes precedence over `defaultOpen`. */
  expanded?: ExpandedState
  /** `data-testid` on the row's <tbody>, so it contains both the row and its details. */
  testId?: string
  /** DOM `id` on the row's <tbody> (anchor / scroll target). */
  domId?: string
  /** Emphasise the row (for example the asset named in the URL). */
  highlighted?: boolean
  className?: string
}

export function ExpandableRow({
  id,
  label,
  cells,
  details,
  colSpan,
  actions,
  actionsClassName,
  defaultOpen = false,
  expanded,
  testId,
  domId,
  highlighted,
  className,
}: ExpandableRowProps) {
  const [localOpen, setLocalOpen] = React.useState(defaultOpen)
  const open = expanded ? expanded.isOpen(id) : localOpen
  const setOpen = (next: boolean) => (expanded ? expanded.setOpen(id, next) : setLocalOpen(next))
  const panelId = React.useId()

  function onRowClick(e: React.MouseEvent<HTMLTableRowElement>) {
    // Links, buttons and form controls keep their own behaviour; so does selecting text to copy it.
    if ((e.target as HTMLElement).closest(INTERACTIVE)) return
    if (typeof window !== "undefined" && window.getSelection()?.toString()) return
    setOpen(!open)
  }

  return (
    <tbody
      id={domId}
      data-testid={testId}
      data-slot="expandable-row"
      data-state={open ? "open" : "closed"}
      className="scroll-mt-20 [&:last-of-type>tr:last-child]:border-b-0"
    >
      <TableRow
        onClick={onRowClick}
        className={cn("cursor-pointer hover:bg-muted/50", highlighted && "bg-info-soft hover:bg-info-soft", className)}
      >
        {cells}
        {actions !== undefined && (
          <TableCell className={cn("text-right", actionsClassName)} onClick={(e) => e.stopPropagation()}>
            {actions}
          </TableCell>
        )}
        <TableCell className="w-12 py-1 pr-2 text-right">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-expanded={open}
            aria-controls={panelId}
            aria-label={`${open ? "Hide" : "Show"} details for ${label}`}
            onClick={(e) => {
              e.stopPropagation()
              setOpen(!open)
            }}
          >
            <ChevronDown
              aria-hidden
              className="transition-transform duration-150 ease-out group-aria-expanded/button:rotate-180 motion-reduce:transition-none"
            />
          </Button>
        </TableCell>
      </TableRow>
      {open && (
        <TableRow className="h-auto hover:bg-transparent">
          <TableCell id={panelId} colSpan={colSpan + 1} className="p-0! whitespace-normal">
            {/* Sticky + viewport-bound so the panel stays in view when the table scrolls sideways on phones. */}
            <div className="sticky left-0 w-[calc(100vw-4rem)] max-w-full p-3 sm:p-4 md:w-full md:max-w-[calc(100vw-6rem)]">
              <div className="animate-in rounded-lg bg-muted/40 p-4 text-sm duration-150 fade-in-0 slide-in-from-top-1 motion-reduce:animate-none">
                {details}
              </div>
            </div>
          </TableCell>
        </TableRow>
      )}
    </tbody>
  )
}

/**
 * Grid of detail sections that responds to the width of the details PANEL, not the viewport (the panel sits in
 * tables of very different widths): 1 column below 42rem, 2 from 42rem, 3 from 64rem. Use `@2xl:` / `@5xl:`
 * (container variants) for col-span overrides on children.
 */
export function DetailsGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="@container">
      <div className={cn("grid grid-cols-1 gap-x-8 gap-y-5 @2xl:grid-cols-2 @5xl:grid-cols-3", className)}>{children}</div>
    </div>
  )
}

/** A titled group inside the details panel. Titles are sentence case 12/500 muted (no uppercase labels). */
export function DetailsSection({
  title,
  children,
  className,
}: {
  title: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <section aria-label={title} className={cn("@container min-w-0 space-y-2", className)}>
      <h4 className="text-xs leading-4 font-medium text-muted-foreground">{title}</h4>
      {children}
    </section>
  )
}

/** <dl> wrapper for DetailsField rows. */
export function DetailsList({ children, className }: { children: React.ReactNode; className?: string }) {
  return <dl className={cn("space-y-1.5", className)}>{children}</dl>
}

/**
 * Label / value row inside a details section. The label's next element sibling is the value. Label sits above the
 * value while its section is narrower than 20rem, beside it from there (container query on the section).
 */
export function DetailsField({
  label,
  children,
  className,
}: {
  label: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("grid grid-cols-1 items-start gap-x-3 gap-y-0.5 @xs:grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)]", className)}>
      <dt className="text-[13px] leading-5 text-muted-foreground">{label}</dt>
      {/* Words wrap normally; only monospace values (hashes, addresses) may break anywhere. */}
      <dd className="min-w-0 text-sm tabular-nums break-words [&_.font-mono]:[overflow-wrap:anywhere] [&_code]:[overflow-wrap:anywhere]">
        {children}
      </dd>
    </div>
  )
}
