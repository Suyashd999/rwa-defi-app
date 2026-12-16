"use client";

import { useState } from "react";

import { defiLendingVaultAbi } from "@/abi";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TokenAmountInput } from "@/components/token-amount-input";
import { useDeployment } from "@/hooks/use-deployment";
import { useApproveAndSend, useTx } from "@/hooks/use-tx";
import type { UseAccountData } from "@/hooks/use-account-data";
import { formatBps, formatFixed, formatUsdc, parseUnitsStrict, USDC_DECIMALS } from "@/lib/format";

import { ActionButton, KycReason, PreviewRow } from "./ui-bits";
import { sharesForWithdraw, usdcForShares } from "./vault-math";

/** Parsed amount: 0n for empty input, undefined for invalid input. */
const fmtShares = (v: bigint): string => formatFixed(v, USDC_DECIMALS, 2);
const amountOf = (text: string): bigint | undefined => (text.trim() === "" ? 0n : parseUnitsStrict(text, USDC_DECIMALS));

export function LendPanel({ account }: { account: UseAccountData }) {
  const { deployment } = useDeployment();
  const { approveAndSend, isPending: approving } = useApproveAndSend();
  const { send, isPending: sending } = useTx();
  const busy = approving || sending;
  const vault = account.vault;
  const verified = account.kyc?.isVerified ?? false;

  const [supplyText, setSupplyText] = useState("");
  const [withdrawText, setWithdrawText] = useState("");

  const supplyAmt = amountOf(supplyText);
  const withdrawAmt = amountOf(withdrawText);

  const cash = vault?.cash ?? 0n;
  const userShares = account.lender.shares;
  const userValue = account.lender.value;

  /* ---- supply ---- */
  let supplyReason: React.ReactNode;
  if (!verified) supplyReason = <KycReason />;
  else if (!supplyAmt) supplyReason = supplyAmt === undefined ? "Enter a valid amount" : "Enter an amount";
  else if (supplyAmt > account.usdc.balance) supplyReason = "Amount exceeds your USDC balance";
  const expectedShares =
    !vault || !supplyAmt
      ? 0n
      : vault.totalShares === 0n
        ? supplyAmt
        : (supplyAmt * vault.totalShares) / vault.lenderAssets;

  const doSupply = async () => {
    if (!supplyAmt) return;
    const res = await approveAndSend({
      approvals: { token: deployment.MockUSDC, spender: deployment.DefiLendingVault, amount: supplyAmt, symbol: "USDC" },
      tx: { label: "Supply USDC", address: deployment.DefiLendingVault, abi: defiLendingVaultAbi, functionName: "supply", args: [supplyAmt] },
    });
    if (res) setSupplyText("");
  };

  /* ---- withdraw ---- */
  const shareAmt = vault && withdrawAmt ? sharesForWithdraw(withdrawAmt, vault.totalShares, vault.lenderAssets, userShares) : 0n;
  const receive = vault ? usdcForShares(shareAmt, vault.totalShares, vault.lenderAssets) : 0n;
  const allValue = vault ? usdcForShares(userShares, vault.totalShares, vault.lenderAssets) : 0n;

  const liquidityNote = () =>
    `Only ${formatUsdc(cash)} cash is available (the rest is lent out). Withdraw ${formatUsdc(cash)} or less, or wait for repayments.`;

  let withdrawReason: React.ReactNode;
  if (userShares === 0n) withdrawReason = "You have no supplied balance";
  else if (!withdrawAmt) withdrawReason = withdrawAmt === undefined ? "Enter a valid amount" : "Enter an amount";
  else if (shareAmt === 0n) withdrawReason = "Amount too small to redeem a share";
  else if (receive > cash) withdrawReason = liquidityNote();

  const doWithdraw = async (shares: bigint) => {
    const res = await send({
      label: "Withdraw USDC",
      address: deployment.DefiLendingVault,
      abi: defiLendingVaultAbi,
      functionName: "withdraw",
      args: [shares],
    });
    if (res) setWithdrawText("");
  };

  const allReason = userShares === 0n ? "You have no supplied balance" : allValue > cash ? liquidityNote() : undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Lend USDC</CardTitle>
        <CardDescription>
          Earn {formatBps(vault?.supplyAprBps)} APR from borrower interest. Withdraw any time cash is available.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 border-b border-border pb-4 text-sm">
          <div>
            <p className="text-xs leading-4 font-medium text-muted-foreground">Your deposit</p>
            <p className="text-xl leading-7 font-semibold tabular-nums">{formatUsdc(userValue)}</p>
          </div>
          <div>
            <p className="text-xs leading-4 font-medium text-muted-foreground">Vault shares</p>
            <p className="text-xl leading-7 font-semibold tabular-nums">{fmtShares(userShares)}</p>
          </div>
        </div>

        <Tabs defaultValue="supply">
          <TabsList className="w-full">
            <TabsTrigger value="supply">Supply</TabsTrigger>
            <TabsTrigger value="withdraw">Withdraw</TabsTrigger>
          </TabsList>

          <TabsContent value="supply" className="space-y-3 pt-3">
            <TokenAmountInput
              label="Amount to supply"
              value={supplyText}
              onChange={(t) => setSupplyText(t)}
              decimals={USDC_DECIMALS}
              max={account.usdc.balance}
              maxLabel="balance"
              symbol="USDC"
              disabled={busy}
            />
            <div className="space-y-1.5">
              <PreviewRow label="Wallet balance">{formatUsdc(account.usdc.balance)}</PreviewRow>
              <PreviewRow label="Shares minted">{supplyAmt ? fmtShares(expectedShares) : "—"}</PreviewRow>
            </div>
            <ActionButton onClick={doSupply} reason={supplyReason} pending={busy}>
              Approve &amp; supply
            </ActionButton>
          </TabsContent>

          <TabsContent value="withdraw" className="space-y-3 pt-3">
            <TokenAmountInput
              label="Amount to withdraw"
              value={withdrawText}
              onChange={(t) => setWithdrawText(t)}
              decimals={USDC_DECIMALS}
              max={allValue}
              maxLabel="your deposit"
              symbol="USDC"
              disabled={busy || userShares === 0n}
            />
            <div className="space-y-1.5">
              <PreviewRow label="Cash available in pool">{formatUsdc(cash)}</PreviewRow>
              <PreviewRow label="Shares burned">{shareAmt ? fmtShares(shareAmt) : "—"}</PreviewRow>
              <PreviewRow label="You receive">{shareAmt ? formatUsdc(receive) : "—"}</PreviewRow>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <ActionButton onClick={() => doWithdraw(shareAmt)} reason={withdrawReason} pending={busy}>
                Withdraw
              </ActionButton>
              <ActionButton variant="outline" onClick={() => doWithdraw(userShares)} reason={allReason} pending={busy}>
                Withdraw all
              </ActionButton>
            </div>
            <p className="text-[13px] leading-[18px] text-muted-foreground">
              Amounts convert to shares at the current exchange rate (rounded down); “Withdraw all” redeems every share.
            </p>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
