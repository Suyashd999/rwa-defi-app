"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

import { defiLendingVaultAbi } from "@/abi";
import { TriangleAlertIcon } from "lucide-react";

import { AssetStatusBadge } from "@/components/asset-status-badge";
import { HfGauge } from "@/components/hf-gauge";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { UseAccountData } from "@/hooks/use-account-data";
import { useChainTime } from "@/hooks/use-chain-time";
import { useDeployment } from "@/hooks/use-deployment";
import { useApproveAndSend } from "@/hooks/use-tx";
import { BPS, formatBps, formatToken, formatUsdc, parseUnitsStrict, TOKEN_DECIMALS, USDC_DECIMALS } from "@/lib/format";
import { cn } from "@/lib/utils";

import { ActionButton, KycReason, PreviewRow, STALE_MESSAGE } from "./ui-bits";
import { previewBorrow } from "./vault-math";
import { vaultAssetLabel, type UseVaultAssets } from "./use-vault-assets";

const amountOf = (text: string, decimals: number): bigint | undefined =>
  text.trim() === "" ? 0n : parseUnitsStrict(text, decimals);

/** MAX borrow keeps a 0.1% margin so interest accruing before inclusion cannot trip the LTV check. */
const MAX_BORROW_MARGIN_BPS = 10n;

export function BorrowPanel({ account, vaultAssets }: { account: UseAccountData; vaultAssets: UseVaultAssets }) {
  const { deployment } = useDeployment();
  const { approveAndSend, isPending } = useApproveAndSend();
  const { now } = useChainTime();
  const searchParams = useSearchParams();

  // Seed key ("INV_ACME") or the lowercased token address of an onboarded asset.
  const [key, setKey] = useState<string>("INV_ACME");
  const [collText, setCollText] = useState("");
  const [borrowText, setBorrowText] = useState("");

  // ?asset=<address> preselects that asset once it is known (spec 6.8).
  const wanted = searchParams.get("asset")?.toLowerCase();
  const wantedEntry = wanted ? vaultAssets.byAddress[wanted] : undefined;
  const [appliedParam, setAppliedParam] = useState<string | undefined>();
  useEffect(() => {
    if (wantedEntry && appliedParam !== wanted) {
      setKey(wantedEntry.id);
      setAppliedParam(wanted);
    }
  }, [wantedEntry, wanted, appliedParam]);

  const entry = vaultAssets.byId[key];
  const asset = entry?.asset;
  const acct = entry?.acct;
  const vault = account.vault;
  const verified = account.kyc?.isVerified ?? false;
  const symbol = asset ? vaultAssetLabel(asset) : key === "GOLD_1G" ? "GOLD-1G" : "INV-ACME";
  const onboarded = asset?.source === "onboarding";
  // Onboarded work orders past their due date and still Active are unpaid (spec 6.8 borrow warning).
  const overdue = onboarded && asset.status === 0 && now !== undefined && now >= asset.maturity;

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
      <ul className="space-y-0.5">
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
      <CardContent className="space-y-4">
        <div role="group" aria-label="Collateral asset" className="grid grid-cols-2 gap-2">
          {vaultAssets.entries.map(({ id: k, asset: a }) => {
            const active = k === key;
            return (
              <Button
                key={k}
                type="button"
                variant={active ? "secondary" : "outline"}
                aria-pressed={active}
                className={cn("h-auto min-w-0 flex-col items-start gap-1 py-2", active && "ring-1 ring-primary/50")}
                disabled={isPending}
                onClick={() => {
                  setKey(k);
                  setCollText("");
                  setBorrowText("");
                }}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="font-semibold">{vaultAssetLabel(a)}</span>
                  {a && <AssetStatusBadge status={a.status} />}
                </span>
                <span className="max-w-full truncate text-xs font-normal text-muted-foreground">
                  {a ? (a.fairValue !== undefined ? `${formatUsdc(a.fairValue, 4)} · LTV ${formatBps(a.config.maxLtvBps, 0)}` : "Price stale") : "…"}
                </span>
              </Button>
            );
          })}
        </div>

        {stale && (
          <Alert variant="caution">
            <TriangleAlertIcon />
            <AlertDescription>{STALE_MESSAGE(symbol)}</AlertDescription>
          </Alert>
        )}
        {asset && asset.status === 1 && (
          <Alert variant="caution">
            <TriangleAlertIcon />
            <AlertDescription>
              {onboarded
                ? "In grace period: may default; fair value would drop to face x (1 - LGD)"
                : `${symbol} is in its grace period: the issuer has missed a payment. Fair value may drop if it defaults.`}
            </AlertDescription>
          </Alert>
        )}
        {overdue && (
          <Alert variant="caution">
            <TriangleAlertIcon />
            <AlertDescription>
              Past due and unpaid: fair value is now about face x (1 - PD x LGD) and no longer discounts time. Borrowing
              against it is risky.
            </AlertDescription>
          </Alert>
        )}

        <div className="grid grid-cols-2 gap-3 border-t border-border pt-4 text-sm">
          <div className="min-w-0">
            <p className="text-xs leading-4 font-medium text-muted-foreground">Existing collateral</p>
            <p className="truncate font-semibold tabular-nums">{formatToken(acct?.collateral)} {symbol}</p>
          </div>
          <div className="min-w-0">
            <p className="text-xs leading-4 font-medium text-muted-foreground">Existing debt</p>
            <p className="truncate font-semibold tabular-nums">{formatUsdc(acct?.debt)}</p>
          </div>
        </div>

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
        <div>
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
          <p className="mt-1.5 max-w-[70ch] text-[13px] leading-[18px] text-muted-foreground">
            MAX = remaining headroom after the collateral above, capped by pool cash, with a 0.1% interest margin.
          </p>
        </div>

        <div className="space-y-3 border-t border-border pt-4">
          <p className="text-sm leading-5 font-semibold">Position after this transaction</p>
          <div className="space-y-1.5">
            <p className="text-xs leading-4 font-medium text-muted-foreground">Resulting health factor</p>
            <HfGauge hf={prev?.hf} />
          </div>
          <div className="space-y-1.5 border-t border-border pt-3">
            <PreviewRow label={`LTV (max ${formatBps(cfg?.maxLtvBps, 0)})`} tone={ltvTone}>
              {prev?.debt === 0n ? "0.00%" : formatBps(prev?.ltvBps)}
            </PreviewRow>
            <PreviewRow label="Liquidation price (HF = 1)">
              {prev?.liqPrice === undefined ? "—" : prev.debt === 0n ? "—" : `${formatUsdc(prev.liqPrice, 4)} / token`}
            </PreviewRow>
            <PreviewRow label="Total debt">{formatUsdc(prev?.debt)}</PreviewRow>
          </div>
          <div className="space-y-1.5 border-t border-border pt-3">
            <PreviewRow label="Total collateral">{prev ? `${formatToken(prev.collateral)} ${symbol}` : "—"}</PreviewRow>
            <PreviewRow label="Collateral value">{formatUsdc(prev?.collateralValue)}</PreviewRow>
            <PreviewRow label="Max borrow (total)">{formatUsdc(prev?.maxBorrowTotal)}</PreviewRow>
            <PreviewRow label="Fair value now">{fv === undefined ? "Stale" : `${formatUsdc(fv, 4)} / token`}</PreviewRow>
          </div>
        </div>

        <ActionButton onClick={submit} reason={reason} pending={isPending}>
          {submitLabel}
        </ActionButton>
      </CardContent>
    </Card>
  );
}
