"use client";

import { useState } from "react";

import { defiLendingVaultAbi } from "@/abi";
import { Notice } from "@/components/app/notice";
import { Panel } from "@/components/app/panel";
import { AssetStatusBadge } from "@/components/asset-status-badge";
import { HfGauge } from "@/components/hf-gauge";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { UseAccountData } from "@/hooks/use-account-data";
import type { UseAssets } from "@/hooks/use-assets";
import { useDeployment } from "@/hooks/use-deployment";
import { useApproveAndSend } from "@/hooks/use-tx";
import { ASSET_KEYS, ASSET_LABELS, type AssetKey } from "@/lib/assets";
import { BPS, formatBps, formatToken, formatUsdc, parseUnitsStrict, TOKEN_DECIMALS, USDC_DECIMALS } from "@/lib/format";
import { cn } from "@/lib/utils";

import { ActionButton, Figure, KycReason, PreviewRow, STALE_MESSAGE } from "./ui-bits";
import { previewBorrow } from "./vault-math";

const amountOf = (text: string, decimals: number): bigint | undefined =>
  text.trim() === "" ? 0n : parseUnitsStrict(text, decimals);

/** MAX borrow keeps a 0.1% margin so interest accruing before inclusion cannot trip the LTV check. */
const MAX_BORROW_MARGIN_BPS = 10n;

