"use client";

import { useState } from "react";
import Link from "next/link";

import { rWAMarketplaceAbi } from "@/abi";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { GuardWarning } from "@/components/onboarding-shared";
import { useApproveAndSend } from "@/hooks/use-tx";
import type { KycInfo } from "@/hooks/use-account-data";
import { useDeployment } from "@/hooks/use-deployment";
import { useApplication, useBaseGuardCtx } from "@/hooks/use-onboarding";
import { formatToken, formatUsdc, shortAddr } from "@/lib/format";
import { guards, type GuardResult } from "@/lib/onboarding-guards";
import { premiumToFairBps } from "@/lib/risk";

import { buyCost, signedBps } from "./math";
import { isOnboarded, listingStateOf, tokenStateOf, type MarketAsset } from "./onboarded";
import type { Listing } from "./use-listings";

export type BuyDialogProps = {
  listing: Listing | null;
  asset: MarketAsset | undefined;
  onClose: () => void;
  isConnected: boolean;
  isOwn: boolean;
  kyc: KycInfo | undefined;
  /** buyer's USDC balance (6dp) */
  usdcBalance: bigint;
};

/** Partial-fill buy: validates KYC + balance, then approves USDC (if needed) and calls marketplace.buy. */
export function BuyDialog(props: BuyDialogProps) {
  const { listing, onClose, asset } = props;
  return (
    <Dialog open={listing !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {listing &&
          (isOnboarded(asset) && asset ? (
            <OnboardedBuyForm key={listing.id.toString()} {...props} listing={listing} asset={asset} />
          ) : (
            <BuyForm key={listing.id.toString()} {...props} listing={listing} />
          ))}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Onboarded work-order tokens: `guards.buy` (spec 6.8) on top of the seed checks. The marketplace checks
 * neither token status nor price and does not escrow, so the UI blocks stale / unfillable listings and warns
 * on overdue, grace and above-fair-value prices. Seed assets keep the original form untouched.
 */
function OnboardedBuyForm(props: BuyDialogProps & { listing: Listing; asset: MarketAsset }) {
  const { listing, asset } = props;
  const base = useBaseGuardCtx();
  const { application, isLoading } = useApplication(asset.provenance?.applicationId);
  const guardFor = (amount: bigint | undefined): GuardResult => {
    if (!application) return { ok: false, reason: isLoading ? "Loading application…" : "Application not found." };
    return guards.buy(application, {
      ...base,
      token: tokenStateOf(asset),
      listing: listingStateOf(listing),
      amount,
      usdcBalance: props.usdcBalance,
    });
  };
  return <BuyForm {...props} guardFor={guardFor} />;
}

function BuyForm({
  listing, asset, onClose, isConnected, isOwn, kyc, usdcBalance, guardFor,
}: BuyDialogProps & { listing: Listing; guardFor?: (amount: bigint | undefined) => GuardResult }) {
  const { deployment } = useDeployment();
  const { approveAndSend, isPending } = useApproveAndSend();
  const [text, setText] = useState("");
  const [amount, setAmount] = useState<bigint | undefined>();

  const symbol = asset?.symbol || listing.assetKey || "token";
  const cost = amount !== undefined && amount > 0n ? buyCost(amount, listing.pricePerToken) : undefined;
  const premium = asset?.fairValue !== undefined ? premiumToFairBps(listing.pricePerToken, asset.fairValue) : undefined;

  let blocker: string | undefined;
  if (!isConnected) blocker = "Connect your wallet to buy.";
  else if (isOwn) blocker = "This is your own listing.";
  else if (!kyc?.isVerified) blocker = "Identity verification required to trade (see Onboarding).";
  else if (amount === undefined || amount === 0n) blocker = "Enter an amount.";
  else if (amount > listing.remaining) blocker = "Amount exceeds what is left in this listing.";
  else if (cost !== undefined && cost > usdcBalance) blocker = `Insufficient USDC (balance ${formatUsdc(usdcBalance)}).`;
  // Onboarded assets: the shared guard decides (same order as the contract-facing checks), plus warnings.
  const guard = guardFor && isConnected && !isOwn ? guardFor(amount) : undefined;
  if (guard && !guard.ok) blocker = guard.reason;
  const warning = guard?.ok ? guard.warning : undefined;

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

      <dl className="space-y-1.5 rounded-lg bg-muted/50 p-3 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">Cost (rounded up)</dt>
          <dd className="text-base font-semibold tabular-nums">{cost !== undefined ? formatUsdc(cost, 6) : "—"}</dd>
        </div>
        <div className="flex justify-between gap-3">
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
        <p className="text-[13px] leading-[18px] text-muted-foreground" role="status">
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

      <GuardWarning warning={warning} />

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
