"use client";

import { useState } from "react";
import Link from "next/link";
import { CircleAlert, MessageSquareWarning } from "lucide-react";

import {
  AppStageBadge,
  AppStateBadge,
  ApplicationHistory,
  ApplicationTimeline,
  DebtorStatusBadge,
  DocumentLink,
  GuardedButton,
  JourneyStepper,
} from "@/components/onboarding-shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DetailsField, DetailsGrid, DetailsList, DetailsSection, ExpandableRow } from "@/components/ui/expandable-table";
import { TableCell } from "@/components/ui/table";
import { useApplicationTimeline } from "@/hooks/use-onboarding-events";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { formatDate, formatUsdc } from "@/lib/format";
import {
  APP_STATE_LABELS,
  OPEN_STATES,
  displayStage,
  isExpirable,
  tokenSymbolOf,
  type Application,
  type AppState,
} from "@/lib/onboarding";
import { guards, recoveryHint, type GuardCtx } from "@/lib/onboarding-guards";

import { ConfirmDialog } from "./confirm-dialog";
import { WorkOrderForm, type WorkOrderPrefill } from "./work-order-form";

/** Terminal states whose document and reference locks were released (spec 2.2). */
const RELEASED: readonly AppState[] = ["Rejected", "Withdrawn", "Cancelled", "Expired"];

/** Columns declared by the table header in issuer-workspace.tsx (data + actions; the toggle is added by the row). */
export const APPLICATION_COLUMNS = 5;

/**
 * One application as an expandable table row. Collapsed: work order, face amount, due date, status, primary action.
 * Details: notes, document, journey, timeline, withdraw. Only a row that needs the issuer now (changes requested)
 * and the one selected via ?app= open by default.
 */
