"use client";

import { useState } from "react";
import Link from "next/link";
import { CircleAlert, MessageSquareWarning } from "lucide-react";

import {
  AddressLabel,
  AppStageBadge,
  AppStateBadge,
  ApplicationHistory,
  ApplicationTimeline,
  ChainCountdown,
  DebtorStatusBadge,
  DocumentLink,
  GuardedButton,
  JourneyStepper,
  PastDueChip,
} from "@/components/onboarding-shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { cn } from "@/lib/utils";

import { ConfirmDialog } from "./confirm-dialog";
import { WorkOrderForm, type WorkOrderPrefill } from "./work-order-form";

/** Terminal states whose document and reference locks were released (spec 2.2). */
const RELEASED: readonly AppState[] = ["Rejected", "Withdrawn", "Cancelled", "Expired"];

export function ApplicationCard({
  app, ctx, detailed, onSubmitAgain,
}: {
  app: Application;
  ctx: GuardCtx;
  /** full timeline, stepper, document verification and history (selected via ?app=) */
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

  return (
    <Card
      id={`app-${app.id}`}
      data-testid={`app-${app.id}`}
      className={cn(detailed && "ring-2 ring-emerald-500/40")}
    >
      <CardHeader className="gap-2">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <span className="font-mono">{app.workOrderRef}</span>
          <span className="text-sm font-normal text-muted-foreground">#{app.id.toString()}</span>
          {stage ? <AppStageBadge stage={stage} /> : <span className="text-xs text-muted-foreground">Loading chain time</span>}
          <AppStateBadge state={app.state} />
          <DebtorStatusBadge status={app.debtorStatus} revision={app.revision} />
          {isExpirable(app, now) && <PastDueChip />}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs text-muted-foreground">Debtor</dt>
            <dd className="flex flex-wrap items-center gap-1">
              <span>{app.debtorName}</span>
              <AddressLabel address={app.debtor} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Face amount</dt>
            <dd className="tabular-nums">{formatUsdc(app.faceAmount)} USDC</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Due date (chain time)</dt>
            <dd>
              {formatDate(app.dueDate, { time: true })} <ChainCountdown target={app.dueDate} className="text-xs text-muted-foreground" />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Revision</dt>
            <dd>{app.revision}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Validator</dt>
            <dd>{app.validator ? <AddressLabel address={app.validator} /> : <span className="text-muted-foreground">Unclaimed</span>}</dd>
          </div>
          {app.token && (
            <div>
              <dt className="text-xs text-muted-foreground">Token</dt>
              <dd className="flex items-center gap-1">
                <span className="font-medium">{tokenSymbolOf(app.id)}</span>
                <AddressLabel address={app.token} showPersona={false} />
              </dd>
            </div>
          )}
        </dl>

        {changeNote && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200" role="note">
            <p className="flex items-center gap-2 font-medium">
              <MessageSquareWarning className="size-4 shrink-0" aria-hidden /> Validation desk requested changes
            </p>
            <p className="mt-1 whitespace-pre-wrap" data-testid="change-request-note">{changeNote}</p>
          </div>
        )}
        {disputeNote && (
          <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300" role="note">
            Debtor disputed revision {app.revision}: {disputeNote}
          </p>
        )}
        {hint && <p className="text-xs text-muted-foreground">Recovery path: {hint}.</p>}

        {RELEASED.includes(app.state) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/40 px-3 py-2 text-sm">
            <div>
              <p>
                {APP_STATE_LABELS[app.state]}
                {app.decidedAt > 0n && <> on {formatDate(app.decidedAt, { time: true })} (chain time)</>}
                {closingNote && <>: {closingNote}</>}
              </p>
              <p className="text-xs text-muted-foreground">
                The document and reference are free again. A new application shows this one in its history to the next
                validator.
              </p>
            </div>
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
          </div>
        )}

        {detailed && (
          <div className="space-y-3">
            <DocumentLink hash={app.documentHash} showVerify label="Work-order document" />
            <JourneyStepper app={app} entries={entries} />
            <ApplicationHistory app={app} />
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {detailed ? "Timeline" : "Latest events"}
            </h4>
            <div className="flex gap-3 text-xs">
              {!detailed && (
                <Link href={`/issuer?app=${app.id}`} className="text-emerald-400 hover:underline" scroll={false}>
                  Details
                </Link>
              )}
              <Link href={`/journey/${app.id}`} className="text-emerald-400 hover:underline">
                View journey
              </Link>
            </div>
          </div>
          {tlError ? (
            <p className="flex items-center gap-1 text-xs text-amber-400" role="status">
              <CircleAlert className="size-3.5" aria-hidden /> Could not load events: {tlError.message}
            </p>
          ) : tlLoading ? (
            <p className="text-xs text-muted-foreground">Loading events…</p>
          ) : (
            <ApplicationTimeline entries={entries} compact={!detailed} />
          )}
        </div>

        <div className="flex flex-wrap items-start gap-3 border-t border-border/60 pt-4">
          {app.state === "ChangesRequested" && (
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
                    <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
                      Requested: {changeNote}
                    </p>
                  )}
                  <WorkOrderForm mode="resubmit" ctx={ctx} app={app} onDone={() => setRespondOpen(false)} />
                </DialogContent>
              </Dialog>
            </>
          )}

          {app.state === "Approved" && (
            <GuardedButton guard={tokenizeGuard} isPending={actions.isPending} onClick={() => void actions.tokenize(app.id)}>
              Tokenize
            </GuardedButton>
          )}

          {OPEN_STATES.includes(app.state) && (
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

          {isExpirable(app, now) && (
            <GuardedButton guard={expireGuard} isPending={actions.isPending} variant="outline" onClick={() => void actions.expire(app.id)}>
              Expire
            </GuardedButton>
          )}

          {app.state === "Tokenized" && (
            <p className="text-xs text-muted-foreground">
              Tokenized as {tokenSymbolOf(app.id)}. Manage listings and redemption under My tokens.
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
