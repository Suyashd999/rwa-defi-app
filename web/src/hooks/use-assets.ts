"use client";

import { useMemo } from "react";
import { useReadContracts } from "wagmi";
import type { Address, Hex } from "viem";

import { riskEngineAbi, rWAAssetTokenAbi } from "@/abi";
import { ASSET_KEYS, KIND_LABELS, STATUS_LABELS, type AssetKey, type AssetStatusCode } from "@/lib/assets";
import { discountToFaceBps } from "@/lib/risk";
import { failureMessage, pick, type CallResult, type ReadCall } from "@/lib/multicall";
import { POLL_MS } from "@/lib/query";
import { useDeployment } from "@/hooks/use-deployment";

export type AssetConfig = {
  /** 0 = CashFlow, 1 = Commodity */
  kind: 0 | 1;
  kindLabel: (typeof KIND_LABELS)[number];
  listed: boolean;
  maxLtvBps: bigint;
  liqThresholdBps: bigint;
  liqBonusBps: bigint;
  discountRateBps: bigint;
  pdBps: bigint;
  lgdBps: bigint;
  /** seconds; 0 for cash-flow assets */
  maxPriceAge: bigint;
};

/** "ok" = fair value readable; "stale" = commodity price older than maxPriceAge; "unavailable" = other failure. */
export type FairValueStatus = "ok" | "stale" | "unavailable";

export type AssetInfo = {
  key: AssetKey;
  address: Address;
  name: string;
  symbol: string;
  /** 18dp */
  totalSupply: bigint;
  /** 18dp */
  maxSupply: bigint;
  /** USDC 6dp paid per 1e18 tokens at maturity (0 for gold) */
  faceValuePerToken: bigint;
  /** unix seconds (uint64 max for gold => formatDate shows "Never") */
  maturity: bigint;
  documentHash: Hex;
  status: AssetStatusCode;
  statusLabel: (typeof STATUS_LABELS)[number];
  /** unix seconds, 0 unless in grace */
  graceEndsAt: bigint;
  /** USDC 6dp escrowed for redemption */
  settlementPool: bigint;
  config: AssetConfig;
  /** USDC 6dp per 1 token (RiskEngine.fairValue). undefined if stale/unavailable. */
  fairValue: bigint | undefined;
  fairValueStatus: FairValueStatus;
  isStale: boolean;
  /** Commodity push price: USDC 6dp per token + unix seconds of last push (0 if never) */
  spot: { usdPerToken: bigint; updatedAt: bigint };
  /** (face - fairValue)/face in bps; undefined for gold (face 0) or when fair value unavailable */
  discountToFaceBps: bigint | undefined;
};

export type UseAssets = {
  assets: AssetInfo[];
  byKey: Partial<Record<AssetKey, AssetInfo>>;
  isLoading: boolean;
  error: Error | null;
  refetch: () => void;
};

const PER_ASSET = 13;

type ConfigTuple = readonly [number, boolean, number, number, number, number, number, number, number];
type SpotTuple = readonly [bigint, bigint];

/** The 13 per-asset reads (token state + RiskEngine config / fairValue / spot), in parse order. */
export function assetReadCalls(address: Address, deployment: { chainId: number; RiskEngine: Address }): ReadCall[] {
  const token = (functionName: string): ReadCall => ({
    address, abi: rWAAssetTokenAbi, functionName, chainId: deployment.chainId,
  });
  const risk = (functionName: string): ReadCall => ({
    address: deployment.RiskEngine, abi: riskEngineAbi, functionName, args: [address], chainId: deployment.chainId,
  });
  return [
    token("name"), token("symbol"), token("totalSupply"), token("maxSupply"),
    token("faceValuePerToken"), token("maturity"), token("documentHash"), token("status"),
    token("graceEndsAt"), token("settlementPool"),
    risk("config"), risk("fairValue"), risk("spot"),
  ];
}

export const ASSET_READS_PER_ASSET = PER_ASSET;

