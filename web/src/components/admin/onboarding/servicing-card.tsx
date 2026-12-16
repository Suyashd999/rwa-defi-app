"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";

import { riskEngineAbi } from "@/abi";
import { DetailsField, DetailsGrid, DetailsList, DetailsSection, ExpandableRow, ExpandableTable } from "@/components/ui/expandable-table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TableCell, TableHead } from "@/components/ui/table";
import { AppStateBadge, GuardedButton, ReasonDialog } from "@/components/onboarding-shared";
import { useAllAssets, type AnyAssetInfo } from "@/hooks/use-all-assets";
import { useChainTime } from "@/hooks/use-chain-time";
import { useDeployment } from "@/hooks/use-deployment";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { useTx } from "@/hooks/use-tx";
import { formatBps, formatDate, formatUsdc } from "@/lib/format";
import { tokenSymbolOf, type Application } from "@/lib/onboarding";
import { guards, type BaseGuardCtx, type GuardCtx, type GuardResult } from "@/lib/onboarding-guards";
import { cashFlowFairValue } from "@/lib/risk";
import { cn } from "@/lib/utils";

import { AdminCard, KV, PreviewBox, Warn } from "../admin-ui";
import { parsePdPercent, servicingStatus, type ServicingTone } from "../onboarding-logic";
import { ConfirmAction } from "./shared";

const SERVICED: Application["state"][] = ["Tokenized", "Repaid", "WrittenOff"];
const TONE: Record<ServicingTone, string> = {
  neutral: "text-muted-foreground",
  good: "text-positive",
  warn: "text-caution",
  bad: "text-negative",
};

/**
 * Onboarded asset servicing (spec 6.7 card 5): chain-time status per WO token, grace / cure / default (OPERATOR),
 * re-rate PD (RISK_ADMIN), reconcile out-of-band settlement (anyone), write off after default (admin).
 */
export function ServicingCard({
  base, applications, ctxById,
}: { base: BaseGuardCtx; applications: Application[]; ctxById: Map<bigint, GuardCtx> }) {
  const { now } = useChainTime();
  const { byAddress } = useAllAssets();
  const rows = useMemo(() => applications.filter((a) => SERVICED.includes(a.state) && a.token), [applications]);
  const anyOperator = rows.some((a) => ctxById.get(a.id)?.token?.isOperator);

  return (
    <AdminCard
      id="onboarding-servicing"
      title="Onboarded asset servicing"
      description="Tokenized work orders after issuance: watch the due date in chain time and move overdue tokens through grace, cure or default."
      roles={[
        { label: "OPERATOR (token)", held: anyOperator },
        { label: "RISK_ADMIN", held: base.isRiskAdmin },
        { label: "DEFAULT_ADMIN (AssetOnboarding)", held: base.isOnboardingAdmin },
      ]}
      allowed
    >
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tokenized work orders yet.</p>
      ) : (
        <ExpandableTable
          aria-label="Onboarded asset servicing"
          header={
            <>
              <TableHead className="min-w-[12rem]">Work order</TableHead>
              <TableHead className="text-right">Face amount</TableHead>
              <TableHead>Due (chain time)</TableHead>
              <TableHead>Servicing status</TableHead>
              <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
            </>
          }
        >
          {rows.map((a) => (
            <ServicingRow key={a.id.toString()} app={a} ctx={ctxById.get(a.id)} asset={a.token ? byAddress[a.token.toLowerCase()] : undefined} now={now} />
          ))}
        </ExpandableTable>
      )}
    </AdminCard>
  );
}

