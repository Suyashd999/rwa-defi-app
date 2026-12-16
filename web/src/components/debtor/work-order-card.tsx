"use client";

import Link from "next/link";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";

import {
  AddressLabel, AppStageBadge, AppStateBadge, ApplicationTimeline, ChainCountdown, DebtorStatusBadge, DocumentLink,
  GuardedButton, PastDueChip, ReasonDialog,
} from "@/components/onboarding-shared";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DetailsField, DetailsGrid, DetailsList, DetailsSection, ExpandableRow,
} from "@/components/ui/expandable-table";
import { TableCell, TableRow } from "@/components/ui/table";
import { useApplicationTimeline, useDisputeReason } from "@/hooks/use-onboarding-events";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { formatDate, formatUsdc, shortHash } from "@/lib/format";
import { displayStage, isExpirable, tokenSymbolOf, type Application } from "@/lib/onboarding";
import { guards, recoveryHint, type GuardCtx } from "@/lib/onboarding-guards";
import { cn } from "@/lib/utils";

import { ConfirmDialog } from "./confirm-dialog";
import { debtorStatusNote, type StatusNote } from "./logic";
import { PayDialog } from "./pay-dialog";

/** Columns of the collapsed row: work order, issuer, amount, due, status, then the actions cell. */
export const WORK_ORDER_COLUMNS = 6;

const NOTE_STYLE: Record<StatusNote["tone"], { cls: string; Icon: typeof Info }> = {
  info: { cls: "border-transparent bg-muted text-foreground", Icon: Info },
  good: { cls: "border-positive-border bg-positive-soft text-positive", Icon: CircleCheck },
  warn: { cls: "border-caution-border bg-caution-soft text-caution", Icon: TriangleAlert },
  bad: { cls: "border-negative-border bg-negative-soft text-negative", Icon: CircleAlert },
};

/** Placeholder while the row's guard context loads (keeps the table's <tbody> structure valid). */
export function WorkOrderRowSkeleton() {
  return (
    <tbody>
      <TableRow>
        <TableCell colSpan={WORK_ORDER_COLUMNS + 1}>
          <Skeleton className="h-6 w-full" />
        </TableCell>
      </TableRow>
    </tbody>
  );
}

/**
 * One work order that names the connected wallet as debtor (spec 6.5), as a row of the group's ExpandableTable.
 * Collapsed: ref, issuer, amount, due, one status chip and the primary action(s). Opened: terms, document,
 * revision history, notes and timeline. Rows start closed; only the focused (`?app=`) row starts open.
 */
