"use client";

import { useState } from "react";

import { rWAAssetTokenAbi } from "@/abi";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useTx } from "@/hooks/use-tx";
import { formatToken, formatUsdc, TOKEN_DECIMALS, WAD } from "@/lib/format";

import type { HoldingRow } from "./compute";

/** Settled assets can be redeemed 1:face by any holder: RWAAssetToken.redeem(amount) burns tokens, pays USDC. */
export function RedeemButton({ h }: { h: HoldingRow }) {
  const [open, setOpen] = useState(false);
  const { info } = h;
  if (info.status !== 3 || h.wallet === 0n) return null;
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        Redeem at par
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>{open && <RedeemForm h={h} onClose={() => setOpen(false)} />}</DialogContent>
      </Dialog>
    </>
  );
}

function RedeemForm({ h, onClose }: { h: HoldingRow; onClose: () => void }) {
  const { send, isPending } = useTx();
  const { info } = h;
  const [text, setText] = useState("");
  const [amount, setAmount] = useState<bigint | undefined>();

  const paid = amount !== undefined ? (amount * info.faceValuePerToken) / WAD : undefined;

  let blocker: string | undefined;
  if (amount === undefined || amount === 0n) blocker = "Enter an amount.";
  else if (amount > h.wallet) blocker = "Amount exceeds your wallet balance.";
  else if (paid !== undefined && paid > info.settlementPool) blocker = "Settlement pool cannot cover this redemption.";

  async function submit() {
    if (amount === undefined || blocker) return;
    const res = await send({
      label: `Redeem ${h.symbol}`,
      address: info.address,
      abi: rWAAssetTokenAbi,
      functionName: "redeem",
      args: [amount],
    });
    if (res) onClose();
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Redeem {h.symbol} at par</DialogTitle>
        <DialogDescription>
          {h.symbol} has settled. Burn tokens from your wallet and receive {formatUsdc(info.faceValuePerToken, 4)} USDC
          each. Tokens locked as vault collateral are redeemed with &ldquo;Settle collateral&rdquo; on the Vault tab.
        </DialogDescription>
      </DialogHeader>
      <TokenAmountInput
        label={`Amount (${h.symbol})`}
        value={text}
        decimals={TOKEN_DECIMALS}
        max={h.wallet}
        maxLabel="wallet balance"
        symbol={h.symbol}
        disabled={isPending}
        onChange={(t, p) => {
          setText(t);
          setAmount(p);
        }}
      />
      <dl className="space-y-1 rounded-lg bg-muted p-3 text-sm">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Wallet balance</dt>
          <dd className="tabular-nums">{formatToken(h.wallet, 4)} {h.symbol}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">You receive</dt>
          <dd className="font-medium tabular-nums">{paid !== undefined ? formatUsdc(paid) : "—"}</dd>
        </div>
      </dl>
      {blocker && (
        <p className="text-[13px] text-muted-foreground" role="status">
          {blocker}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={isPending}>
          Cancel
        </Button>
        <Button onClick={() => void submit()} disabled={blocker !== undefined || isPending}>
          {isPending ? "Confirming…" : "Redeem"}
        </Button>
      </DialogFooter>
    </>
  );
}
