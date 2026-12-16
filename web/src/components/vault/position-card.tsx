"use client";

import { useState } from "react";
import type { Address } from "viem";

import { defiLendingVaultAbi } from "@/abi";
import { AssetStatusBadge } from "@/components/asset-status-badge";
import { HfGauge } from "@/components/hf-gauge";
import { TokenAmountInput } from "@/components/token-amount-input";
import { TriangleAlertIcon } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { UseAccountData } from "@/hooks/use-account-data";
import { useDeployment } from "@/hooks/use-deployment";
import { useApproveAndSend, useTx } from "@/hooks/use-tx";
import { formatBps, formatToken, formatUsdc, parseUnitsStrict, TOKEN_DECIMALS, USDC_DECIMALS } from "@/lib/format";
import { cn } from "@/lib/utils";
import { liquidationPrice, ltvBps, withdrawableCollateral } from "@/lib/risk";

import type { DividendInputs } from "./use-dividend-preview";
import { ActionButton, KycReason, PreviewRow, STALE_MESSAGE } from "./ui-bits";
import { vaultAssetLabel, type VaultAccount, type VaultAsset } from "./use-vault-assets";
import { padDebt, pendingCoupons, repayAllAmount, settlePreview } from "./vault-math";

const amountOf = (text: string, decimals: number): bigint | undefined =>
  text.trim() === "" ? 0n : parseUnitsStrict(text, decimals);

type CardProps = {
  asset: VaultAsset;
  acct: VaultAccount;
  account: UseAccountData;
  dividends: DividendInputs | undefined;
};

function Metric({ label, children, danger }: { label: string; children: React.ReactNode; danger?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-xs leading-4 font-medium text-muted-foreground">{label}</p>
      <p className={cn("truncate font-semibold tabular-nums", danger && "text-negative")}>{children}</p>
    </div>
  );
}

/** Per-asset position: metrics + repay / withdraw collateral / dividends / settlement actions. */
export function PositionCard({ asset, acct, account, dividends }: CardProps) {
  const symbol = vaultAssetLabel(asset);
  const fv = asset.fairValue;
  const cfg = asset.config;
  const hasDebt = acct.debt > 0n;
  const ltv = fv === undefined || acct.collateral === 0n ? undefined : ltvBps(acct.collateral, fv, acct.debt);
  const liq = hasDebt ? liquidationPrice(acct.debt, acct.collateral, cfg.liqThresholdBps) : undefined;
  const settled = asset.status === 3;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {symbol} position <AssetStatusBadge status={asset.status} />
        </CardTitle>
        <CardDescription>
          Fair value {fv === undefined ? "unavailable (price stale)" : `${formatUsdc(fv, 4)} per token`} · max LTV{" "}
          {formatBps(cfg.maxLtvBps, 0)} · liquidation threshold {formatBps(cfg.liqThresholdBps, 0)}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-5">
          <Metric label="Collateral">
            {formatToken(acct.collateral)} {symbol}
          </Metric>
          <Metric label="Debt">{formatUsdc(acct.debt)}</Metric>
          <Metric label="LTV" danger={hasDebt && ltv !== undefined && ltv > cfg.maxLtvBps}>
            {!hasDebt ? "0.00%" : formatBps(ltv)}
          </Metric>
          <Metric label="Liquidation price">
            {liq === undefined || !hasDebt ? "—" : `${formatUsdc(liq, 4)}`}
          </Metric>
          <div className="col-span-2 min-w-0 sm:col-span-1">
            <p className="text-xs leading-4 font-medium text-muted-foreground">Health factor</p>
            <HfGauge hf={acct.healthFactor} compact className="mt-1" />
          </div>
        </div>

        {fv === undefined && (
          <Alert variant="caution">
            <TriangleAlertIcon />
            <AlertDescription>{STALE_MESSAGE(symbol)} Repaying and claiming dividends still work.</AlertDescription>
          </Alert>
        )}

        <Tabs defaultValue="repay" className="border-t border-border pt-4">
          <TabsList className="w-full sm:w-fit">
            <TabsTrigger value="repay">Repay</TabsTrigger>
            <TabsTrigger value="withdraw">Withdraw collateral</TabsTrigger>
          </TabsList>
          <TabsContent value="repay" keepMounted className="max-w-xl pt-3">
            <RepayForm asset={asset} acct={acct} account={account} />
          </TabsContent>
          <TabsContent value="withdraw" keepMounted className="max-w-xl pt-3">
            <WithdrawCollateralForm asset={asset} acct={acct} account={account} />
          </TabsContent>
        </Tabs>

        <DividendBox asset={asset} acct={acct} user={account.address} dividends={dividends} />

        {settled && acct.collateral > 0n && <SettleBox asset={asset} acct={acct} user={account.address} />}
      </CardContent>
    </Card>
  );
}

