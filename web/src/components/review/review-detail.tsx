"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { ShieldAlert, TriangleAlert, X } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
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
  IssuerStatusBadge,
  KycSourceBadge,
  PastDueChip,
  ReasonDialog,
  RoleChip,
} from "@/components/onboarding-shared";
import { useDeployment } from "@/hooks/use-deployment";
import { useApplication, useGuardCtx, useKycSource } from "@/hooks/use-onboarding";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { useApplicationTimeline, useDisputeReason, type TimelineEntry } from "@/hooks/use-onboarding-events";
import { explorerTxUrl } from "@/lib/explorer";
import { formatBps, formatDate, formatUsdc, shortHash } from "@/lib/format";
import {
  APP_STATES,
  APP_STATE_LABELS,
  DEFAULT_RISK_PARAMS,
  displayStage,
  isExpirable,
  type Application,
  type RiskParams,
} from "@/lib/onboarding";
import { guards, MSG, type GuardCtx, type GuardResult } from "@/lib/onboarding-guards";

import { ApproveDialog } from "./approve-dialog";
import { countByState, isConflicted, roleBeforeState } from "./review-logic";
import { inputsFromParams, parseRiskInputs, type RiskInputs } from "./risk-form-math";
import { RiskParamsForm } from "./risk-params-form";

