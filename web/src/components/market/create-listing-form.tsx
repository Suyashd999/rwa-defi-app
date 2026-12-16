"use client";

import { useId, useState } from "react";
import Link from "next/link";

import { rWAMarketplaceAbi } from "@/abi";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { UseAccountData } from "@/hooks/use-account-data";
import type { AnyAssetAccount } from "@/hooks/use-all-assets";
import type { AssetInfo } from "@/hooks/use-assets";
import { useDeployment } from "@/hooks/use-deployment";
import { useApproveAndSend } from "@/hooks/use-tx";
import { ASSET_KEYS, ASSET_LABELS, type AssetKey } from "@/lib/assets";
import { formatToken, formatUsdc, toInputString } from "@/lib/format";
import { premiumToFairBps } from "@/lib/risk";

import { buyCost, signedBps } from "./math";
import { assetLabel, listBlockForStatus, type MarketAsset } from "./onboarded";
import type { Listing } from "./use-listings";

/**
 * Create a listing. The marketplace pulls tokens straight from the seller at fill time, so we approve it for
 * (this amount + everything already listed on the same asset), otherwise a smaller approve() would silently
 * under-fund the seller's other listings.
 */
export function CreateListingForm({
  byKey,
  account,
  listings,
  onboardedAssets = [],
  onboardedAccounts = {},
  preselect,
}: {
  byKey: Partial<Record<AssetKey, AssetInfo>>;
  account: UseAccountData;
  listings: Listing[];
  /** onboarded work-order tokens (useAllAssets, source "onboarding"); offered when the wallet holds them */
  onboardedAssets?: MarketAsset[];
  /** connected wallet's balances on every asset (useAccountAssets().byAddress, lowercase keys) */
  onboardedAccounts?: Record<string, AnyAssetAccount>;
  /** lowercase asset address to preselect (from `?asset=`) */
  preselect?: string;
}) {
  const { deployment } = useDeployment();
  const { approveAndSend, isPending } = useApproveAndSend();
  const selectId = useId();

  // Seed assets are always offered (unchanged); onboarded tokens only when the wallet holds some.
  const held = onboardedAssets.filter(
    (a) => (onboardedAccounts[a.address.toLowerCase()]?.walletBalance ?? 0n) > 0n || a.address.toLowerCase() === preselect,
  );
  const items: Record<string, string> = {};
  for (const k of ASSET_KEYS) items[k] = ASSET_LABELS[k];
  for (const a of held) items[a.address.toLowerCase()] = assetLabel(a);

  const [chosen, setChosen] = useState<string | null>(null);
  // `?asset=` preselects an onboarded token the wallet holds; otherwise INV-ACME as before.
  const key = chosen && items[chosen] ? chosen : preselect && items[preselect] ? preselect : "INV_ACME";
  const seedKey = (ASSET_KEYS as readonly string[]).includes(key) ? (key as AssetKey) : null;
  const onboardedAsset = seedKey ? undefined : held.find((a) => a.address.toLowerCase() === key);

  const [amountText, setAmountText] = useState("");
  const [amount, setAmount] = useState<bigint | undefined>();
  const [priceEdit, setPriceEdit] = useState<{ text: string; parsed: bigint | undefined } | null>(null);

  const asset: MarketAsset | undefined = seedKey ? byKey[seedKey] : onboardedAsset;
  const balance = seedKey
    ? (account.byKey[seedKey]?.walletBalance ?? 0n)
    : (onboardedAccounts[key]?.walletBalance ?? 0n);
  const fair = asset?.fairValue;
  // Price defaults to the live fair value until the user edits it.
  const priceText = priceEdit ? priceEdit.text : fair !== undefined ? toInputString(fair, 6) : "";
  const price = priceEdit ? priceEdit.parsed : fair;
  const premium = price !== undefined && fair !== undefined ? premiumToFairBps(price, fair) : undefined;
  const proceeds = amount !== undefined && price !== undefined && amount > 0n ? buyCost(amount, price) : undefined;

  const me = account.address?.toLowerCase();
  const alreadyListed = listings
    .filter((l) => (seedKey ? l.assetKey === seedKey : l.asset.toLowerCase() === key) && l.seller.toLowerCase() === me)
    .reduce((s, l) => s + l.remaining, 0n);

  const statusBlock = listBlockForStatus(asset);
  let blocker: string | undefined;
  if (!asset) blocker = "Loading asset…";
  else if (statusBlock) blocker = statusBlock;
  else if (!account.kyc?.isVerified) blocker = "Identity verification required to list (see Onboarding).";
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
          <Label htmlFor={selectId}>Asset</Label>
          <Select
            value={key}
            items={items}
            onValueChange={(v) => {
              if (v && v in items) {
                setChosen(v);
                setPriceEdit(null);
                setAmountText("");
                setAmount(undefined);
              }
            }}
          >
            <SelectTrigger id={selectId} className="w-full" disabled={isPending} aria-label="Asset to list">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(items).map(([k, label]) => (
                <SelectItem key={k} value={k}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-[13px] leading-[18px] text-muted-foreground">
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
        <p className="-mt-2 text-[13px] leading-[18px] text-muted-foreground">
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
          <p className="text-[13px] leading-[18px] text-muted-foreground" role="status">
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
