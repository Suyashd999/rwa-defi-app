"use client";

import { useState } from "react";
import Link from "next/link";

import { rWAMarketplaceAbi } from "@/abi";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { UseAccountData } from "@/hooks/use-account-data";
import type { AssetInfo } from "@/hooks/use-assets";
import { useDeployment } from "@/hooks/use-deployment";
import { useApproveAndSend } from "@/hooks/use-tx";
import { ASSET_KEYS, ASSET_LABELS, type AssetKey } from "@/lib/assets";
import { formatToken, formatUsdc, toInputString } from "@/lib/format";
import { premiumToFairBps } from "@/lib/risk";

import { buyCost, signedBps } from "./math";
import type { Listing } from "./use-listings";

const ITEMS = Object.fromEntries(ASSET_KEYS.map((k) => [k, ASSET_LABELS[k]])) as Record<AssetKey, string>;

/**
 * Create a listing. The marketplace pulls tokens straight from the seller at fill time, so we approve it for
 * (this amount + everything already listed on the same asset), otherwise a smaller approve() would silently
 * under-fund the seller's other listings.
 */
export function CreateListingForm({
  byKey,
  account,
  listings,
}: {
  byKey: Partial<Record<AssetKey, AssetInfo>>;
  account: UseAccountData;
  listings: Listing[];
}) {
  const { deployment } = useDeployment();
  const { approveAndSend, isPending } = useApproveAndSend();

  const [key, setKey] = useState<AssetKey>("INV_ACME");
  const [amountText, setAmountText] = useState("");
  const [amount, setAmount] = useState<bigint | undefined>();
  const [priceEdit, setPriceEdit] = useState<{ text: string; parsed: bigint | undefined } | null>(null);

  const asset = byKey[key];
  const balance = account.byKey[key]?.walletBalance ?? 0n;
  const fair = asset?.fairValue;
  // Price defaults to the live fair value until the user edits it.
  const priceText = priceEdit ? priceEdit.text : fair !== undefined ? toInputString(fair, 6) : "";
  const price = priceEdit ? priceEdit.parsed : fair;
  const premium = price !== undefined && fair !== undefined ? premiumToFairBps(price, fair) : undefined;
  const proceeds = amount !== undefined && price !== undefined && amount > 0n ? buyCost(amount, price) : undefined;

  const me = account.address?.toLowerCase();
  const alreadyListed = listings
    .filter((l) => l.assetKey === key && l.seller.toLowerCase() === me)
    .reduce((s, l) => s + l.remaining, 0n);

  let blocker: string | undefined;
  if (!account.kyc?.isVerified) blocker = "Identity verification required to list (see Onboarding).";
  else if (amount === undefined || amount === 0n) blocker = "Enter an amount to sell.";
  else if (amount > balance) blocker = "Amount exceeds your wallet balance.";
  else if (price === undefined || price === 0n) blocker = "Enter a price per token.";

  async function submit() {
    if (blocker || amount === undefined || price === undefined || !asset) return;
    const res = await approveAndSend({
      approvals: {
        token: asset.address,
        spender: deployment.RWAMarketplace,
        amount: amount + alreadyListed,
        symbol: asset.symbol,
      },
      tx: {
        label: `List ${asset.symbol}`,
        address: deployment.RWAMarketplace,
        abi: rWAMarketplaceAbi,
        functionName: "list",
        args: [asset.address, amount, price],
      },
    });
    if (res) {
      setAmountText("");
      setAmount(undefined);
      setPriceEdit(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create listing</CardTitle>
        <CardDescription>
          Sell tokens from your wallet at a fixed USDC price. Approves the marketplace for the listed amount, then
          lists. Buyers can fill part of it.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label>Asset</Label>
          <Select
            value={key}
            items={ITEMS}
            onValueChange={(v) => {
              if (v && (ASSET_KEYS as readonly string[]).includes(v)) {
                setKey(v as AssetKey);
                setPriceEdit(null);
                setAmountText("");
                setAmount(undefined);
              }
            }}
          >
            <SelectTrigger className="w-full" disabled={isPending}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ASSET_KEYS.map((k) => (
                <SelectItem key={k} value={k}>
                  {ASSET_LABELS[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Wallet balance: {formatToken(balance, 4)} {asset?.symbol}
            {alreadyListed > 0n && <> · {formatToken(alreadyListed, 4)} already listed</>}
          </p>
        </div>

        <TokenAmountInput
          label="Amount"
          value={amountText}
          decimals={18}
          max={balance}
          maxLabel="balance"
          symbol={asset?.symbol}
          disabled={isPending}
          onChange={(t, p) => {
            setAmountText(t);
            setAmount(p);
          }}
        />

        <TokenAmountInput
          label="Price per token"
          value={priceText}
          decimals={6}
          symbol="USDC"
          disabled={isPending}
          onChange={(t, p) => setPriceEdit({ text: t, parsed: p })}
        />
        <p className="-mt-2 text-xs text-muted-foreground">
          {fair !== undefined ? (
            <>
              Fair value {formatUsdc(fair, 4)}
              {premium !== undefined && <> · your price is {signedBps(premium)} vs fair</>}
            </>
          ) : (
            "Fair value unavailable (stale price): set a price manually."
          )}
          {proceeds !== undefined && <> · full-fill proceeds {formatUsdc(proceeds)}</>}
        </p>

        {blocker && (
          <p className="text-xs text-amber-400" role="status">
            {blocker}{" "}
            {!account.kyc?.isVerified && (
              <Link href="/onboarding" className="underline underline-offset-2">
                Go to Onboarding
              </Link>
            )}
          </p>
        )}
        <Button className="w-full" disabled={blocker !== undefined || isPending} onClick={() => void submit()}>
          {isPending ? "Confirming…" : "Approve & list"}
        </Button>
      </CardContent>
    </Card>
  );
}
