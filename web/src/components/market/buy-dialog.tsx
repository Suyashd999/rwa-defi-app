"use client";

import { useState } from "react";
import Link from "next/link";

import { rWAMarketplaceAbi } from "@/abi";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useApproveAndSend } from "@/hooks/use-tx";
import type { AssetInfo } from "@/hooks/use-assets";
import type { KycInfo } from "@/hooks/use-account-data";
import { useDeployment } from "@/hooks/use-deployment";
import { formatToken, formatUsdc, shortAddr } from "@/lib/format";
import { premiumToFairBps } from "@/lib/risk";

import { buyCost, signedBps } from "./math";
import type { Listing } from "./use-listings";

export type BuyDialogProps = {
  listing: Listing | null;
  asset: AssetInfo | undefined;
  onClose: () => void;
  isConnected: boolean;
  isOwn: boolean;
  kyc: KycInfo | undefined;
  /** buyer's USDC balance (6dp) */
  usdcBalance: bigint;
};

/** Partial-fill buy: validates KYC + balance, then approves USDC (if needed) and calls marketplace.buy. */
export function BuyDialog(props: BuyDialogProps) {
  const { listing, onClose } = props;
  return (
    <Dialog open={listing !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>{listing && <BuyForm key={listing.id.toString()} {...props} listing={listing} />}</DialogContent>
    </Dialog>
  );
}

function BuyForm({
  listing, asset, onClose, isConnected, isOwn, kyc, usdcBalance,
}: BuyDialogProps & { listing: Listing }) {
  const { deployment } = useDeployment();
  const { approveAndSend, isPending } = useApproveAndSend();
  const [text, setText] = useState("");
  const [amount, setAmount] = useState<bigint | undefined>();

  const symbol = asset?.symbol ?? listing.assetKey;
  const cost = amount !== undefined && amount > 0n ? buyCost(amount, listing.pricePerToken) : undefined;
  const premium = asset?.fairValue !== undefined ? premiumToFairBps(listing.pricePerToken, asset.fairValue) : undefined;

  let blocker: string | undefined;
  if (!isConnected) blocker = "Connect your wallet to buy.";
  else if (isOwn) blocker = "This is your own listing.";
  else if (!kyc?.isVerified) blocker = "Identity verification required to trade (see Onboarding).";
  else if (amount === undefined || amount === 0n) blocker = "Enter an amount.";
  else if (amount > listing.remaining) blocker = "Amount exceeds what is left in this listing.";
  else if (cost !== undefined && cost > usdcBalance) blocker = `Insufficient USDC (balance ${formatUsdc(usdcBalance)}).`;

  async function submit() {
    if (amount === undefined || cost === undefined || blocker) return;
    const res = await approveAndSend({
      approvals: { token: deployment.MockUSDC, spender: deployment.RWAMarketplace, amount: cost, symbol: "USDC" },
      tx: {
        label: `Buy ${symbol}`,
        address: deployment.RWAMarketplace,
        abi: rWAMarketplaceAbi,
        functionName: "buy",
        args: [listing.id, amount],
      },
    });
    if (res) onClose();
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          Buy {symbol} · listing #{listing.id.toString()}
        </DialogTitle>
        <DialogDescription>
          Seller {shortAddr(listing.seller)} · {formatToken(listing.remaining, 4)} {symbol} available at{" "}
          {formatUsdc(listing.pricePerToken, 4)}
          {premium !== undefined && <> ({signedBps(premium)} vs fair value)</>}.
        </DialogDescription>
      </DialogHeader>

      <TokenAmountInput
        label={`Amount (${symbol})`}
        value={text}
        decimals={18}
        max={listing.remaining}
        maxLabel="available"
        symbol={symbol}
        disabled={isPending}
        onChange={(t, p) => {
          setText(t);
          setAmount(p);
        }}
      />

      <dl className="space-y-1 rounded-lg bg-muted/40 p-3 text-sm">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Cost (rounded up)</dt>
          <dd className="font-medium tabular-nums">{cost !== undefined ? formatUsdc(cost, 6) : "—"}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Your USDC</dt>
          <dd className="tabular-nums">{formatUsdc(usdcBalance)}</dd>
        </div>
        {asset?.fairValue !== undefined && (
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Fair value / token</dt>
            <dd className="tabular-nums">
              {formatUsdc(asset.fairValue, 4)} (price {signedBps(premium)})
            </dd>
          </div>
        )}
      </dl>

      {blocker && (
        <p className="text-xs text-amber-400" role="status">
          {blocker}{" "}
          {!isOwn && isConnected && !kyc?.isVerified && (
            <Link href="/onboarding" className="underline underline-offset-2">
              Go to Onboarding
            </Link>
          )}
          {cost !== undefined && cost > usdcBalance && (
            <Link href="/onboarding" className="underline underline-offset-2">
              Get test USDC
            </Link>
          )}
        </p>
      )}

      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={isPending}>
          Cancel
        </Button>
        <Button onClick={() => void submit()} disabled={blocker !== undefined || isPending}>
          {isPending ? "Confirming…" : "Approve & buy"}
        </Button>
      </DialogFooter>
    </>
  );
}