/** Parse the 13 results of `assetReadCalls` (same rules as useAssets). */
export function parseAssetReads(slice: readonly CallResult[], address: Address): Omit<AssetInfo, "key"> {
  const cfgRaw = pick<ConfigTuple>(slice, 10);
  const spotRaw = pick<SpotTuple>(slice, 12);
  const status = Number(pick<number>(slice, 7) ?? 0) as AssetStatusCode;
  const kind = (Number(cfgRaw?.[0] ?? 0) === 1 ? 1 : 0) as 0 | 1;
  const config: AssetConfig = {
    kind,
    kindLabel: KIND_LABELS[kind],
    listed: cfgRaw?.[1] ?? false,
    maxLtvBps: BigInt(cfgRaw?.[2] ?? 0),
    liqThresholdBps: BigInt(cfgRaw?.[3] ?? 0),
    liqBonusBps: BigInt(cfgRaw?.[4] ?? 0),
    discountRateBps: BigInt(cfgRaw?.[5] ?? 0),
    pdBps: BigInt(cfgRaw?.[6] ?? 0),
    lgdBps: BigInt(cfgRaw?.[7] ?? 0),
    maxPriceAge: BigInt(cfgRaw?.[8] ?? 0),
  };
  const fairValue = pick<bigint>(slice, 11);
  const fvErr = failureMessage(slice, 11);
  let fairValueStatus: FairValueStatus = "ok";
  if (fairValue === undefined) {
    fairValueStatus = /stale/i.test(fvErr ?? "") || (kind === 1 && config.listed) ? "stale" : "unavailable";
  }
  const face = pick<bigint>(slice, 4) ?? 0n;
  return {
    address,
    name: pick<string>(slice, 0) ?? "",
    symbol: pick<string>(slice, 1) ?? "",
    totalSupply: pick<bigint>(slice, 2) ?? 0n,
    maxSupply: pick<bigint>(slice, 3) ?? 0n,
    faceValuePerToken: face,
    maturity: BigInt(pick<bigint | number>(slice, 5) ?? 0),
    documentHash: pick<Hex>(slice, 6) ?? "0x",
    status,
    statusLabel: STATUS_LABELS[status] ?? STATUS_LABELS[0],
    graceEndsAt: BigInt(pick<bigint | number>(slice, 8) ?? 0),
    settlementPool: pick<bigint>(slice, 9) ?? 0n,
    config,
    fairValue,
    fairValueStatus,
    isStale: fairValueStatus === "stale",
    spot: { usdPerToken: spotRaw?.[0] ?? 0n, updatedAt: BigInt(spotRaw?.[1] ?? 0) },
    discountToFaceBps: fairValue === undefined ? undefined : discountToFaceBps(face, fairValue),
  };
}

/** Reads both MVP assets + their risk config/fair value in one multicall, polled every 4s. */
export function useAssets(): UseAssets {
  const { deployment, isSupported } = useDeployment();

  const calls = useMemo<ReadCall[]>(
    () => ASSET_KEYS.flatMap((key) => assetReadCalls(deployment[key], deployment)),
    [deployment],
  );

  const q = useReadContracts({
    contracts: calls,
    allowFailure: true,
    query: { enabled: isSupported, refetchInterval: POLL_MS },
  });

  const assets = useMemo<AssetInfo[]>(() => {
    const data = q.data as readonly CallResult[] | undefined;
    if (!data) return [];
    return ASSET_KEYS.map((key, idx) => {
      const base = idx * PER_ASSET;
      return { key, ...parseAssetReads(data.slice(base, base + PER_ASSET), deployment[key]) };
    });
  }, [q.data, deployment]);

  const byKey = useMemo(() => {
    const m: Partial<Record<AssetKey, AssetInfo>> = {};
    for (const a of assets) m[a.key] = a;
    return m;
  }, [assets]);

  return {
    assets,
    byKey,
    isLoading: isSupported && q.isLoading,
    error: q.error,
    refetch: () => void q.refetch(),
  };
}