export function WorkOrderRow({
  app, ctx, highlighted, onChanged,
}: {
  app: Application;
  ctx: GuardCtx;
  highlighted?: boolean;
  onChanged: () => void;
}) {
  const actions = useOnboardingActions();
  const { entries, refetch: refetchTimeline } = useApplicationTimeline(app.id);
  const disputeReason = useDisputeReason(app);

  const now = ctx.now;
  const stage = now !== undefined ? displayStage(app, ctx.token?.status, now) : undefined;
  const note = debtorStatusNote(app, ctx.token, now);
  const hint = recoveryHint(app);
  const issuerName = ctx.issuer?.companyName ?? "";
  const resubmitNote = [...entries].reverse().find((e) => e.kind === "ApplicationResubmitted" && e.note)?.note;

  const confirmGuard = guards.confirm(app, ctx);
  const disputeGuard = guards.dispute(app, ctx);
  const payGuard = guards.pay(app, ctx);
  const reconcileGuard = guards.reconcile(app, ctx);

  const openForResponse = app.state === "Submitted" || app.state === "InReview";
  const showPay = app.state === "Tokenized" && ctx.token?.status !== 3;
  const showReconcile = app.state === "Tokenized" && ctx.token?.status === 3;

  const rowId = app.id.toString();

  const done = () => {
    onChanged();
    refetchTimeline();
  };

  const NoteIcon = note ? NOTE_STYLE[note.tone].Icon : Info;
  // One status chip in the row: the debtor's own response while the order is open, the display stage afterwards.
  const chipIsDebtorStatus = openForResponse;

  return (
    <ExpandableRow
      id={rowId}
      label={`work order ${app.workOrderRef}`}
      colSpan={WORK_ORDER_COLUMNS}
      defaultOpen={!!highlighted}
      testId={`app-${rowId}`}
      domId={`app-${rowId}`}
      highlighted={highlighted}
      actionsClassName="min-w-60 whitespace-normal"
      cells={
        <>
          <TableCell>
            <span className="block font-mono text-sm leading-5 font-semibold">{app.workOrderRef}</span>
            <span className="block text-[13px] leading-[18px] text-muted-foreground">#{rowId}</span>
          </TableCell>
          <TableCell className="font-medium">{issuerName || "Issuer"}</TableCell>
          <TableCell className="text-right font-semibold tabular-nums">{formatUsdc(app.faceAmount)}</TableCell>
          <TableCell className="tabular-nums">
            {formatDate(app.dueDate, { time: true })}
            <ChainCountdown target={app.dueDate} className="block text-[13px] leading-[18px] text-muted-foreground" />
          </TableCell>
          <TableCell>
            {chipIsDebtorStatus ? (
              <DebtorStatusBadge status={app.debtorStatus} revision={app.revision} />
            ) : stage ? (
              <AppStageBadge stage={stage} />
            ) : (
              <AppStateBadge state={app.state} />
            )}
          </TableCell>
        </>
      }
      actions={
        openForResponse || showPay || showReconcile ? (
          <div className="flex flex-nowrap items-start justify-end gap-2">
            {openForResponse && (
              <>
                <ConfirmDialog app={app} issuerName={issuerName} guard={confirmGuard} onDone={done} />
                <ReasonDialog
                  title={`Dispute work order ${app.workOrderRef}`}
                  actionLabel="Dispute work order"
                  triggerLabel="Dispute"
                  destructive
                  guard={disputeGuard}
                  isPending={actions.isPending}
                  fieldLabel="Why do you dispute it?"
                  placeholder="e.g. We never ordered these items"
                  description="Disputing blocks approval of this revision. The issuer can resubmit corrected terms, and you respond again."
                  onSubmit={async (reason) => {
                    const res = await actions.disputeOrder(app.id, reason);
                    if (res) done();
                    return res;
                  }}
                />
              </>
            )}
            {showPay && <PayDialog app={app} guard={payGuard} usdcBalance={ctx.usdcBalance} onDone={done} />}
            {showReconcile && (
              <GuardedButton
                guard={reconcileGuard}
                isPending={actions.isPending}
                variant="outline"
                onClick={() => {
                  void actions.reconcileSettled(app.id).then((res) => {
                    if (res) done();
                  });
                }}
              >
                Reconcile settlement
              </GuardedButton>
            )}
          </div>
        ) : undefined
      }
      details={
        <div className="space-y-5">
          {note && (
            <p className={cn("flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm", NOTE_STYLE[note.tone].cls)} role="status">
              <NoteIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
              {note.text}
            </p>
          )}

          <DetailsGrid>
            <DetailsSection title="Terms">
              <DetailsList>
                <DetailsField label="Amount owed">
                  <span className="font-semibold">{formatUsdc(app.faceAmount)}</span>
                </DetailsField>
                <DetailsField label="Due date (chain time)">
                  {formatDate(app.dueDate, { time: true })}
                </DetailsField>
                <DetailsField label="Named debtor">{app.debtorName}</DetailsField>
                <DetailsField label="Terms hash">
                  <code className="font-mono text-xs" title={app.termsHash}>{shortHash(app.termsHash, 8)}</code>
                </DetailsField>
              </DetailsList>
            </DetailsSection>

            <DetailsSection title="Issuer and document">
              <DetailsList>
                <DetailsField label="Issuer (owed to)">
                  <span className="flex flex-wrap items-center gap-x-2">
                    <span className="font-medium">{issuerName || "Issuer"}</span>
                    <AddressLabel address={app.issuer} />
                  </span>
                </DetailsField>
                <DetailsField label="Work-order document">
                  <DocumentLink hash={app.documentHash} showVerify />
                </DetailsField>
                {app.token && (
                  <DetailsField label="Token">
                    <Link href={`/market?asset=${app.token}`} className="text-primary hover:underline">
                      {tokenSymbolOf(app.id)} on the Market
                    </Link>
                    {app.tokenizedAt > 0n && (
                      <span className="mt-0.5 block text-[13px] text-muted-foreground">
                        tokenized {formatDate(app.tokenizedAt, { time: true })}
                      </span>
                    )}
                  </DetailsField>
                )}
              </DetailsList>
            </DetailsSection>

            <DetailsSection title="Revision and status">
              <DetailsList>
                <DetailsField label="Revision">{app.revision}</DetailsField>
                {!chipIsDebtorStatus && (
                  <DetailsField label="Your response">
                    <DebtorStatusBadge status={app.debtorStatus} revision={app.revision} />
                  </DetailsField>
                )}
                <DetailsField label="On-chain state">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <AppStateBadge state={app.state} stage={stage} />
                    {isExpirable(app, now) && <PastDueChip />}
                  </span>
                </DetailsField>
              </DetailsList>
            </DetailsSection>
          </DetailsGrid>

          {(resubmitNote || (app.debtorStatus === "Disputed" && disputeReason) || hint) && (
            <DetailsSection title="Notes">
              {resubmitNote && (
                <div className="rounded-lg bg-muted px-3 py-2.5 text-sm">
                  <p className="text-xs leading-4 font-medium text-muted-foreground">
                    Issuer&apos;s note on revision {app.revision}
                  </p>
                  <p className="mt-1">{resubmitNote}</p>
                </div>
              )}
              {app.debtorStatus === "Disputed" && disputeReason && (
                <p className="text-sm text-caution">
                  You disputed revision {app.revision}: &ldquo;{disputeReason}&rdquo;
                </p>
              )}
              {hint && (
                <p className="max-w-[70ch] text-[13px] leading-[18px] text-muted-foreground">
                  Responded by mistake? Ask the validation desk to request changes; the issuer resubmits and you can
                  respond again.
                </p>
              )}
            </DetailsSection>
          )}

          {entries.length > 0 && (
            <DetailsSection title="Latest events">
              <ApplicationTimeline entries={entries} compact />
            </DetailsSection>
          )}

          <Link href={`/journey/${rowId}`} className="inline-block text-sm text-primary hover:underline">
            Open journey
          </Link>
        </div>
      }
    />
  );
}
