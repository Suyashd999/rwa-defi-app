"use client";

import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AddressLabel,
  AppStateBadge,
  DebtorStatusBadge,
  GuardedButton,
  PastDueChip,
  RoleChip,
} from "@/components/onboarding-shared";
import type { TxResult } from "@/hooks/use-tx";
import { formatDate, formatDuration, formatUsdc } from "@/lib/format";
import { isExpirable, type Application } from "@/lib/onboarding";
import { guards, type GuardCtx } from "@/lib/onboarding-guards";
import { cn } from "@/lib/utils";

import { isConflicted } from "./review-logic";

/** Queue / Mine / All rows (spec 6.4). Each row carries data-testid="app-<id>". */
export function ReviewTable({
  apps, ctxById, now, account, selectedId, showClaim, onClaim, isPending,
}: {
  apps: Application[];
  ctxById: Map<bigint, GuardCtx>;
  /** chain time */
  now: bigint | undefined;
  account: string | undefined;
  selectedId: bigint | undefined;
  /** render the inline Claim button (Queue tab) */
  showClaim: boolean;
  onClaim: (id: bigint) => Promise<TxResult | null>;
  isPending: boolean;
}) {
  // With a selection the desk becomes a master-detail split at xl: secondary columns drop out of the narrow queue.
  const narrow = selectedId !== undefined;
  const secondary = narrow ? "xl:hidden" : undefined;
  return (
    <div className="overflow-x-auto rounded-xl border bg-card shadow-xs">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Reference</TableHead>
            <TableHead className={secondary}>Issuer</TableHead>
            <TableHead>Debtor</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead className={secondary}>Due (chain time)</TableHead>
            <TableHead>State</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {apps.map((app) => {
            const ctx = ctxById.get(app.id);
            const conflict = isConflicted(app, account);
            const issuerName = ctx?.issuer?.companyName;
            const claimG = ctx ? guards.claim(app, ctx) : { ok: false as const, reason: "Loading…" };
            const selected = selectedId === app.id;
            return (
              <TableRow key={String(app.id)} data-testid={`app-${app.id}`} data-state={selected ? "selected" : undefined} className={cn(selected && "bg-muted/60")}>
                <TableCell className="align-top">
                  <div className="font-medium">{app.workOrderRef}</div>
                  <div className="text-[13px] text-muted-foreground">
                    <span className="font-mono">#{String(app.id)}</span> · rev {app.revision}
                  </div>
                </TableCell>
                <TableCell className={cn("align-top", secondary)}>
                  <div className="text-sm whitespace-normal">{issuerName || "Loading…"}</div>
                  <AddressLabel address={app.issuer} compact />
                </TableCell>
                <TableCell className="align-top">
                  <div className="text-sm whitespace-normal">{app.debtorName}</div>
                  <AddressLabel address={app.debtor} compact />
                  <div className="mt-1">
                    <DebtorStatusBadge status={app.debtorStatus} revision={app.revision} />
                  </div>
                </TableCell>
                <TableCell className="text-right align-top tabular-nums">{formatUsdc(app.faceAmount)}</TableCell>
                <TableCell className={cn("align-top text-sm", secondary)}>
                  {formatDate(app.dueDate, { time: true })}
                  <div className="text-[13px] text-muted-foreground tabular-nums" title="Since the last (re)submission, chain time">
                    {now === undefined ? "Loading chain time" : `Waiting ${formatDuration(now > app.submittedAt ? now - app.submittedAt : 0n)}`}
                  </div>
                  {isExpirable(app, now) && (
                    <div className="mt-1">
                      <PastDueChip />
                    </div>
                  )}
                </TableCell>
                <TableCell className="align-top">
                  <div className="flex flex-col items-start gap-1">
                    <AppStateBadge state={app.state} />
                    {app.validator && app.state === "InReview" && (
                      <span className="text-[13px] text-muted-foreground">
                        Claimed by <AddressLabel address={app.validator} compact />
                      </span>
                    )}
                    {app.state === "InReview" && ctx?.claimerIsValidator === false && <RoleChip label="Claimer not a validator" tone="red" />}
                  </div>
                </TableCell>
                <TableCell className="text-right align-top">
                  <div className="flex flex-col items-end gap-1">
                    {conflict && <RoleChip label={`You are ${conflict}`} tone="red" />}
                    <div className="flex items-start justify-end gap-2">
                      {showClaim && (
                        <GuardedButton size="sm" guard={claimG} isPending={isPending} onClick={() => void onClaim(app.id)} showReason={false}>
                          Claim
                        </GuardedButton>
                      )}
                      <Link
                        href={`/review?app=${app.id}`}
                        scroll={false}
                        aria-label={`Open application ${app.id}`}
                        className={buttonVariants({ size: "sm", variant: selected ? "secondary" : "outline" })}
                      >
                        {selected ? "Open" : "Review"}
                      </Link>
                    </div>
                    {showClaim && !claimG.ok && <p className="max-w-48 text-right text-[13px] whitespace-normal leading-[18px] text-muted-foreground">{claimG.reason}</p>}
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