export function BorrowPanel({ account, assets }: { account: UseAccountData; assets: UseAssets }) {
  const { deployment } = useDeployment();
  const { approveAndSend, isPending } = useApproveAndSend();

  const [key, setKey] = useState<AssetKey>("INV_ACME");
  const [collText, setCollText] = useState("");
  const [borrowText, setBorrowText] = useState("");

  const asset = assets.byKey[key];
  const acct = account.byKey[key];
  const vault = account.vault;
  const verified = account.kyc?.isVerified ?? false;
  const symbol = ASSET_LABELS[key];

  const addColl = amountOf(collText, TOKEN_DECIMALS);
  const addBorrow = amountOf(borrowText, USDC_DECIMALS);

  const cfg = asset?.config;
  const fv = asset?.fairValue;
  const stale = asset?.isStale ?? false;
  const cash = vault?.cash ?? 0n;

  const prev =
    asset && acct && cfg
      ? previewBorrow({
          existingCollateral: acct.collateral,
          existingDebt: acct.debt,
          addCollateral: addColl ?? 0n,
          addBorrow: addBorrow ?? 0n,
          fairValue: fv,
          maxLtvBps: cfg.maxLtvBps,
          liqThresholdBps: cfg.liqThresholdBps,
          poolCash: cash,
        })
      : undefined;

  // MAX for the borrow input: remaining headroom (incl. collateral typed above), capped by pool cash, minus margin.
  const headroom = prev?.headroom ?? 0n;
  const capped = headroom < cash ? headroom : cash;
  const safeMaxBorrow = capped - (capped * MAX_BORROW_MARGIN_BPS) / BPS;

  const hasBorrow = (addBorrow ?? 0n) > 0n;
  const hasColl = (addColl ?? 0n) > 0n;

  // Blocking reasons, most fundamental first.
  const reasons: string[] = [];
  let reasonNode: React.ReactNode;
  if (addColl === undefined || addBorrow === undefined) reasons.push("Enter valid amounts");
  else if (!hasBorrow && !hasColl) reasons.push("Enter a collateral and/or borrow amount");
  if (asset && cfg && !cfg.listed) reasons.push(`${symbol} is not listed for borrowing`);
  if ((hasBorrow || hasColl) && !verified) reasonNode = <KycReason />;
  if (hasBorrow && stale) reasons.push(STALE_MESSAGE(symbol));
  if (hasBorrow && asset && (asset.status === 2 || asset.status === 3))
    reasons.push(
      asset.status === 3
        ? `${symbol} is settled: repay and use “Settle collateral at par” instead of borrowing`
        : `${symbol} is in default: new borrowing is disabled`,
    );
  if (acct && hasColl && (addColl ?? 0n) > acct.walletBalance) reasons.push("Collateral exceeds your wallet balance");
  if (prev && hasBorrow && prev.exceedsCash) reasons.push(`Borrow exceeds pool cash (${formatUsdc(cash)})`);
  if (prev && hasBorrow && prev.exceedsLtv)
    reasons.push(
      `Resulting LTV ${formatBps(prev.ltvBps)} exceeds max LTV ${formatBps(cfg?.maxLtvBps)}. Add collateral or borrow less (max ${formatUsdc(prev.headroom)} more)`,
    );
  const reason: React.ReactNode =
    reasons.length > 0 ? (
      <ul className="space-y-1">
        {reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    ) : (
      reasonNode
    );

  const submitLabel =
    hasColl && hasBorrow ? "Deposit & borrow" : hasBorrow ? "Borrow" : hasColl ? "Deposit collateral" : "Deposit & borrow";

  const submit = async () => {
    if (!asset || addColl === undefined || addBorrow === undefined) return;
    const res = await approveAndSend({
      approvals: hasColl
        ? { token: asset.address, spender: deployment.DefiLendingVault, amount: addColl, symbol }
        : [],
      tx: {
        label: hasBorrow ? `Borrow against ${symbol}` : `Deposit ${symbol}`,
        address: deployment.DefiLendingVault,
        abi: defiLendingVaultAbi,
        functionName: "depositCollateralAndBorrow",
        args: [asset.address, addColl, addBorrow],
      },
    });
    if (res) {
      setCollText("");
      setBorrowText("");
    }
  };

  const ltvTone = prev?.ltvBps !== undefined && cfg ? (prev.ltvBps > cfg.maxLtvBps ? "bad" : prev.ltvBps * 10n > cfg.maxLtvBps * 9n ? "warn" : undefined) : undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Borrow against RWA</CardTitle>
        <CardDescription>
          Lock tokenised assets as collateral and borrow USDC at {formatBps(vault?.borrowRateBps)} APR.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div role="group" aria-label="Collateral asset" className="grid grid-cols-2 gap-3">
          {ASSET_KEYS.map((k) => {
            const a = assets.byKey[k];
            const active = k === key;
            return (
              <Button
                key={k}
                type="button"
                variant="secondary"
                aria-pressed={active}
                className={cn(
                  "h-auto flex-col items-stretch gap-1 px-4 py-3 text-left whitespace-normal",
                  active && "ring-2 ring-primary",
                )}
                disabled={isPending}
                onClick={() => {
                  setKey(k);
                  setCollText("");
                  setBorrowText("");
                }}
              >
                <span className="flex w-full flex-wrap items-center justify-between gap-2">
                  <span>{ASSET_LABELS[k]}</span>
                  {a && <AssetStatusBadge status={a.status} />}
                </span>
                <span className="text-sm font-normal text-foreground-soft">
                  {a ? (a.fairValue !== undefined ? `${formatUsdc(a.fairValue, 4)} · LTV ${formatBps(a.config.maxLtvBps, 0)}` : "Price stale") : "…"}
                </span>
              </Button>
            );
          })}
        </div>

        {stale && (
          <Notice tone="warning">{STALE_MESSAGE(symbol)}</Notice>
        )}
        {asset && asset.status === 1 && (
          <Notice tone="warning">
            {symbol} is in its grace period: the issuer has missed a payment. Fair value may drop if it defaults.
          </Notice>
        )}

        <div className="grid grid-cols-2 gap-4">
          <Figure label="Existing collateral">
            {formatToken(acct?.collateral)} {symbol}
          </Figure>
          <Figure label="Existing debt">{formatUsdc(acct?.debt)}</Figure>
        </div>

        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <TokenAmountInput
              label="Deposit collateral"
              value={collText}
              onChange={(t) => setCollText(t)}
              decimals={TOKEN_DECIMALS}
              max={acct?.walletBalance ?? 0n}
              maxLabel="wallet balance"
              symbol={symbol}
              disabled={isPending}
            />
            <TokenAmountInput
              label="Borrow USDC"
              value={borrowText}
              onChange={(t) => setBorrowText(t)}
              decimals={USDC_DECIMALS}
              max={fv === undefined ? undefined : safeMaxBorrow}
              maxLabel="max borrow"
              symbol="USDC"
              disabled={isPending}
            />
          </div>
          <p className="type-helper">
            MAX = remaining headroom (after the collateral above), limited by pool cash, with a 0.1% interest margin.
          </p>
        </div>

        <Panel title="Position after this transaction">
          <PreviewRow label="Total collateral">{prev ? `${formatToken(prev.collateral)} ${symbol}` : "—"}</PreviewRow>
          <PreviewRow label="Collateral value">{formatUsdc(prev?.collateralValue)}</PreviewRow>
          <PreviewRow label="Max borrow (total)">{formatUsdc(prev?.maxBorrowTotal)}</PreviewRow>
          <PreviewRow label="Total debt">{formatUsdc(prev?.debt)}</PreviewRow>
          <PreviewRow label={`LTV (max ${formatBps(cfg?.maxLtvBps, 0)})`} tone={ltvTone}>
            {prev?.debt === 0n ? "0.00%" : formatBps(prev?.ltvBps)}
          </PreviewRow>
          <PreviewRow label="Liquidation price (HF = 1)">
            {prev?.liqPrice === undefined ? "—" : prev.debt === 0n ? "—" : `${formatUsdc(prev.liqPrice, 4)} / token`}
          </PreviewRow>
          <PreviewRow label="Fair value now">{fv === undefined ? "Stale" : `${formatUsdc(fv, 4)} / token`}</PreviewRow>
          <div className="space-y-2 pt-3">
            <p className="type-label">Resulting health factor</p>
            <HfGauge hf={prev?.hf} />
          </div>
        </Panel>

        <ActionButton fit onClick={submit} reason={reason} pending={isPending}>
          {submitLabel}
        </ActionButton>
      </CardContent>
    </Card>
  );
}
