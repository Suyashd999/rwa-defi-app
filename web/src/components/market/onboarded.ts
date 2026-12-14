import type { Provenance } from "@/hooks/use-all-assets";
import type { AssetInfo } from "@/hooks/use-assets";
import type { AssetKey } from "@/lib/assets";
import { formatToken, formatUsdc } from "@/lib/format";
import type { ListingState, TokenState } from "@/lib/onboarding-guards";

/**
 * Any asset the market can show: a seed asset (`AssetInfo` from `useAssets`, behaviour unchanged for the demo)
 * or an onboarded work-order token (`AnyAssetInfo` from `useAllAssets`, `source === "onboarding"`).
 */
export type MarketAsset = Omit<AssetInfo, "key"> & {
  key: AssetKey | null;
  source?: "seed" | "onboarding";
  provenance?: Provenance;
  isOperator?: boolean;
};

export const isOnboarded = (a: MarketAsset | undefined): boolean => !!a && a.source === "onboarding";

/** Listing fields the onboarded-asset checks need (a subset of `Listing`). */
export type ListingFunding = {
  id: bigint;
  seller: `0x${string}`;
  remaining: bigint;
  pricePerToken: bigint;
  sellerBalance: bigint;
  sellerAllowance: bigint;
};

/**
 * Order-book status of a listing on an ONBOARDED asset (spec 6.8). Seed assets never use this.
 * - stale: the token is Settled / Defaulted, so the listing is hidden behind "Show stale listings";
 * - unfillable: the seller no longer holds / has approved the full remaining amount (greyed, sorted last).
 * The texts match `guards.buy` so the row and the buy dialog say the same thing.
 */
export type ListingAvailability =
  | { kind: "ok" }
  | { kind: "stale"; reason: string }
  | { kind: "unfillable"; reason: string }
  | { kind: "loading"; reason: string };

export function listingAvailability(l: ListingFunding, asset: MarketAsset | undefined, fundingKnown: boolean): ListingAvailability {
  if (!asset) return { kind: "loading", reason: "Loading asset…" };
  if (asset.status === 3) return { kind: "stale", reason: "Token settled: holders redeem at par; this listing is stale" };
  if (asset.status === 2)
    return { kind: "stale", reason: `Token defaulted: fair value ${formatUsdc(asset.fairValue, 4)}; this listing is stale` };
  if (!fundingKnown) return { kind: "loading", reason: "Checking the seller's balance and approval…" };
  if (l.sellerBalance < l.remaining)
    return { kind: "unfillable", reason: `Seller holds only ${formatToken(l.sellerBalance)}; listing cannot be filled` };
  if (l.sellerAllowance < l.remaining)
    return { kind: "unfillable", reason: "Seller's approval is below this amount; listing cannot be filled" };
  return { kind: "ok" };
}

/** Token state for `guards.buy`, built from the asset reads the market already has. */
export function tokenStateOf(a: MarketAsset): TokenState {
  return {
    status: a.status,
    graceEndsAt: a.graceEndsAt,
    fairValue: a.fairValue,
    isOperator: a.isOperator ?? false,
    // Not needed by the buy guard; the market never offers token-admin or payment actions.
    isTokenAdmin: false,
    onboardingIsOperator: false,
  };
}

export function listingStateOf(l: ListingFunding): ListingState {
  return {
    id: l.id,
    seller: l.seller,
    remaining: l.remaining,
    pricePerToken: l.pricePerToken,
    sellerBalance: l.sellerBalance,
    sellerAllowance: l.sellerAllowance,
  };
}

/** Reason an onboarded token cannot be listed (null when listing is allowed). */
export function listBlockForStatus(a: MarketAsset | undefined): string | null {
  if (!a || !isOnboarded(a)) return null;
  if (a.status === 3) return "Token settled: holders redeem at par, so a listing would be stale.";
  if (a.status === 2) return "Token defaulted: a listing would be stale.";
  return null;
}

/** Display label for an asset in selects and tables: "INV-ACME" style symbol plus the work-order reference. */
export function assetLabel(a: MarketAsset): string {
  if (a.provenance) return `${a.symbol} · ${a.provenance.workOrderRef}`;
  return a.symbol;
}