/* ----------------------------------------------------------------- repay */

function RepayForm({ asset, acct, account }: Omit<CardProps, "dividends">) {
  const { deployment } = useDeployment();
  const { approveAndSend, isPending } = useApproveAndSend();
  const [text, setText] = useState("");
  const symbol = vaultAssetLabel(asset);
  const user = account.address;

  const amt = amountOf(text, USDC_DECIMALS);
  const balance = account.usdc.balance;
  const allAmt = repayAllAmount(acct.debt, balance);

  const run = async (amount: bigint) => {
    if (!user) return;
    const res = await approveAndSend({
      approvals: { token: deployment.MockUSDC, spender: deployment.DefiLendingVault, amount, symbol: "USDC" },
      tx: {
        label: `Repay ${symbol} loan`,
        address: deployment.DefiLendingVault,
        abi: defiLendingVaultAbi,
        functionName: "repay",
        args: [asset.address, user, amount],
      },
    });
    if (res) setText("");
  };

  let reason: React.ReactNode;
  if (acct.debt === 0n) reason = "No outstanding debt";
  else if (!amt) reason = amt === undefined ? "Enter a valid amount" : "Enter an amount";
  else if (amt > balance) reason = "Amount exceeds your USDC balance";

  let allReason: React.ReactNode;
  if (acct.debt === 0n) allReason = "No outstanding debt";
  else if (balance < acct.debt) allReason = `USDC balance ${formatUsdc(balance)} is below the debt ${formatUsdc(acct.debt)}. Repay a partial amount or get USDC from the faucet`;

  return (
    <div className="space-y-3">
      <TokenAmountInput
        value={text}
        onChange={(t) => setText(t)}
        decimals={USDC_DECIMALS}
        max={acct.debt < balance ? acct.debt : balance}
        maxLabel={acct.debt < balance ? "debt" : "balance"}
        symbol="USDC"
        disabled={isPending || acct.debt === 0n}
      />
      <div className="grid grid-cols-2 gap-2">
        <ActionButton onClick={() => amt && run(amt)} reason={reason} pending={isPending}>
          Repay
        </ActionButton>
        <ActionButton variant="outline" onClick={() => run(allAmt)} reason={allReason} pending={isPending}>
          Repay all
        </ActionButton>
      </div>
      <p className="text-[13px] leading-[18px] text-muted-foreground">
        “Repay all” sends debt + 0.1% to cover interest accruing until the transaction lands; the vault only pulls what
        is owed.
      </p>
    </div>
  );
}

/* ------------------------------------------------------ withdraw collateral */

function WithdrawCollateralForm({ asset, acct, account }: Omit<CardProps, "dividends">) {
  const { deployment } = useDeployment();
  const { send, isPending } = useTx();
  const [text, setText] = useState("");
  const symbol = vaultAssetLabel(asset);
  const fv = asset.fairValue;

  const hasDebt = acct.debt > 0n;
  // With debt we need a price; the max keeps a 0.1% interest margin so the LTV check cannot trip on accrual.
  const max =
    !hasDebt ? acct.collateral : fv === undefined ? 0n : withdrawableCollateral(acct.collateral, fv, asset.config.maxLtvBps, padDebt(acct.debt));
  const amt = amountOf(text, TOKEN_DECIMALS);

  let reason: React.ReactNode;
  if (acct.collateral === 0n) reason = "No collateral locked";
  else if (hasDebt && fv === undefined) reason = STALE_MESSAGE(symbol);
  else if (!(account.kyc?.isVerified ?? false)) reason = <KycReason />;
  else if (!amt) reason = amt === undefined ? "Enter a valid amount" : "Enter an amount";
  else if (amt > max) reason = max === 0n ? "Nothing withdrawable: repay debt first" : "Amount exceeds withdrawable collateral";

  const run = async () => {
    if (!amt) return;
    const res = await send({
      label: `Withdraw ${symbol} collateral`,
      address: deployment.DefiLendingVault,
      abi: defiLendingVaultAbi,
      functionName: "withdrawCollateral",
      args: [asset.address, amt],
    });
    if (res) setText("");
  };

  return (
    <div className="space-y-3">
      <TokenAmountInput
        value={text}
        onChange={(t) => setText(t)}
        decimals={TOKEN_DECIMALS}
        max={max}
        maxLabel="withdrawable"
        symbol={symbol}
        disabled={isPending || acct.collateral === 0n}
      />
      <PreviewRow label="Withdrawable now">
        {fv === undefined && hasDebt ? "—" : `${formatToken(max)} ${symbol}`}
      </PreviewRow>
      <ActionButton onClick={run} reason={reason} pending={isPending}>
        Withdraw collateral
      </ActionButton>
      <p className="text-[13px] leading-[18px] text-muted-foreground">
        Limited so debt stays within max LTV. The token transfer back to you requires an active KYC.
      </p>
    </div>
  );
}

