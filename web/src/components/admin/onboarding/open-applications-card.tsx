"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { DetailsField, DetailsGrid, DetailsList, DetailsSection, ExpandableRow, ExpandableTable } from "@/components/ui/expandable-table";
import { TableCell, TableHead } from "@/components/ui/table";
import { AddressLabel, AppStateBadge, ChainCountdown, DebtorStatusBadge, GuardedButton, PastDueChip, ReasonDialog, RoleChip } from "@/components/onboarding-shared";
import { useChainTime } from "@/hooks/use-chain-time";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { formatDate, formatUsdc } from "@/lib/format";
import { APP_STATE_LABELS, OPEN_STATES, isExpirable, issuerLabel, type Application, type AppState } from "@/lib/onboarding";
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
    ...OPEN_STATES.map((s) => ({ id: s as Filter, label: APP_STATE_LABELS[s], count: open.filter((a) => a.state === s).length })),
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
        <p className="text-sm text-muted-foreground">
          No open applications{filter === "all" ? ". Submitted, in-review and approved work orders appear here." : " match this filter."}
        </p>
      ) : (
        <ExpandableTable
          aria-label="Open applications"
          header={
            <>
              <TableHead className="min-w-[14rem]">Application</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Due (chain time)</TableHead>
              <TableHead>State</TableHead>
              <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
            </>
          }
        >
          {rows.map((a) => {
            const ctx = ctxById.get(a.id);
            const loading = { ok: false as const, reason: "Loading…" };
            const pastDue = isExpirable(a, now);
            const claimerBad = a.state === "InReview" && ctx?.claimerIsValidator === false;
            const suspended = isSuspended(a);
            // Rows that need an admin decision now: past due (Expire), a stuck claim (Release), or a suspended issuer.
            const needsAction = pastDue || claimerBad || suspended;
            return (
              <ExpandableRow
                key={`${a.id}-${needsAction}`}
                id={a.id.toString()}
                label={`application #${a.id} ${a.workOrderRef}`}
                colSpan={5}
                testId={`app-${a.id}`}
                defaultOpen={needsAction}
                cells={
                  <>
                    <TableCell className="min-w-[14rem] whitespace-normal">
                      <Link href={`/journey/${a.id}`} className="font-medium hover:underline">
                        #{a.id.toString()} {a.workOrderRef}
                      </Link>
                      <p className="text-[13px] leading-[18px] text-muted-foreground">
                        {issuerLabel(ctx?.issuer, a.issuer)} → {a.debtorName}
                      </p>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatUsdc(a.faceAmount)}</TableCell>
                    <TableCell className="text-[13px] whitespace-normal">
                      {formatDate(a.dueDate)}
                      <span className="block text-muted-foreground"><ChainCountdown target={a.dueDate} /></span>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <AppStateBadge state={a.state} />
                    </TableCell>
                  </>
                }
                actions={
                  <div className="flex flex-wrap items-start justify-end gap-2">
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
                    {pastDue && (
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
                }
                details={
                  <DetailsGrid>
                    <DetailsSection title="Attention">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {pastDue && <PastDueChip />}
                        {suspended && <RoleChip label="Issuer suspended" tone="red" />}
                        {claimerBad && <RoleChip label="Claimer not a validator" tone="red" />}
                        {!needsAction && <span className="text-[13px] text-muted-foreground">Nothing needs an admin decision.</span>}
                      </div>
                    </DetailsSection>
                    <DetailsSection title="Review">
                      <DetailsList>
                        <DetailsField label="Debtor">
                          <DebtorStatusBadge status={a.debtorStatus} revision={a.revision} />
                        </DetailsField>
                        {a.state === "InReview" && (
                          <DetailsField label="Claimed by">
                            <AddressLabel address={a.validator} compact />
                          </DetailsField>
                        )}
                      </DetailsList>
                    </DetailsSection>
                    <DetailsSection title="Due">
                      <DetailsList>
                        <DetailsField label="Exact time">{formatDate(a.dueDate, { time: true })}</DetailsField>
                      </DetailsList>
                    </DetailsSection>
                  </DetailsGrid>
                }
              />
            );
          })}
        </ExpandableTable>
      )}
    </AdminCard>
  );
}
