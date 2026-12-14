"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";

import {
  AddressLabel, AppStageBadge, AppStateBadge, ApplicationTimeline, ChainCountdown, DebtorStatusBadge, DocumentLink,
  GuardedButton, PastDueChip, ReasonDialog,
} from "@/components/onboarding-shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useApplicationTimeline, useDisputeReason } from "@/hooks/use-onboarding-events";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { formatDate, formatUsdc } from "@/lib/format";
import { displayStage, isExpirable, tokenSymbolOf, type Application } from "@/lib/onboarding";
import { guards, recoveryHint, type GuardCtx } from "@/lib/onboarding-guards";
import { cn } from "@/lib/utils";

import { ConfirmDialog } from "./confirm-dialog";
import { debtorStatusNote, type StatusNote } from "./logic";
import { PayDialog } from "./pay-dialog";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium tabular-nums">{children}</dd>
    </div>
  );
}

const NOTE_STYLE: Record<StatusNote["tone"], { cls: string; Icon: typeof Info }> = {
  info: { cls: "border-border bg-muted/40 text-muted-foreground", Icon: Info },
  good: { cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300", Icon: CircleCheck },
  warn: { cls: "border-amber-500/30 bg-amber-500/10 text-amber-300", Icon: TriangleAlert },
  bad: { cls: "border-red-500/30 bg-red-500/10 text-red-300", Icon: CircleAlert },
};

/** One work order that names the connected wallet as debtor (spec 6.5). */
export function WorkOrderCard({
  app, ctx, highlighted, onChanged,
}: { app: Application; ctx: GuardCtx; highlighted?: boolean; onChanged: () => void }) {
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

  const done = () => {
    onChanged();
    refetchTimeline();
  };

  const NoteIcon = note ? NOTE_STYLE[note.tone].Icon : Info;

  return (
    <Card
      id={`app-${app.id.toString()}`}
      data-testid={`app-${app.id.toString()}`}
      className={cn(highlighted && "ring-2 ring-emerald-500/60")}
    >
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <span className="text-lg">{app.workOrderRef}</span>
          <span className="font-normal text-muted-foreground">#{app.id.toString()}</span>
          <span className="ml-auto flex flex-wrap items-center gap-1.5">
            {stage && <AppStageBadge stage={stage} />}
            <AppStateBadge state={app.state} className="sr-only" />
            <DebtorStatusBadge status={app.debtorStatus} revision={app.revision} />
            {isExpirable(app, now) && <PastDueChip />}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
          <Field label="Amount owed">{formatUsdc(app.faceAmount)}</Field>
          <Field label="Due date (chain time)">
            <span className="block">{formatDate(app.dueDate, { time: true })}</span>
            <ChainCountdown target={app.dueDate} className="block text-xs font-normal text-muted-foreground" />
          </Field>
          <Field label="Revision">{app.revision}</Field>
          <div className="col-span-2 min-w-0 sm:col-span-3">
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">Issuer (owed to)</dt>
            <dd className="mt-0.5 flex flex-wrap items-center gap-2">
              <span className="font-medium">{issuerName || "Issuer"}</span>
              <AddressLabel address={app.issuer} />
            </dd>
          </div>
          <div className="col-span-2 min-w-0 sm:col-span-3">
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">Named debtor</dt>
            <dd className="mt-0.5 font-medium">{app.debtorName}</dd>
          </div>
          <div className="col-span-2 min-w-0 sm:col-span-3">
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">Work-order document</dt>
            <dd className="mt-0.5">
              <DocumentLink hash={app.documentHash} showVerify />
            </dd>
          </div>
          {app.token && (
            <div className="col-span-2 min-w-0 sm:col-span-3">
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Token</dt>
              <dd className="mt-0.5 text-sm">
                <Link href={`/market?asset=${app.token}`} className="text-emerald-400 hover:underline">
                  {tokenSymbolOf(app.id)} on the Market
                </Link>
                {app.tokenizedAt > 0n && (
                  <span className="ml-2 text-xs text-muted-foreground">tokenized {formatDate(app.tokenizedAt, { time: true })}</span>
                )}
              </dd>
            </div>
          )}
        </dl>

        {resubmitNote && (
          <p className="rounded-lg border border-border p-3 text-sm">
            <span className="block text-xs uppercase tracking-wide text-muted-foreground">
              Issuer&apos;s note on revision {app.revision}
            </span>
            {resubmitNote}
          </p>
        )}

        {app.debtorStatus === "Disputed" && disputeReason && (
          <p className="text-sm text-amber-300">
            You disputed revision {app.revision}: &ldquo;{disputeReason}&rdquo;
          </p>
        )}

        {note && (
          <p className={cn("flex items-start gap-2 rounded-lg border p-3 text-sm", NOTE_STYLE[note.tone].cls)} role="status">
            <NoteIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
            {note.text}
          </p>
        )}

        {hint && (
          <p className="text-xs text-muted-foreground">
            Responded by mistake? Ask the validation desk to request changes; the issuer resubmits and you can respond
            again.
          </p>
        )}

        <div className="flex flex-wrap items-start gap-3">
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
          <Link href={`/journey/${app.id.toString()}`} className="self-center text-sm text-emerald-400 hover:underline">
            Open journey
          </Link>
        </div>

        {entries.length > 0 && (
          <div className="space-y-1">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Latest events</p>
            <ApplicationTimeline entries={entries} compact />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
