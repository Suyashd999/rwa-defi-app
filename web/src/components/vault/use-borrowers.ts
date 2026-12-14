"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useReadContracts, usePublicClient } from "wagmi";
import { getAbiItem, getAddress, type Address, type PublicClient } from "viem";

import { defiLendingVaultAbi } from "@/abi";
import { ASSET_KEYS, type AssetKey } from "@/lib/assets";
import { pick, type CallResult, type ReadCall } from "@/lib/multicall";
import { POLL_MS } from "@/lib/query";
import { useDeployment } from "@/hooks/use-deployment";

/** Public RPCs (Base Sepolia) reject eth_getLogs ranges above 10k blocks. */
const CHUNK = 9_000n;
const PARALLEL = 4;

const borrowedEvent = getAbiItem({ abi: defiLendingVaultAbi, name: "Borrowed" });

export type BorrowerRow = {
  /** seed asset key; null for onboarded work-order tokens */
  key: AssetKey | null;
  asset: Address;
  user: Address;
  /** 18dp */
  collateral: bigint;
  /** 6dp, vault.debtOf */
  debt: bigint;
  /** 1e18; undefined when the asset price is stale/unavailable */
  hf: bigint | undefined;
};

export type UseBorrowers = {
  /** positions with debt > 0, sorted by HF ascending (unknown HF last) */
  rows: BorrowerRow[];
  isLoading: boolean;
  error: Error | null;
};

type Pair = { key: AssetKey | null; asset: Address; user: Address };
type Cache = { scannedTo: bigint; pairs: Map<string, Pair> };
const caches = new Map<string, Cache>();

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i] as T);
      }
    }),
  );
  return out;
}

/**
 * Discover borrowers from `Borrowed` events (deployBlock -> head, incremental), then multicall
 * positions / debtOf / healthFactor for each unique (asset, user).
 */
export function useBorrowers(): UseBorrowers {
  const { deployment, chainId, isSupported } = useDeployment();
  const client = usePublicClient({ chainId });

  const discovered = useQuery({
    queryKey: ["vault-borrowers", chainId, deployment.DefiLendingVault],
    enabled: isSupported && !!client,
    refetchInterval: 10_000,
    queryFn: async (): Promise<Pair[]> => {
      if (!client) return [];
      const cacheKey = `${chainId}:${deployment.DefiLendingVault}`;
      const head = await client.getBlockNumber();
      let cache = caches.get(cacheKey);
      if (!cache || head < cache.scannedTo) {
        cache = { scannedTo: BigInt(deployment.deployBlock) - 1n, pairs: new Map() };
      }
      if (head > cache.scannedTo) {
        const from = cache.scannedTo + 1n;
        const spans: Array<[bigint, bigint]> = [];
        for (let s = from; s <= head; s += CHUNK) spans.push([s, s + CHUNK - 1n > head ? head : s + CHUNK - 1n]);
        const logs = (
          await mapLimit(spans, PARALLEL, ([fromBlock, toBlock]) =>
            (client as PublicClient).getLogs({
              address: deployment.DefiLendingVault,
              event: borrowedEvent,
              fromBlock,
              toBlock,
            }),
          )
        ).flat();
        const pairs = new Map(cache.pairs);
        for (const log of logs) {
          const { asset, user, usdc } = log.args;
          if (!asset || !user || !usdc || usdc === 0n) continue; // collateral-only deposits carry no debt
          // Seed assets keep their key; any other asset the vault accepted (onboarded WO-n tokens) is tracked too.
          const key = ASSET_KEYS.find((k) => deployment[k].toLowerCase() === asset.toLowerCase()) ?? null;
          pairs.set(`${asset.toLowerCase()}:${user.toLowerCase()}`, {
            key,
            asset: getAddress(asset),
            user: getAddress(user),
          });
        }
        cache = { scannedTo: head, pairs };
        caches.set(cacheKey, cache);
      }
      return [...cache.pairs.values()];
    },
  });

  const pairs = discovered.data;

  const calls = useMemo<ReadCall[]>(() => {
    const out: ReadCall[] = [];
    for (const p of pairs ?? []) {
      const c = (functionName: string): ReadCall => ({
        address: deployment.DefiLendingVault,
        abi: defiLendingVaultAbi,
        functionName,
        args: [p.asset, p.user],
        chainId: deployment.chainId,
      });
      out.push(c("positions"), c("debtOf"), c("healthFactor"));
    }
    return out;
  }, [pairs, deployment]);

  const reads = useReadContracts({
    contracts: calls,
    allowFailure: true,
    query: { enabled: isSupported && calls.length > 0, refetchInterval: POLL_MS },
  });

  const rows = useMemo<BorrowerRow[]>(() => {
    const data = reads.data as readonly CallResult[] | undefined;
    if (!pairs || !data) return [];
    const out: BorrowerRow[] = [];
    pairs.forEach((p, i) => {
      const slice = data.slice(i * 3, i * 3 + 3);
      const pos = pick<readonly [bigint, bigint, bigint]>(slice, 0);
      const debt = pick<bigint>(slice, 1);
      if (!pos || debt === undefined || debt === 0n) return;
      out.push({ ...p, collateral: pos[0], debt, hf: pick<bigint>(slice, 2) });
    });
    return out.sort((a, b) => (a.hf ?? 2n ** 256n) < (b.hf ?? 2n ** 256n) ? -1 : 1);
  }, [pairs, reads.data]);

  return {
    rows,
    isLoading: isSupported && (discovered.isLoading || (calls.length > 0 && reads.isLoading)),
    error: discovered.error ?? reads.error ?? null,
  };
}
