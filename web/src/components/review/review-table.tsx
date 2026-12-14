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
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-12">#</TableHead>
            <TableHead>Reference</TableHead>
            <TableHead>Issuer</TableHead>
            <TableHead>Debtor</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead>Due (chain time)</TableHead>
            <TableHead>State</TableHead>
            <TableHead>Debtor response</TableHead>
            <TableHead>Age</TableHead>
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
              <TableRow key={String(app.id)} data-testid={`app-${app.id}`} data-state={selected ? "selected" : undefined} className={cn(selected && "bg-muted/50")}>
                <TableCell className="font-mono text-xs">{String(app.id)}</TableCell>
                <TableCell>
                  <div className="font-medium">{app.workOrderRef}</div>
                  <div className="text-xs text-muted-foreground">rev {app.revision}</div>
                </TableCell>
                <TableCell>
                  <div className="text-sm">{issuerName || "Loading…"}</div>
                  <AddressLabel address={app.issuer} />
                </TableCell>
                <TableCell>
                  <div className="text-sm">{app.debtorName}</div>
                  <AddressLabel address={app.debtor} />
                </TableCell>
                <TableCell className="text-right tabular-nums">${formatUsdc(app.faceAmount)}</TableCell>
                <TableCell className="text-sm">
                  {formatDate(app.dueDate, { time: true })}
                  {isExpirable(app, now) && (
                    <div className="mt-1">
                      <PastDueChip />
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex flex-col items-start gap-1">
                    <AppStateBadge state={app.state} />
                    {app.validator && app.state === "InReview" && (
                      <span className="text-xs text-muted-foreground">
                        by <AddressLabel address={app.validator} />
                      </span>
                    )}
                    {app.state === "InReview" && ctx?.claimerIsValidator === false && <RoleChip label="Claimer not a validator" tone="red" />}
                  </div>
                </TableCell>
                <TableCell>
                  <DebtorStatusBadge status={app.debtorStatus} revision={app.revision} />
                </TableCell>
                <TableCell className="text-sm tabular-nums" title="Since the last (re)submission, chain time">
                  {now === undefined ? "Loading chain time" : formatDuration(now > app.submittedAt ? now - app.submittedAt : 0n)}
                </TableCell>
                <TableCell className="text-right">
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
                    {showClaim && !claimG.ok && <p className="max-w-48 text-right text-xs text-muted-foreground">{claimG.reason}</p>}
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
