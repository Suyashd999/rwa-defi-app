"use client";

import { useMemo } from "react";
import { useReadContract, useReadContracts } from "wagmi";
import type { Address } from "viem";

import { rWAAssetTokenAbi, rWAMarketplaceAbi } from "@/abi";
import { assetKeyByAddress, type AssetKey } from "@/lib/assets";
import { pick, type CallResult, type ReadCall } from "@/lib/multicall";
import { POLL_MS } from "@/lib/query";
import { useDeployment } from "@/hooks/use-deployment";

/** Only the most recent N listing ids are scanned (keeps the multicall bounded on a long-lived market). */
export const MAX_SCAN = 200n;

export type Listing = {
  id: bigint;
  seller: Address;
  asset: Address;
  /** seed asset key; null for an onboarded work-order token (resolved through `useAllAssets().byAddress`) */
  assetKey: AssetKey | null;
  /** 18dp tokens still for sale */
  remaining: bigint;
  /** USDC 6dp per 1e18 tokens */
  pricePerToken: bigint;
  /** seller's current token balance (18dp) */
  sellerBalance: bigint;
  /** seller's allowance to the marketplace (18dp) */
  sellerAllowance: bigint;
  /** false when balance or allowance < remaining: the order book hides these (the seller still sees them) */
  funded: boolean;
  /** true once the seller's balance and allowance have been read (before that `funded` is false) */
  fundingKnown: boolean;
};

export type UseListings = {
  /** every live listing (seller != 0, remaining > 0) on a known asset (seed or onboarded), funded or not; newest first */
  listings: Listing[];
  nextId: bigint | undefined;
  isLoading: boolean;
  error: Error | null;
  refetch: () => void;
};

const ZERO = "0x0000000000000000000000000000000000000000";

/**
 * Reads RWAMarketplace.nextId + listings(i) (multicall), then each seller's token balance and allowance
 * to the marketplace. Deleted (seller == 0), empty (remaining == 0) and unknown-asset listings are dropped.
 * `onboarded` (lowercase address -> asset, from `useAllAssets().byAddress`) makes listings on onboarded
 * work-order tokens known; seed assets are always resolved from the deployment as before.
 */
export function useListings(onboarded?: Record<string, unknown>): UseListings {
  const { deployment, isSupported } = useDeployment();
  const cid = deployment.chainId;
  const market = deployment.RWAMarketplace;

  const nextIdQ = useReadContract({
    address: market,
    abi: rWAMarketplaceAbi,
    functionName: "nextId",
    chainId: cid,
    query: { enabled: isSupported, refetchInterval: POLL_MS },
  });
  const nextId = nextIdQ.data as bigint | undefined;

  const ids = useMemo<bigint[]>(() => {
    if (nextId === undefined) return [];
    const start = nextId > MAX_SCAN ? nextId - MAX_SCAN : 0n;
    const out: bigint[] = [];
    for (let i = start; i < nextId; i++) out.push(i);
    return out;
  }, [nextId]);

  const listingCalls = useMemo<ReadCall[]>(
    () =>
      ids.map((id) => ({
        address: market, abi: rWAMarketplaceAbi, functionName: "listings", args: [id], chainId: cid,
      })),
    [ids, market, cid],
  );
  const listingsQ = useReadContracts({
    contracts: listingCalls,
    allowFailure: true,
    query: { enabled: isSupported && ids.length > 0, refetchInterval: POLL_MS },
  });

  type Raw = { id: bigint; seller: Address; asset: Address; assetKey: AssetKey | null; remaining: bigint; pricePerToken: bigint };
  const knownOnboarded = useMemo(() => Object.keys(onboarded ?? {}).sort().join(","), [onboarded]);
  const raw = useMemo<Raw[]>(() => {
    const d = listingsQ.data as readonly CallResult[] | undefined;
    if (!d) return [];
    const known = new Set(knownOnboarded ? knownOnboarded.split(",") : []);
    const out: Raw[] = [];
    ids.forEach((id, i) => {
      const t = pick<readonly [Address, Address, bigint, bigint]>(d, i);
      if (!t) return;
      const [seller, asset, remaining, pricePerToken] = t;
      if (seller === ZERO || remaining === 0n) return;
      const assetKey = assetKeyByAddress(deployment, asset) ?? null;
      if (!assetKey && !known.has(asset.toLowerCase())) return;
      out.push({ id, seller, asset, assetKey, remaining, pricePerToken });
    });
    return out;
  }, [listingsQ.data, ids, deployment, knownOnboarded]);

  const fundingCalls = useMemo<ReadCall[]>(
    () =>
      raw.flatMap((l) => [
        { address: l.asset, abi: rWAAssetTokenAbi, functionName: "balanceOf", args: [l.seller], chainId: cid },
        { address: l.asset, abi: rWAAssetTokenAbi, functionName: "allowance", args: [l.seller, market], chainId: cid },
      ]),
    [raw, market, cid],
  );
  const fundingQ = useReadContracts({
    contracts: fundingCalls,
    allowFailure: true,
    query: { enabled: isSupported && raw.length > 0, refetchInterval: POLL_MS },
  });

  const listings = useMemo<Listing[]>(() => {
    const d = fundingQ.data as readonly CallResult[] | undefined;
    // Until funding is known, assume unfunded (never show a possibly-unfillable listing).
    const out = raw.map<Listing>((l, i) => {
      const sellerBalance = pick<bigint>(d, i * 2) ?? 0n;
      const sellerAllowance = pick<bigint>(d, i * 2 + 1) ?? 0n;
      return {
        ...l,
        sellerBalance,
        sellerAllowance,
        funded: d !== undefined && sellerBalance >= l.remaining && sellerAllowance >= l.remaining,
        fundingKnown: d !== undefined && pick<bigint>(d, i * 2) !== undefined && pick<bigint>(d, i * 2 + 1) !== undefined,
      };
    });
    return out.sort((a, b) => (a.id < b.id ? 1 : -1));
  }, [raw, fundingQ.data]);

  return {
    listings,
    nextId,
    isLoading:
      isSupported &&
      (nextIdQ.isLoading || (ids.length > 0 && listingsQ.isLoading) || (raw.length > 0 && fundingQ.isLoading)),
    error: nextIdQ.error ?? listingsQ.error ?? fundingQ.error ?? null,
    refetch: () => {
      void nextIdQ.refetch();
      void listingsQ.refetch();
      void fundingQ.refetch();
    },
  };
}