function ServicingRow({ app, ctx, asset, now }: { app: Application; ctx: GuardCtx | undefined; asset: AnyAssetInfo | undefined; now: bigint | undefined }) {
  const actions = useOnboardingActions();
  const token = ctx?.token;
  const st = servicingStatus(app, token, now);
  const symbol = tokenSymbolOf(app.id);
  const loading: GuardResult = { ok: false, reason: "Loading…" };
  const g = (fn: (typeof guards)[keyof typeof guards]): GuardResult => (ctx ? fn(app, ctx) : loading);
  const closed = app.state !== "Tokenized";
  const fair = asset?.fairValue ?? token?.fairValue;

  // Rows that need the operator now: overdue / in grace, defaulted (write off), or settled out of band (reconcile).
  const needsAction = !closed && (st.overdue || token?.status === 2 || token?.status === 3);

  return (
    <ExpandableRow
      key={`${app.id}-${needsAction}`}
      id={app.id.toString()}
      label={`${symbol} #${app.id} ${app.workOrderRef}`}
      colSpan={5}
      testId={`app-${app.id}`}
      defaultOpen={needsAction}
      cells={
        <>
          <TableCell className="min-w-[12rem] whitespace-normal">
            <Link href={`/journey/${app.id}`} className="font-medium hover:underline">
              {symbol} · #{app.id.toString()} {app.workOrderRef}
            </Link>
          </TableCell>
          <TableCell className="text-right tabular-nums">{formatUsdc(app.faceAmount)}</TableCell>
          <TableCell className="text-[13px] whitespace-normal">{formatDate(app.dueDate, { time: true })}</TableCell>
          <TableCell className="whitespace-normal">
            <span className={cn("text-sm font-medium", TONE[st.tone])} data-testid="servicing-status">{st.text}</span>
          </TableCell>
        </>
      }
      actions={
        closed ? null : (
          <div className="flex flex-wrap items-start justify-end gap-2">
            {token?.status === 0 && (
              <GuardedButton guard={g(guards.enterGrace)} isPending={actions.isPending} size="sm" onClick={() => app.token && void actions.enterGrace(app.token)}>
                Enter grace
              </GuardedButton>
            )}
            {token?.status === 1 && (
              <GuardedButton guard={g(guards.cure)} isPending={actions.isPending} size="sm" variant="outline" onClick={() => app.token && void actions.cure(app.token)}>
                Cure
              </GuardedButton>
            )}
            {token?.status === 3 && (
              <GuardedButton guard={g(guards.reconcile)} isPending={actions.isPending} size="sm" onClick={() => void actions.reconcileSettled(app.id)}>
                Reconcile settlement
              </GuardedButton>
            )}
            {token?.status === 1 && (
              <GuardedButton guard={g(guards.markDefaulted)} isPending={actions.isPending} size="sm" variant="destructive" onClick={() => app.token && void actions.markDefaulted(app.token)}>
                Mark defaulted
              </GuardedButton>
            )}
            {token?.status === 2 && (
              <ReasonDialog
                title={`Write off ${symbol}`}
                actionLabel="Write off"
                destructive
                triggerSize="sm"
                guard={g(guards.writeOff)}
                isPending={actions.isPending}
                onSubmit={(reason) => actions.writeOff(app.id, reason)}
                description="Closes the application and moves its face amount from the issuer's exposure into its written-off total. Token holders keep defaulted tokens."
                placeholder="e.g. Debtor insolvent; recovery handled off-chain"
              />
            )}
            {!token && <p className="text-[13px] leading-[18px] text-muted-foreground">Loading token state…</p>}
          </div>
        )
      }
      details={
        <div className="space-y-4">
          {st.overdue && token?.status === 0 && (
            <Warn>
              Overdue but unpaid: at maturity the cash-flow fair value stops discounting time and rises to face x (1 - PD x LGD)
              (about $0.982 with PD 3%, LGD 60%) although the debtor has not paid. Consider Re-rate PD now.
            </Warn>
          )}
          <DetailsGrid>
            <DetailsSection title="Risk and value">
              <DetailsList>
                <DetailsField label="PD">{asset ? formatBps(asset.config.pdBps) : "…"}</DetailsField>
                <DetailsField label="LGD">{asset ? formatBps(asset.config.lgdBps) : "…"}</DetailsField>
                <DetailsField label="Fair value">{fair !== undefined ? formatUsdc(fair, 4) : "…"}</DetailsField>
              </DetailsList>
            </DetailsSection>
            <DetailsSection title="Application">
              <DetailsList>
                <DetailsField label="State">
                  <AppStateBadge state={app.state} />
                </DetailsField>
                <DetailsField label="Due">{formatDate(app.dueDate, { time: true })} (chain time)</DetailsField>
              </DetailsList>
            </DetailsSection>
            <DetailsSection title="More actions">
              {closed ? (
                <p className="text-[13px] leading-[18px] text-muted-foreground">Closed: no servicing actions remain.</p>
              ) : token?.status === 0 || token?.status === 1 ? (
                <RerateDialog app={app} ctx={ctx} asset={asset} now={now} />
              ) : (
                <p className="text-[13px] leading-[18px] text-muted-foreground">No further actions for this status.</p>
              )}
            </DetailsSection>
          </DetailsGrid>
        </div>
      }
    />
  );
}

