"use client";

import { useState } from "react";

import { defiLendingVaultAbi } from "@/abi";
import { HfGauge } from "@/components/hf-gauge";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { UseAccountData } from "@/hooks/use-account-data";
import { useDeployment } from "@/hooks/use-deployment";
import { useApproveAndSend } from "@/hooks/use-tx";
import { formatBps, formatToken, formatUsdc, parseUnitsStrict, shortAddr, toInputString, USDC_DECIMALS } from "@/lib/format";

import type { BorrowerRow } from "./use-borrowers";
import { ActionButton, KycReason, PreviewRow, STALE_MESSAGE } from "./ui-bits";
import { HF_ONE, liquidationQuote } from "./vault-math";
import { vaultAssetLabel, type VaultAsset } from "./use-vault-assets";

type Props = {
  /** undefined = dialog closed */
  row: BorrowerRow | undefined;
  asset: VaultAsset | undefined;
  account: UseAccountData;
  onClose: () => void;
};

export function LiquidateDialog({ row, asset, account, onClose }: Props) {
  return (
    <Dialog open={!!row} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        {row && asset && <LiquidateForm key={`${row.asset}-${row.user}`} row={row} asset={asset} account={account} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function LiquidateForm({
  row,
  asset,
  account,
  onDone,
}: {
  row: BorrowerRow;
  asset: VaultAsset;
  account: UseAccountData;
  onDone: () => void;
}) {
  const { deployment } = useDeployment();
  const { approveAndSend, isPending } = useApproveAndSend();
  const symbol = vaultAssetLabel(asset);
  const fv = asset.fairValue;
  const hf = row.hf;

  // Quote at the max-repay ceiling to seed the input and to show the contract rule.
  const ceiling =
    fv !== undefined && hf !== undefined
      ? liquidationQuote({ debt: row.debt, hf, collateral: row.collateral, fairValue: fv, bonusBps: asset.config.liqBonusBps, requested: row.debt })
      : undefined;

  const [text, setText] = useState(() => (ceiling ? toInputString(ceiling.maxRepay, USDC_DECIMALS) : ""));
  const requested = text.trim() === "" ? 0n : parseUnitsStrict(text, USDC_DECIMALS);

  const quote =
    fv !== undefined && hf !== undefined && requested !== undefined
      ? liquidationQuote({ debt: row.debt, hf, collateral: row.collateral, fairValue: fv, bonusBps: asset.config.liqBonusBps, requested })
      : undefined;

  const balance = account.usdc.balance;
  const inputMax = ceiling ? (ceiling.maxRepay < balance ? ceiling.maxRepay : balance) : 0n;

  let reason: React.ReactNode;
  if (!account.isConnected) reason = "Connect a wallet to liquidate";
  else if (fv === undefined) reason = STALE_MESSAGE(symbol);
  else if (hf === undefined || hf >= HF_ONE) reason = "Position is healthy (HF ≥ 1.0), nothing to liquidate";
  else if (!(account.kyc?.isVerified ?? false))
    reason = (
      <>
        <KycReason /> to receive the seized {symbol}
      </>
    );
  else if (!requested) reason = requested === undefined ? "Enter a valid amount" : "Enter an amount";
  else if (requested > balance) reason = `Insufficient USDC (balance ${formatUsdc(balance)})`;
  else if (quote && quote.repay === 0n) reason = "Repay amount too small";

  const run = async () => {
    if (!requested) return;
    const res = await approveAndSend({
      approvals: { token: deployment.MockUSDC, spender: deployment.DefiLendingVault, amount: requested, symbol: "USDC" },
      tx: {
        label: `Liquidate ${shortAddr(row.user)}`,
        address: deployment.DefiLendingVault,
        abi: defiLendingVaultAbi,
        functionName: "liquidate",
        args: [row.asset, row.user, requested],
      },
    });
    if (res) onDone();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Liquidate {shortAddr(row.user)}</DialogTitle>
        <DialogDescription>
          Repay part of the borrower&apos;s USDC debt and receive their {symbol} collateral at a{" "}
          {formatBps(asset.config.liqBonusBps)} bonus.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <div className="space-y-1.5 rounded-lg bg-muted/50 p-3">
          <PreviewRow label="Debt">{formatUsdc(row.debt)}</PreviewRow>
          <PreviewRow label="Collateral">{formatToken(row.collateral)} {symbol}</PreviewRow>
          <PreviewRow label="Fair value">{fv === undefined ? "Stale" : `${formatUsdc(fv, 4)} / token`}</PreviewRow>
          <HfGauge hf={hf} />
        </div>

        {ceiling && (
          <p className="text-[13px] leading-[18px] text-muted-foreground">
            {ceiling.closeRule === "full"
              ? "HF is below 0.95 (or debt ≤ $100), so the full debt can be repaid in one call."
              : "HF is between 0.95 and 1.0: at most 50% of the debt can be repaid per call."}{" "}
            Max repay: <span className="font-medium text-foreground">{formatUsdc(ceiling.maxRepay)}</span>.
          </p>
        )}

        <TokenAmountInput
          label="USDC to repay"
          value={text}
          onChange={(t) => setText(t)}
          decimals={USDC_DECIMALS}
          max={inputMax}
          maxLabel={ceiling && ceiling.maxRepay <= balance ? "max repay" : "your balance"}
          symbol="USDC"
          disabled={isPending}
        />

        <div className="space-y-1.5 rounded-lg bg-muted/50 p-3">
          <PreviewRow label="You repay">{quote ? formatUsdc(quote.repay) : "—"}</PreviewRow>
          <PreviewRow label={`You receive`} tone="good">
            {quote ? `${formatToken(quote.seize, 4)} ${symbol}` : "—"}
          </PreviewRow>
          <PreviewRow label="Seized value (fair value)">{quote ? formatUsdc(quote.seizeValue) : "—"}</PreviewRow>
          <PreviewRow label="Estimated profit" tone="good">{quote ? formatUsdc(quote.profit) : "—"}</PreviewRow>
          {quote?.cappedByCollateral && (
            <p className="text-[13px] leading-[18px] text-caution">
              Collateral is insufficient for the full amount: repay and seize are capped. Any remaining debt becomes bad
              debt covered by the first-loss reserve.
            </p>
          )}
        </div>

        <ActionButton variant="destructive" onClick={run} reason={reason} pending={isPending}>
          Approve &amp; liquidate
        </ActionButton>
      </div>
    </>
  );
}