/* ---------------------------------------------------------------- dividends */

function DividendBox({
  asset,
  acct,
  user,
  dividends,
}: {
  asset: VaultAsset;
  acct: VaultAccount;
  user: Address | undefined;
  dividends: DividendInputs | undefined;
}) {
  const { deployment } = useDeployment();
  const { send, isPending } = useTx();
  const symbol = vaultAssetLabel(asset);

  const preview = dividends
    ? pendingCoupons({ collateral: acct.collateral, debt: acct.debt, ...dividends })
    : { pending: 0n, autoRepay: 0n, toClaimable: 0n };

  const sync = () =>
    user &&
    send({
      label: `Sync ${symbol} dividends`,
      address: deployment.DefiLendingVault,
      abi: defiLendingVaultAbi,
      functionName: "sync",
      args: [asset.address, user],
    });
  const claim = () =>
    send({
      label: `Claim ${symbol} dividends`,
      address: deployment.DefiLendingVault,
      abi: defiLendingVaultAbi,
      functionName: "claimDividends",
      args: [asset.address],
    });

  const claimable = acct.divClaimable + (acct.collateral > 0n ? preview.toClaimable : 0n);

  return (
    <div className="space-y-3 border-t border-border pt-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl space-y-1">
          <p className="text-sm leading-5 font-semibold">Dividends on locked collateral</p>
          <p className="text-[13px] leading-[18px] text-muted-foreground">
            Coupons on locked {symbol} repay your debt first; the rest becomes claimable USDC. Anyone can trigger a sync.
          </p>
        </div>
        <div className="grid grid-cols-3 gap-4 text-right">
          <Metric label="Pending coupons">{formatUsdc(preview.pending)}</Metric>
          <Metric label="Will repay debt">{formatUsdc(preview.autoRepay)}</Metric>
          <Metric label="Claimable now">{formatUsdc(acct.divClaimable)}</Metric>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <ActionButton
          variant="secondary"
          onClick={sync}
          pending={isPending}
          reason={acct.collateral === 0n ? "No collateral locked" : undefined}
        >
          Sync dividends → auto-repay
        </ActionButton>
        <ActionButton
          variant="outline"
          onClick={claim}
          pending={isPending}
          reason={claimable === 0n ? "No claimable dividends" : undefined}
        >
          Claim vault dividends{claimable > 0n ? ` (${formatUsdc(claimable)})` : ""}
        </ActionButton>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- settlement */

function SettleBox({ asset, acct, user }: { asset: VaultAsset; acct: VaultAccount; user: Address | undefined }) {
  const { deployment } = useDeployment();
  const { send, isPending } = useTx();
  const symbol = vaultAssetLabel(asset);
  const p = settlePreview(acct.collateral, asset.faceValuePerToken, acct.debt);

  const run = () =>
    user &&
    send({
      label: `Settle ${symbol} collateral`,
      address: deployment.DefiLendingVault,
      abi: defiLendingVaultAbi,
      functionName: "settleCollateral",
      args: [asset.address, user],
    });

  return (
    <div className="space-y-3 rounded-lg border border-info-border bg-info-soft p-4">
      <p className="text-sm leading-5 font-semibold text-info">{symbol} has settled: redeem collateral at par</p>
      <div className="space-y-1">
        <PreviewRow label={`Redeem ${formatToken(acct.collateral)} ${symbol} at ${formatUsdc(asset.faceValuePerToken, 4)}`}>
          {formatUsdc(p.paid)}
        </PreviewRow>
        <PreviewRow label="Debt repaid first">{formatUsdc(p.debtRepaid)}</PreviewRow>
        <PreviewRow label="USDC returned to you" tone="good">
          {formatUsdc(p.returned)}
        </PreviewRow>
        {p.debtRemaining > 0n && <PreviewRow label="Debt remaining" tone="warn">{formatUsdc(p.debtRemaining)}</PreviewRow>}
      </div>
      <ActionButton onClick={run} pending={isPending}>
        Settle collateral at par
      </ActionButton>
    </div>
  );
}
