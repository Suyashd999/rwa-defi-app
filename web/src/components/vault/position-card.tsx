"use client";

import { useState } from "react";
import type { Address } from "viem";

import { defiLendingVaultAbi } from "@/abi";
import { Notice } from "@/components/app/notice";
import { Panel } from "@/components/app/panel";
import { AssetStatusBadge } from "@/components/asset-status-badge";
import { HfGauge } from "@/components/hf-gauge";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { AssetAccount, UseAccountData } from "@/hooks/use-account-data";
import type { AssetInfo } from "@/hooks/use-assets";
import { useDeployment } from "@/hooks/use-deployment";
import { useApproveAndSend, useTx } from "@/hooks/use-tx";
import { ASSET_LABELS } from "@/lib/assets";
import { formatBps, formatToken, formatUsdc, parseUnitsStrict, TOKEN_DECIMALS, USDC_DECIMALS } from "@/lib/format";
import { liquidationPrice, ltvBps, withdrawableCollateral } from "@/lib/risk";

import type { DividendInputs } from "./use-dividend-preview";
import { ActionButton, Figure, KycReason, PreviewRow, STALE_MESSAGE } from "./ui-bits";
import { padDebt, pendingCoupons, repayAllAmount, settlePreview } from "./vault-math";

const amountOf = (text: string, decimals: number): bigint | undefined =>
  text.trim() === "" ? 0n : parseUnitsStrict(text, decimals);

type CardProps = {
  asset: AssetInfo;
  acct: AssetAccount;
  account: UseAccountData;
  dividends: DividendInputs | undefined;
};

/** Per-asset position: metrics + repay / withdraw collateral / dividends / settlement actions. */
export function PositionCard({ asset, acct, account, dividends }: CardProps) {
  const symbol = ASSET_LABELS[asset.key];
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
      <CardContent className="flex flex-col gap-6">
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-3 lg:grid-cols-5">
          <Figure label="Collateral">
            {formatToken(acct.collateral)} {symbol}
          </Figure>
          <Figure label="Debt">{formatUsdc(acct.debt)}</Figure>
          <Figure label="LTV">{!hasDebt ? "0.00%" : formatBps(ltv)}</Figure>
          <Figure label="Liquidation price">
            {liq === undefined || !hasDebt ? "—" : `${formatUsdc(liq, 4)}`}
          </Figure>
          <div className="col-span-2 min-w-0 space-y-1 md:col-span-1">
            <p className="type-label">Health factor</p>
            <HfGauge hf={acct.healthFactor} />
          </div>
        </div>

        {fv === undefined && (
          <Notice tone="warning">{STALE_MESSAGE(symbol)} Repaying and claiming dividends still work.</Notice>
        )}

        <div className="grid items-start gap-6 lg:grid-cols-2">
          <RepayForm asset={asset} acct={acct} account={account} />
          <WithdrawCollateralForm asset={asset} acct={acct} account={account} />
        </div>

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
  const symbol = ASSET_LABELS[asset.key];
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
    <Panel className="flex flex-col gap-4">
      <p className="text-base font-medium">Repay</p>
      <TokenAmountInput
        label="Amount to repay"
        value={text}
        onChange={(t) => setText(t)}
        decimals={USDC_DECIMALS}
        max={acct.debt < balance ? acct.debt : balance}
        maxLabel={acct.debt < balance ? "debt" : "balance"}
        symbol="USDC"
        disabled={isPending || acct.debt === 0n}
      />
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <ActionButton onClick={() => amt && run(amt)} reason={reason} pending={isPending}>
          Repay
        </ActionButton>
        <ActionButton variant="secondary" onClick={() => run(allAmt)} reason={allReason} pending={isPending}>
          Repay all
        </ActionButton>
      </div>
      <p className="text-sm text-foreground">
        “Repay all” sends debt + 0.1% because interest keeps accruing until the transaction lands; the vault only pulls
        what is owed.
      </p>
    </Panel>
  );
}

/* ------------------------------------------------------ withdraw collateral */

function WithdrawCollateralForm({ asset, acct, account }: Omit<CardProps, "dividends">) {
  const { deployment } = useDeployment();
  const { send, isPending } = useTx();
  const [text, setText] = useState("");
  const symbol = ASSET_LABELS[asset.key];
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
    <Panel className="flex flex-col gap-4">
      <p className="text-base font-medium">Withdraw collateral</p>
      <TokenAmountInput
        label="Collateral to withdraw"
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
      <ActionButton variant="secondary" onClick={run} reason={reason} pending={isPending} fit>
        Withdraw collateral
      </ActionButton>
      <p className="text-sm text-foreground">
        Limited so debt stays within max LTV. The token transfer back to you requires an active KYC.
      </p>
    </Panel>
  );
}

/* ---------------------------------------------------------------- dividends */

function DividendBox({
  asset,
  acct,
  user,
  dividends,
}: {
  asset: AssetInfo;
  acct: AssetAccount;
  user: Address | undefined;
  dividends: DividendInputs | undefined;
}) {
  const { deployment } = useDeployment();
  const { send, isPending } = useTx();
  const symbol = ASSET_LABELS[asset.key];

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
    <Panel className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-xl space-y-1">
          <p className="text-base font-medium">Dividends on locked collateral</p>
          <p className="text-sm text-foreground">
            Coupons paid on {symbol} locked in the vault are collected by the vault and applied to your debt first
            (auto-repay). Anything left over becomes claimable USDC. Anyone can trigger a sync.
          </p>
        </div>
        <div className="grid grid-cols-3 gap-4">
          <Figure label="Pending coupons">{formatUsdc(preview.pending)}</Figure>
          <Figure label="Will repay debt">{formatUsdc(preview.autoRepay)}</Figure>
          <Figure label="Claimable now">{formatUsdc(acct.divClaimable)}</Figure>
        </div>
      </div>
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <ActionButton
          variant="secondary"
          onClick={sync}
          pending={isPending}
          reason={acct.collateral === 0n ? "No collateral locked" : undefined}
        >
          Sync dividends → auto-repay
        </ActionButton>
        <ActionButton
          variant="secondary"
          onClick={claim}
          pending={isPending}
          reason={claimable === 0n ? "No claimable dividends" : undefined}
        >
          Claim vault dividends{claimable > 0n ? ` (${formatUsdc(claimable)})` : ""}
        </ActionButton>
      </div>
    </Panel>
  );
}

/* --------------------------------------------------------------- settlement */

function SettleBox({ asset, acct, user }: { asset: AssetInfo; acct: AssetAccount; user: Address | undefined }) {
  const { deployment } = useDeployment();
  const { send, isPending } = useTx();
  const symbol = ASSET_LABELS[asset.key];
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
    <Panel className="flex flex-col gap-4">
      <p className="text-base font-medium">{symbol} has settled: redeem collateral at par</p>
      <div>
        <PreviewRow label={`Redeem ${formatToken(acct.collateral)} ${symbol} at ${formatUsdc(asset.faceValuePerToken, 4)}`}>
          {formatUsdc(p.paid)}
        </PreviewRow>
        <PreviewRow label="Debt repaid first">{formatUsdc(p.debtRepaid)}</PreviewRow>
        <PreviewRow label="USDC returned to you" tone="good">
          {formatUsdc(p.returned)}
        </PreviewRow>
        {p.debtRemaining > 0n && <PreviewRow label="Debt remaining" tone="warn">{formatUsdc(p.debtRemaining)}</PreviewRow>}
      </div>
      <ActionButton fit onClick={run} pending={isPending}>
        Settle collateral at par
      </ActionButton>
    </Panel>
  );
}
