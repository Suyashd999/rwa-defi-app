"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AddressLabel, AppStateBadge, ChainCountdown, DebtorStatusBadge, GuardedButton, PastDueChip, ReasonDialog, RoleChip } from "@/components/onboarding-shared";
import { useChainTime } from "@/hooks/use-chain-time";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { formatDate, formatUsdc } from "@/lib/format";
import { OPEN_STATES, isExpirable, issuerLabel, type Application, type AppState } from "@/lib/onboarding";
import { guards, type BaseGuardCtx, type GuardCtx } from "@/lib/onboarding-guards";

import { AdminCard } from "../admin-ui";
import { FilterChips } from "./shared";

type Filter = "all" | AppState | "suspended";

/**
 * Open applications (spec 6.7 card 4): Submitted, InReview, ChangesRequested, Approved. Cancel (all four), Tokenize
 * (Approved), Release claim (InReview), Expire (past due date, anyone).
 */
export function OpenApplicationsCard({
  base, applications, ctxById,
}: { base: BaseGuardCtx; applications: Application[]; ctxById: Map<bigint, GuardCtx> }) {
  const { now } = useChainTime();
  const actions = useOnboardingActions();
  const [filter, setFilter] = useState<Filter>("all");
  const open = useMemo(() => applications.filter((a) => OPEN_STATES.includes(a.state)), [applications]);
  const isSuspended = (a: Application) => ctxById.get(a.id)?.issuer?.status === "Suspended";
  const options: { id: Filter; label: string; count: number }[] = [
    { id: "all", label: "All open", count: open.length },
    ...OPEN_STATES.map((s) => ({ id: s as Filter, label: s, count: open.filter((a) => a.state === s).length })),
    { id: "suspended", label: "Issuer suspended", count: open.filter(isSuspended).length },
  ];
  const rows = open.filter((a) => (filter === "all" ? true : filter === "suspended" ? isSuspended(a) : a.state === filter));

  return (
    <AdminCard
      id="onboarding-open"
      title="Open applications"
      description="Work orders before tokenization. Cancel abandoned, squatting or no-longer-valid applications; release stuck review claims; tokenize approved ones."
      roles={[{ label: "DEFAULT_ADMIN (AssetOnboarding)", held: base.isOnboardingAdmin }]}
      allowed
    >
      <FilterChips label="Filter open applications" options={options} value={filter} onChange={setFilter} />
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No open applications{filter === "all" ? "" : " match this filter"}.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Application</TableHead>
              <TableHead>State</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Due (chain time)</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((a) => {
              const ctx = ctxById.get(a.id);
              const loading = { ok: false as const, reason: "Loading…" };
              return (
                <TableRow key={a.id.toString()} data-testid={`app-${a.id}`}>
                  <TableCell className="whitespace-normal">
                    <Link href={`/journey/${a.id}`} className="font-medium hover:underline">
                      #{a.id.toString()} {a.workOrderRef}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {issuerLabel(ctx?.issuer, a.issuer)} → {a.debtorName}
                    </p>
                    {isSuspended(a) && <RoleChip label="Issuer suspended" tone="red" className="mt-1" />}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <div className="flex flex-col items-start gap-1">
                      <AppStateBadge state={a.state} />
                      <DebtorStatusBadge status={a.debtorStatus} revision={a.revision} />
                      {a.state === "InReview" && (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          by <AddressLabel address={a.validator} />
                        </span>
                      )}
                      {a.state === "InReview" && ctx?.claimerIsValidator === false && <RoleChip label="Claimer not a validator" tone="red" />}
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatUsdc(a.faceAmount)}</TableCell>
                  <TableCell className="text-xs whitespace-normal">
                    {formatDate(a.dueDate, { time: true })}
                    <span className="block text-muted-foreground"><ChainCountdown target={a.dueDate} /></span>
                    {isExpirable(a, now) && <PastDueChip className="mt-1" />}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <div className="flex flex-wrap items-start gap-2">
                      {a.state === "Approved" && (
                        <GuardedButton guard={ctx ? guards.tokenize(a, ctx) : loading} isPending={actions.isPending} size="sm" onClick={() => void actions.tokenize(a.id)}>
                          Tokenize
                        </GuardedButton>
                      )}
                      {a.state === "InReview" && (
                        <GuardedButton guard={ctx ? guards.release(a, ctx) : loading} isPending={actions.isPending} size="sm" variant="outline" onClick={() => void actions.releaseReview(a.id)}>
                          Release claim
                        </GuardedButton>
                      )}
                      {isExpirable(a, now) && (
                        <GuardedButton guard={ctx ? guards.expire(a, ctx) : loading} isPending={actions.isPending} size="sm" variant="outline" onClick={() => void actions.expire(a.id)}>
                          Expire
                        </GuardedButton>
                      )}
                      <ReasonDialog
                        title={`Cancel #${a.id.toString()} ${a.workOrderRef}`}
                        actionLabel="Cancel application"
                        triggerLabel="Cancel"
                        triggerSize="sm"
                        destructive
                        guard={ctx ? guards.cancel(a, ctx) : loading}
                        isPending={actions.isPending}
                        onSubmit={(reason) => actions.cancel(a.id, reason)}
                        description="Releases the issuer's exposure and the document / reference locks. The reason is public on chain."
                        placeholder="e.g. Debtor entered administration"
                      />
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </AdminCard>
  );
}