export function ApplicationRow({
  app, ctx, detailed, onSubmitAgain,
}: {
  app: Application;
  ctx: GuardCtx;
  /** selected via ?app=: highlighted and opened */
  detailed?: boolean;
  onSubmitAgain: (prefill: WorkOrderPrefill) => void;
}) {
  const actions = useOnboardingActions();
  const { entries, isLoading: tlLoading, error: tlError } = useApplicationTimeline(app.id);
  const [respondOpen, setRespondOpen] = useState(false);

  const now = ctx.now;
  const stage = now !== undefined ? displayStage(app, ctx.token?.status, now) : undefined;
  const lastOf = (kind: string) => [...entries].reverse().find((e) => e.kind === kind);
  const changeNote = app.state === "ChangesRequested" ? lastOf("ChangesRequested")?.note : undefined;
  const disputeNote = app.debtorStatus === "Disputed" ? lastOf("DebtorDisputed")?.note : undefined;
  // Only reject and cancel carry a reason; withdraw and expire do not.
  const closingKind = app.state === "Rejected" ? "ApplicationRejected" : app.state === "Cancelled" ? "ApplicationCancelled" : undefined;
  const closingNote = closingKind ? lastOf(closingKind)?.note : undefined;
  const hint = recoveryHint(app);

  const resubmitGuard = guards.resubmit(app, ctx);
  const withdrawGuard = guards.withdraw(app, ctx);
  const tokenizeGuard = guards.tokenize(app, ctx);
  const expireGuard = guards.expire(app, ctx);

  const showRespond = app.state === "ChangesRequested";
  const showTokenize = app.state === "Approved";
  const showWithdraw = OPEN_STATES.includes(app.state);
  const showExpire = isExpirable(app, now);
  const released = RELEASED.includes(app.state);
  const hasActions = showRespond || showTokenize || showExpire || released;
  const needsAttention = detailed || app.state === "ChangesRequested";

  return (
    <ExpandableRow
      id={app.id.toString()}
      label={`${app.workOrderRef} (#${app.id.toString()})`}
      colSpan={APPLICATION_COLUMNS}
      testId={`app-${app.id}`}
      domId={`app-${app.id}`}
      defaultOpen={needsAttention}
      highlighted={detailed}
      cells={
        <>
          <TableCell className="min-w-[10rem]">
            <span className="block font-mono text-sm leading-5 font-semibold">{app.workOrderRef}</span>
            <span className="flex max-w-[16rem] items-baseline gap-1 text-[13px] leading-[18px] text-muted-foreground">
              <span className="shrink-0">#{app.id.toString()} ·</span>
              <span className="truncate" title={app.debtorName}>{app.debtorName}</span>
            </span>
          </TableCell>
          <TableCell className="text-right font-medium tabular-nums">{formatUsdc(app.faceAmount)}</TableCell>
          <TableCell className="tabular-nums">{formatDate(app.dueDate)}</TableCell>
          <TableCell>
            <div className="flex flex-col items-start gap-1">
              {stage ? <AppStageBadge stage={stage} /> : <span className="text-[13px] text-muted-foreground">Loading chain time</span>}
              {/* Raw on-chain state: the single visible chip is the stage; the state stays in the DOM (test hook, screen readers) and shows only while chain time loads. */}
              <AppStateBadge state={app.state} stage={stage} className={stage ? "sr-only" : undefined} />
              <DebtorStatusBadge
                status={app.debtorStatus}
                revision={app.revision}
                className={OPEN_STATES.includes(app.state) ? undefined : "sr-only"}
              />
            </div>
          </TableCell>
        </>
      }
      actionsClassName="min-w-[10rem] max-w-[16rem] whitespace-normal"
      actions={
        hasActions ? (
          <div className="flex flex-col items-end gap-2">
            {showRespond && (
              <>
                <GuardedButton guard={resubmitGuard} isPending={actions.isPending} onClick={() => setRespondOpen(true)}>
                  Respond to changes
                </GuardedButton>
                <Dialog open={respondOpen} onOpenChange={setRespondOpen}>
                  <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                    <DialogHeader>
                      <DialogTitle>
                        Respond to changes: {app.workOrderRef} (#{app.id.toString()})
                      </DialogTitle>
                      <DialogDescription>
                        Edit the terms, optionally replace the document, explain what changed, then resubmit. The
                        debtor must confirm the new revision before the validation desk can approve.
                      </DialogDescription>
                    </DialogHeader>
                    {changeNote && (
                      <p className="rounded-lg border border-caution-border bg-caution-soft px-3 py-2 text-sm text-caution">
                        Requested: {changeNote}
                      </p>
                    )}
                    <WorkOrderForm mode="resubmit" ctx={ctx} app={app} onDone={() => setRespondOpen(false)} />
                  </DialogContent>
                </Dialog>
              </>
            )}

            {showTokenize && (
              <GuardedButton guard={tokenizeGuard} isPending={actions.isPending} onClick={() => void actions.tokenize(app.id)}>
                Tokenize
              </GuardedButton>
            )}

            {showExpire && (
              <GuardedButton guard={expireGuard} isPending={actions.isPending} variant="outline" onClick={() => void actions.expire(app.id)}>
                Expire
              </GuardedButton>
            )}

            {released && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  onSubmitAgain({
                    debtor: app.debtor,
                    debtorName: app.debtorName,
                    workOrderRef: app.workOrderRef,
                    faceAmount: app.faceAmount,
                    documentHash: app.documentHash,
                  })
                }
              >
                Submit again
              </Button>
            )}
          </div>
        ) : undefined
      }
      details={
        <div className="space-y-5">
          {(changeNote || disputeNote || hint || released) && (
            <div className="space-y-2">
              {changeNote && (
                <div className="rounded-lg border border-caution-border bg-caution-soft px-3 py-2 text-sm text-caution" role="note">
                  <p className="flex items-center gap-2 font-medium">
                    <MessageSquareWarning className="size-4 shrink-0" aria-hidden /> Validation desk requested changes
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-foreground" data-testid="change-request-note">{changeNote}</p>
                </div>
              )}
              {disputeNote && (
                <p className="rounded-lg border border-negative-border bg-negative-soft px-3 py-2 text-sm text-negative" role="note">
                  Debtor disputed revision {app.revision}: {disputeNote}
                </p>
              )}
              {hint && <p className="max-w-[70ch] text-[13px] text-muted-foreground">Recovery path: {hint}.</p>}
              {released && (
                <p className="text-sm">
                  {APP_STATE_LABELS[app.state]}
                  {app.decidedAt > 0n && <> on {formatDate(app.decidedAt, { time: true })} (chain time)</>}
                  {closingNote && <>: {closingNote}</>}
                </p>
              )}
            </div>
          )}

          <DetailsGrid>
            <DetailsSection title="Work order">
              <DetailsList>
                <DetailsField label="Reference"><span className="font-mono">{app.workOrderRef}</span></DetailsField>
                <DetailsField label="Application">#{app.id.toString()} (revision {app.revision})</DetailsField>
                <DetailsField label="Debtor">{app.debtorName}</DetailsField>
                {app.token && <DetailsField label="Token">{tokenSymbolOf(app.id)}</DetailsField>}
                <DetailsField label="Due">{formatDate(app.dueDate, { time: true })}</DetailsField>
              </DetailsList>
              <DocumentLink hash={app.documentHash} showVerify label="Work-order document" />
              {app.state === "Tokenized" && (
                <p className="text-[13px] text-muted-foreground">
                  Tokenized as {tokenSymbolOf(app.id)}. Manage listings and redemption under My tokens.
                </p>
              )}
            </DetailsSection>
            <DetailsSection title="Journey">
              <JourneyStepper app={app} entries={entries} />
              <ApplicationHistory app={app} />
            </DetailsSection>
            <DetailsSection title="Timeline">
              {tlError ? (
                <p className="flex items-center gap-1 text-[13px] text-caution" role="status">
                  <CircleAlert className="size-3.5" aria-hidden /> Could not load events: {tlError.message}
                </p>
              ) : tlLoading ? (
                <p className="text-[13px] text-muted-foreground">Loading events…</p>
              ) : (
                <ApplicationTimeline entries={entries} />
              )}
            </DetailsSection>
          </DetailsGrid>

          <div className="flex flex-wrap items-start gap-x-4 gap-y-2 border-t pt-4 text-[13px]">
            {showWithdraw && (
              <ConfirmDialog
                title={`Withdraw ${app.workOrderRef}?`}
                description="The application closes for good, your exposure is released and the document and reference become free again. A new submission will show this one in its history."
                triggerLabel="Withdraw"
                actionLabel="Withdraw application"
                guard={withdrawGuard}
                isPending={actions.isPending}
                destructive
                onConfirm={() => actions.withdraw(app.id)}
              />
            )}
            <Link href={`/journey/${app.id}`} className="py-1.5 text-primary hover:underline">
              View journey
            </Link>
          </div>
        </div>
      }
    />
  );
}
