"use client";

import { useState } from "react";

import { rWAAssetTokenAbi } from "@/abi";
import { KeyValue } from "@/components/app/key-value";
import { Panel } from "@/components/app/panel";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useTx } from "@/hooks/use-tx";
import { formatToken, formatUsdc, TOKEN_DECIMALS, WAD } from "@/lib/format";

import type { HoldingRow } from "./compute";

/** Settled assets can be redeemed 1:face by any holder: RWAAssetToken.redeem(amount) burns tokens, pays USDC. */
export function RedeemButton({ h, className }: { h: HoldingRow; className?: string }) {
  const [open, setOpen] = useState(false);
  const { info } = h;
  if (info.status !== 3 || h.wallet === 0n) return null;
  return (
    <>
      <Button size="sm" className={className} onClick={() => setOpen(true)}>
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
      <Panel>
        <KeyValue label="Wallet balance" value={`${formatToken(h.wallet, 4)}\u00a0${h.symbol}`} />
        <KeyValue
          label="You receive"
          value={paid !== undefined ? formatUsdc(paid) : "—"}
          valueClassName="font-medium"
        />
      </Panel>
      {blocker && (
        <p className="text-sm text-warning" role="status">
          {blocker}
        </p>
      )}
      <DialogFooter>
        <Button variant="secondary" onClick={onClose} disabled={isPending}>
          Cancel
        </Button>
        <Button onClick={() => void submit()} disabled={blocker !== undefined || isPending}>
          {isPending ? "Confirming…" : "Redeem"}
        </Button>
      </DialogFooter>
    </>
  );
}