/** `/review?app=<id>` detail panel (spec 6.4). `allApps` gives the issuer's past applications without another read. */
export function ReviewDetail({ id, allApps, now }: { id: bigint; allApps: Application[]; now: bigint | undefined }) {
  const { application: app, isLoading, error } = useApplication(id);

  if (isLoading && !app) return <Skeleton className="h-96 w-full" />;
  if (!app) {
    return (
      <Card>
        <CardContent className="flex items-center justify-between gap-3 py-6">
          <p className="text-sm text-muted-foreground">
            {error ? MSG.noApp : "Loading application…"} (#{String(id)})
          </p>
          <CloseLink />
        </CardContent>
      </Card>
    );
  }
  return <DetailBody key={String(app.id)} app={app} allApps={allApps} now={now} />;
}

function CloseLink() {
  return (
    <Link href="/review" scroll={false} aria-label="Close application detail" className={buttonVariants({ size: "sm", variant: "ghost" })}>
      <X aria-hidden /> Close
    </Link>
  );
}

function DetailBody({ app, allApps, now }: { app: Application; allApps: Application[]; now: bigint | undefined }) {
  const baseCtx = useGuardCtx(app);
  const disputeReason = useDisputeReason(app);
  const ctx: GuardCtx = useMemo(() => ({ ...baseCtx, disputeReason }), [baseCtx, disputeReason]);
  const actions = useOnboardingActions();
  const { entries, isLoading: tlLoading, error: tlError } = useApplicationTimeline(app.id);

  const [inputs, setInputs] = useState<RiskInputs>(() => inputsFromParams(DEFAULT_RISK_PARAMS));
  const parsed = useMemo(() => parseRiskInputs(inputs), [inputs]);

  const conflict = isConflicted(app, ctx.account);
  const mineButRevoked = app.state === "InReview" && !!app.validator && !!ctx.account
    && app.validator.toLowerCase() === ctx.account.toLowerCase() && !ctx.isValidator && !ctx.loading;

  const claimG = guards.claim(app, ctx);
  const releaseG = guards.release(app, ctx);
  const requestG = roleBeforeState(guards.requestChanges(app, ctx), app, ctx);
  const rejectG = roleBeforeState(guards.reject(app, ctx), app, ctx);
  const cancelG = guards.cancel(app, ctx);
  const approveBase = roleBeforeState(guards.approve(app, { ...ctx, riskParams: parsed.params }), app, ctx);
  const approveG: GuardResult = !approveBase.ok
    ? approveBase
    : parsed.firstError
      ? { ok: false, reason: `Risk parameters: ${parsed.firstError}` }
      : approveBase;
  const validParams: RiskParams | undefined = parsed.firstError ? undefined : parsed.params;

  const stage = now !== undefined ? displayStage(app, ctx.token?.status, now) : undefined;
  const reviewable = app.state === "Submitted" || app.state === "InReview";

  const claimStatus = app.state === "Submitted" ? (
    "Not claimed yet."
  ) : app.state === "InReview" ? (
    "Claimed and in review."
  ) : (
    "Not in the review queue."
  );

  return (
    <Card data-testid={`review-detail-${app.id}`}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-lg leading-7">
          <span>
            #{String(app.id)} · {app.workOrderRef}
          </span>
          <AppStateBadge state={app.state} />
          {stage && stage !== APP_STATE_LABELS[app.state] && <AppStageBadge stage={stage} />}
          {isExpirable(app, now) && <PastDueChip />}
          {app.state === "InReview" && ctx.claimerIsValidator === false && <RoleChip label="Claimer not a validator" tone="red" />}
        </CardTitle>
        <CardDescription>
          {formatUsdc(app.faceAmount)} owed by {app.debtorName} to {ctx.issuer?.companyName || "the issuer"}, revision {app.revision}
          {app.validator && app.state === "InReview" ? (
            <>
              , claimed by <AddressLabel address={app.validator} />
            </>
          ) : null}
        </CardDescription>
        <CardAction className="flex items-center gap-1">
          <Link href={`/journey/${app.id}`} className={buttonVariants({ size: "sm", variant: "outline" })}>
            View journey
          </Link>
          <CloseLink />
        </CardAction>
      </CardHeader>

      <CardContent className="grid gap-6">
        {conflict && (
          <Alert variant="destructive" data-testid="conflict-alert">
            <ShieldAlert />
            <AlertTitle>Conflict of interest: you are {conflict} on this work order</AlertTitle>
            <AlertDescription>
              A validator can never claim or approve an application where it is the issuer or the debtor (C30, enforced on chain). Leave it to
              another member of the validation desk.
            </AlertDescription>
          </Alert>
        )}
        {mineButRevoked && (
          <Alert variant="destructive">
            <ShieldAlert />
            <AlertTitle>Your VALIDATOR_ROLE was revoked or renounced</AlertTitle>
            <AlertDescription>{MSG.revokedValidator}</AlertDescription>
          </Alert>
        )}
        {ctx.paused && (
          <Alert variant="caution">
            <TriangleAlert />
            <AlertTitle>{MSG.paused}</AlertTitle>
            <AlertDescription>Claim, request changes, approve and reject are blocked. Release and cancel still work.</AlertDescription>
          </Alert>
        )}

        <div role="group" aria-label="Claim" className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 rounded-lg bg-muted p-3">
          <p className="py-1.5 text-sm text-muted-foreground">{claimStatus}</p>
          <div className="flex flex-wrap items-start gap-3">
            <GuardedButton guard={claimG} isPending={actions.isPending} onClick={() => void actions.claimReview(app.id)}>
              Claim
            </GuardedButton>
            {(ctx.isOnboardingAdmin || (app.state === "InReview" && app.validator?.toLowerCase() === ctx.account?.toLowerCase())) && (
              <GuardedButton guard={releaseG} variant="outline" isPending={actions.isPending} onClick={() => void actions.releaseReview(app.id)}>
                Release claim
              </GuardedButton>
            )}
            {ctx.isOnboardingAdmin && (
              <ReasonDialog
                title={`Cancel #${app.id}`}
                actionLabel="Cancel application"
                triggerLabel="Cancel"
                destructive
                placeholder="e.g. Debtor entered administration"
                description="Platform admin: closes the application, clears any claim and releases the document, reference and exposure."
                guard={cancelG}
                isPending={actions.isPending}
                onSubmit={(reason) => actions.cancel(app.id, reason)}
              />
            )}
          </div>
        </div>

        <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
          <WorkOrderSection app={app} />
          <DebtorSection app={app} ctx={ctx} entries={entries} />
          <IssuerSection app={app} ctx={ctx} allApps={allApps} />
          <Section title="History for this document and reference">
            <ApplicationHistory app={app} />
          </Section>
        </div>

        <div className="border-t border-border pt-6">
          {reviewable ? (
            <RiskParamsForm
              inputs={inputs}
              onChange={setInputs}
              parsed={parsed}
              faceAmount={app.faceAmount}
              dueDate={app.dueDate}
              now={now}
            />
          ) : app.risk ? (
            <ApprovedParams app={app} />
          ) : (
            <p className="text-[13px] leading-[18px] text-muted-foreground">No risk parameters are set while the application is {APP_STATE_LABELS[app.state]}.</p>
          )}
        </div>

        <div role="group" aria-label="Review decision" className="grid gap-3 border-t border-border pt-6">
          <h3 className="text-base leading-6 font-semibold">Decision</h3>
          <div className="flex flex-wrap items-start gap-x-3 gap-y-4">
            <div className="w-full sm:w-auto sm:max-w-64">
              <ApproveDialog
                app={app}
                ctx={ctx}
                params={validParams}
                openGuard={approveG}
                isPending={actions.isPending}
                onApprove={(p, note) => actions.approve(app.id, p, note)}
              />
            </div>
            <div className="w-full sm:w-auto sm:max-w-64">
              <ReasonDialog
                title={`Request changes on #${app.id}`}
                actionLabel="Request changes"
                fieldLabel="What should the issuer change?"
                placeholder="e.g. Amount does not match the signed PO; please attach page 2"
                description="The application returns to the issuer; a resubmission creates a new revision and the debtor must confirm again."
                guard={requestG}
                isPending={actions.isPending}
                onSubmit={(note) => actions.requestChanges(app.id, note)}
              />
            </div>
            <div className="w-full sm:ml-auto sm:w-auto sm:max-w-64">
              <ReasonDialog
                title={`Reject #${app.id}`}
                actionLabel="Reject application"
                triggerLabel="Reject"
                destructive
                placeholder="e.g. Debtor signature missing"
                description="Rejection is final for this application. The document and reference are released; any new application that reuses them shows this outcome to the next validator."
                guard={rejectG}
                isPending={actions.isPending}
                onSubmit={(reason) => actions.reject(app.id, reason)}
              />
            </div>
          </div>
        </div>

        <div className="border-t border-border pt-6">
          <Section title="Timeline">
            {tlError ? (
              <p className="text-sm text-negative">Could not load events: {tlError.message.split("\n")[0]}</p>
            ) : tlLoading && entries.length === 0 ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              <ApplicationTimeline entries={entries} />
            )}
          </Section>
        </div>
      </CardContent>
    </Card>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid content-start gap-2">
      <h3 className="text-sm leading-5 font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-1.5 text-sm">
      <dt className="text-[13px] text-muted-foreground">{k}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

function WorkOrderSection({ app }: { app: Application }) {
  return (
    <Section title="Work order">
      <dl className="grid divide-y divide-border">
        <Row k="Reference">{app.workOrderRef}</Row>
        <Row k="Face amount">{formatUsdc(app.faceAmount)}</Row>
        <Row k="Due date (chain time)">
          <ChainCountdown target={app.dueDate} showDate />
        </Row>
        <Row k="Last (re)submitted">{formatDate(app.submittedAt, { time: true })}</Row>
        <Row k="Revision">{app.revision}</Row>
        <Row k="Document">
          <DocumentLink hash={app.documentHash} showVerify label="Open work-order document" />
        </Row>
        <Row k="Full sha256">
          <code className="break-all font-mono text-xs">{app.documentHash}</code>
        </Row>
      </dl>
    </Section>
  );
}

function DebtorSection({ app, ctx, entries }: { app: Application; ctx: GuardCtx; entries: TimelineEntry[] }) {
  const { chainId } = useDeployment();
  const kyc = useKycSource(app.debtor);
  const confirmEntry = [...entries].reverse().find((e) => e.kind === "DebtorConfirmed");
  const termsCurrent = app.debtorTermsHash.toLowerCase() === app.termsHash.toLowerCase();
  const url = confirmEntry ? explorerTxUrl(chainId, confirmEntry.txHash) : undefined;
  const kycExpiredSinceConfirm = app.debtorStatus === "Confirmed" && ctx.debtorVerified === false;

  return (
    <Section title="Debtor">
      <dl className="grid divide-y divide-border">
        <Row k="Company">{app.debtorName}</Row>
        <Row k="Wallet">
          <AddressLabel address={app.debtor} />
        </Row>
        <Row k="Confirmation">
          <span className="inline-flex flex-wrap items-center justify-end gap-2">
            <DebtorStatusBadge status={app.debtorStatus} revision={app.revision} />
            {app.debtorStatus === "Confirmed" && confirmEntry && (
              url ? (
                <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline">
                  tx {shortHash(confirmEntry.txHash)}
                </a>
              ) : (
                <code className="font-mono text-xs" title={confirmEntry.txHash}>tx {shortHash(confirmEntry.txHash)}</code>
              )
            )}
          </span>
        </Row>
        {app.debtorStatus === "Confirmed" && !termsCurrent && (
          <p className="py-1.5 text-[13px] leading-[18px] text-caution">The confirmed terms hash differs from the current terms; approval would revert.</p>
        )}
        {app.debtorStatus === "Disputed" && (
          <Row k="Dispute reason">
            <span className="text-negative">{ctx.disputeReason === undefined ? "Loading…" : ctx.disputeReason || "(no reason found)"}</span>
          </Row>
        )}
        <Row k="KYC source">
          <KycSourceBadge address={app.debtor} />
        </Row>
        <Row k="KYC now">
          {ctx.debtorVerified === undefined ? (
            "Loading…"
          ) : ctx.debtorVerified ? (
            <span className="text-positive">Verified{kyc.expiresAt ? `, expires ${formatDate(kyc.expiresAt, { time: true })} (chain time)` : ""}</span>
          ) : (
            <span className="text-negative">Not verified{kyc.expiresAt ? ` (expired ${formatDate(kyc.expiresAt, { time: true })})` : ""}</span>
          )}
        </Row>
      </dl>
      {kycExpiredSinceConfirm && (
        <Alert variant="caution">
          <TriangleAlert />
          <AlertTitle>Debtor KYC expired since confirming</AlertTitle>
          <AlertDescription>{MSG.debtorKycExpired}</AlertDescription>
        </Alert>
      )}
      {(app.debtorStatus === "Confirmed" || app.debtorStatus === "Disputed") && (
        <p className="text-[13px] leading-[18px] text-muted-foreground">
          If the debtor responded by mistake: Request changes with &quot;Debtor asks to re-respond&quot;; the issuer resubmits unchanged terms and the
          debtor responds again on the new revision.
        </p>
      )}
    </Section>
  );
}

function IssuerSection({ app, ctx, allApps }: { app: Application; ctx: GuardCtx; allApps: Application[] }) {
  const p = ctx.issuer;
  const past = useMemo(
    () => countByState(allApps.filter((a) => a.issuer.toLowerCase() === app.issuer.toLowerCase()), APP_STATES),
    [allApps, app.issuer],
  );
  const pctUsed = p && p.effectiveLimit > 0n ? Number((p.exposure * 10_000n) / p.effectiveLimit) / 100 : 0;
  return (
    <Section title="Issuer">
      {!p ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <dl className="grid divide-y divide-border">
          <Row k="Company">{p.companyName || "(no name)"}</Row>
          <Row k="Wallet">
            <AddressLabel address={app.issuer} />
          </Row>
          <Row k="Status">
            <IssuerStatusBadge status={p.status} />
          </Row>
          <Row k="KYC now">
            {ctx.issuerVerified === undefined ? "Loading…" : ctx.issuerVerified ? <span className="text-positive">Verified</span> : <span className="text-negative">Not verified</span>}
          </Row>
          <div className="grid gap-1.5 py-1.5 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-[13px] text-muted-foreground">Exposure</dt>
              <dd className="tabular-nums">
                {formatUsdc(p.exposure)} / {formatUsdc(p.effectiveLimit)}
              </dd>
            </div>
            <Progress value={Math.min(100, pctUsed)} aria-label={`Issuer exposure ${pctUsed.toFixed(1)}% of limit`} />
          </div>
          {p.writtenOff > 0n && (
            <Row k="Written off">
              <span className="text-negative">{formatUsdc(p.writtenOff)}</span>
            </Row>
          )}
          <Row k="Applications by state">
            <span className="inline-flex flex-wrap justify-end gap-1">
              {past.length === 0 ? "None" : past.map((s) => <RoleChip key={s.state} label={`${APP_STATE_LABELS[s.state]}: ${s.count}`} />)}
            </span>
          </Row>
          <Row k="Profile document">
            <DocumentLink hash={p.profileHash} label="Company profile" />
          </Row>
        </dl>
      )}
    </Section>
  );
}

function ApprovedParams({ app }: { app: Application }) {
  const r = app.risk as RiskParams;
  const items: [string, number][] = [
    ["PD", r.pdBps], ["LGD", r.lgdBps], ["Discount rate", r.discountRateBps],
    ["Max LTV", r.maxLtvBps], ["Liquidation threshold", r.liqThresholdBps], ["Liquidation bonus", r.liqBonusBps],
  ];
  return (
    <Section title="Approved risk parameters">
      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
        {items.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs font-medium text-muted-foreground">{k}</dt>
            <dd className="font-medium tabular-nums">{formatBps(v)}</dd>
          </div>
        ))}
      </dl>
      <dl className="grid divide-y divide-border">
        <Row k="Approved by">
          <AddressLabel address={app.approvedBy} />
        </Row>
        <Row k="Decided">{formatDate(app.decidedAt, { time: true })}</Row>
        {app.debtorCheck && <Row k="Debtor check note">{app.debtorCheck}</Row>}
      </dl>
    </Section>
  );
}
