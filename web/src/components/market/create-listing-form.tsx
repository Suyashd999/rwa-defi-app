"use client";

import { useState } from "react";
import Link from "next/link";

import { rWAMarketplaceAbi } from "@/abi";
import { Field } from "@/components/app/field";
import { FormPanel } from "@/components/app/form-panel";
import { KeyValue } from "@/components/app/key-value";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Button } from "@/components/ui/button";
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
    <FormPanel
      title="Create listing"
      description="Sell tokens from your wallet at a fixed USDC price. Approves the marketplace for the listed amount, then lists. Buyers can fill part of it."
      preview={
        <>
          <KeyValue label="Fair value" value={fair !== undefined ? formatUsdc(fair, 4) : "—"} />
          <KeyValue label="Your price vs fair value" value={signedBps(premium)} />
          <KeyValue label="Full-fill proceeds" value={proceeds !== undefined ? formatUsdc(proceeds) : "—"} />
        </>
      }
      actions={
        <Button disabled={blocker !== undefined || isPending} onClick={() => void submit()}>
          {isPending ? "Confirming…" : "Approve & list"}
        </Button>
      }
      reason={
        blocker && (
          <span role="status">
            {blocker}{" "}
            {!account.kyc?.isVerified && (
              <Link href="/onboarding" className="link">
                Go to Onboarding
              </Link>
            )}
          </span>
        )
      }
    >
      <Field
        label="Asset"
        helper={
          <>
            Wallet balance: {formatToken(balance, 4)} {asset?.symbol}
            {alreadyListed > 0n && <> · {formatToken(alreadyListed, 4)} already listed</>}
          </>
        }
      >
        {(p) => (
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
            <SelectTrigger {...p} className="w-full" disabled={isPending}>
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
        )}
      </Field>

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

      <div className="flex flex-col gap-2">
        <TokenAmountInput
          label="Price per token"
          value={priceText}
          decimals={6}
          symbol="USDC"
          disabled={isPending}
          onChange={(t, p) => setPriceEdit({ text: t, parsed: p })}
        />
        {fair === undefined && (
          <p className="text-sm text-foreground-soft">Fair value unavailable (stale price): set a price manually.</p>
        )}
      </div>
    </FormPanel>
  );
}