function RerateDialog({ app, ctx, asset, now }: { app: Application; ctx: GuardCtx | undefined; asset: AnyAssetInfo | undefined; now: bigint | undefined }) {
  const id = useId();
  const { deployment } = useDeployment();
  const { send, isPending } = useTx();
  const [text, setText] = useState("");
  const pd = parsePdPercent(text);
  const cfg = asset?.config;
  const base: GuardResult = !ctx ? { ok: false, reason: "Loading…" } : guards.rerate(app, ctx);
  const confirmGuard: GuardResult = !base.ok
    ? base
    : !cfg || !asset
      ? { ok: false, reason: "Loading…" }
      : text.trim() === "" || pd === undefined
        ? { ok: false, reason: "PD must be 0%-100% (up to 2 decimals)." }
        : BigInt(pd) === cfg.pdBps
          ? { ok: false, reason: "No changes to apply." }
          : now === undefined
            ? { ok: false, reason: "Loading chain time" }
            : { ok: true };
  const preview =
    asset && cfg && pd !== undefined && now !== undefined
      ? cashFlowFairValue({
          face: asset.faceValuePerToken, pdBps: BigInt(pd), lgdBps: cfg.lgdBps, discountRateBps: cfg.discountRateBps,
          status: asset.status, maturity: asset.maturity, now,
        })
      : undefined;

  const apply = () => {
    if (!cfg || !asset || pd === undefined) return Promise.resolve(null);
    return send({
      label: "Apply config",
      address: deployment.RiskEngine,
      abi: riskEngineAbi,
      functionName: "setConfig",
      args: [
        asset.address,
        {
          kind: cfg.kind,
          listed: cfg.listed,
          maxLtvBps: Number(cfg.maxLtvBps),
          liqThresholdBps: Number(cfg.liqThresholdBps),
          liqBonusBps: Number(cfg.liqBonusBps),
          discountRateBps: Number(cfg.discountRateBps),
          pdBps: pd,
          lgdBps: Number(cfg.lgdBps),
          maxPriceAge: Number(cfg.maxPriceAge),
        },
      ],
    }).then((r) => {
      if (r) setText("");
      return r;
    });
  };

  return (
    <ConfirmAction
      triggerLabel="Re-rate PD"
      triggerVariant="outline"
      title={`Re-rate PD for ${tokenSymbolOf(app.id)}`}
      description="Changes the probability of default in RiskEngine; every other parameter stays the same. Loans and listings revalue immediately."
      confirmLabel="Apply config"
      guard={base}
      confirmGuard={confirmGuard}
      isPending={isPending}
      onConfirm={apply}
    >
      <div className="space-y-2">
        <Label htmlFor={id}>New PD (%)</Label>
        <Input id={id} inputMode="decimal" placeholder={cfg ? formatBps(cfg.pdBps).replace("%", "") : ""} value={text} onChange={(e) => setText(e.target.value)} aria-invalid={text.trim() !== "" && pd === undefined ? true : undefined} />
        <PreviewBox>
          <KV label="Current PD" value={cfg ? formatBps(cfg.pdBps) : "…"} />
          <KV label="Fair value now" value={asset?.fairValue !== undefined ? formatUsdc(asset.fairValue, 4) : "…"} />
          <KV label="Fair value after" value={preview !== undefined ? formatUsdc(preview, 4) : "—"} tone={preview !== undefined && asset?.fairValue !== undefined && preview < asset.fairValue ? "warn" : undefined} />
        </PreviewBox>
      </div>
    </ConfirmAction>
  );
}
