"use client";

import { useQuery } from "@tanstack/react-query";
import { useAccount, usePublicClient } from "wagmi";
import { getAddress, parseEventLogs, zeroAddress, type Abi, type Address, type Hex, type Log, type PublicClient } from "viem";

import { defiLendingVaultAbi, mockUSDCAbi, rWAAssetTokenAbi, rWAMarketplaceAbi } from "@/abi";
import type { Deployment } from "@/config/contracts";
import { ASSET_KEYS, ASSET_LABELS, type AssetKey } from "@/lib/assets";
import { formatToken, formatUsdc, shortAddr } from "@/lib/format";
import { useDeployment } from "@/hooks/use-deployment";

/** Base Sepolia public RPC rejects eth_getLogs ranges > 10k blocks. */
const CHUNK = 9_000n;
const PARALLEL = 4;

export type ActivityKind =
  | "transfer-in" | "transfer-out" | "mint" | "burn"
  | "supply" | "withdraw" | "borrow" | "deposit-collateral" | "deposit-and-borrow" | "repay" | "auto-repay"
  | "liquidated" | "liquidator" | "collateral-settled" | "collateral-withdrawn"
  | "buy" | "list" | "cancel-listing"
  | "redeem" | "dividends-claimed";

export type ActivityContract = "USDC" | "INV_ACME" | "GOLD_1G" | "Vault" | "Marketplace";

export type ActivityItem = {
  /** `${txHash}-${logIndex}` — stable React key */
  id: string;
  kind: ActivityKind;
  /** Human label, e.g. "Bought 4,000.00 INV-ACME for $3,920.00" */
  label: string;
  contract: ActivityContract;
  asset?: AssetKey;
  blockNumber: bigint;
  logIndex: number;
  txHash: Hex;
  /** unix seconds (undefined if the block lookup failed) */
  timestamp?: bigint;
};

export type UseActivity = {
  /** Newest first (blockNumber desc, logIndex desc) */
  items: ActivityItem[];
  isLoading: boolean;
  isFetching: boolean;
  error: Error | null;
  refetch: () => void;
};

/* ------------------------------------------------------------ internals */

type RawLog = { contract: ActivityContract; abi: Abi; log: Log };

export type Parsed = {
  contract: ActivityContract;
  eventName: string;
  args: Record<string, unknown>;
  blockNumber: bigint;
  logIndex: number;
  txHash: Hex;
};

const same = (a: unknown, b: string): boolean => typeof a === "string" && a.toLowerCase() === b.toLowerCase();

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i] as T);
    }
  });
  await Promise.all(workers);
  return out;
}

function ranges(from: bigint, to: bigint): Array<[bigint, bigint]> {
  const out: Array<[bigint, bigint]> = [];
  for (let s = from; s <= to; s += CHUNK) {
    const e = s + CHUNK - 1n;
    out.push([s, e > to ? to : e]);
  }
  return out;
}

function sources(d: Deployment): Array<{ contract: ActivityContract; address: Address; abi: Abi }> {
  return [
    { contract: "USDC", address: d.MockUSDC, abi: mockUSDCAbi as Abi },
    { contract: "INV_ACME", address: d.INV_ACME, abi: rWAAssetTokenAbi as Abi },
    { contract: "GOLD_1G", address: d.GOLD_1G, abi: rWAAssetTokenAbi as Abi },
    { contract: "Vault", address: d.DefiLendingVault, abi: defiLendingVaultAbi as Abi },
    { contract: "Marketplace", address: d.RWAMarketplace, abi: rWAMarketplaceAbi as Abi },
  ];
}

/** Events we care about, per contract; anything else is dropped. */
const WANTED: Record<ActivityContract, readonly string[]> = {
  USDC: ["Transfer"],
  INV_ACME: ["Transfer", "Redeemed", "DividendsClaimed"],
  GOLD_1G: ["Transfer", "Redeemed", "DividendsClaimed"],
  Vault: ["Supplied", "Withdrawn", "Borrowed", "Repaid", "AutoRepaid", "Liquidated", "CollateralSettled", "CollateralWithdrawn"],
  Marketplace: ["Listed", "Filled", "Cancelled"],
};

async function fetchRange(
  client: PublicClient,
  d: Deployment,
  from: bigint,
  to: bigint,
): Promise<RawLog[]> {
  const srcs = sources(d);
  const perRange = await mapLimit(ranges(from, to), PARALLEL, async ([s, e]) => {
    const perSource = await Promise.all(
      srcs.map(async (src) => {
        const logs = await client.getLogs({ address: src.address, fromBlock: s, toBlock: e });
        return logs.map((log) => ({ contract: src.contract, abi: src.abi, log }) as RawLog);
      }),
    );
    return perSource.flat();
  });
  return perRange.flat();
}

function parse(raw: RawLog[]): Parsed[] {
  const out: Parsed[] = [];
  for (const { contract, abi, log } of raw) {
    const [ev] = parseEventLogs({ abi, logs: [log], strict: false });
    if (!ev || !WANTED[contract].includes(ev.eventName as string)) continue;
    if (log.blockNumber === null || log.logIndex === null || log.transactionHash === null) continue;
    out.push({
      contract,
      eventName: ev.eventName as string,
      args: (ev.args ?? {}) as Record<string, unknown>,
      blockNumber: log.blockNumber,
      logIndex: log.logIndex,
      txHash: log.transactionHash,
    });
  }
  return out;
}

type Cache = { scannedTo: bigint; parsed: Parsed[]; timestamps: Map<bigint, bigint> };
const caches = new Map<string, Cache>();

function symbolOf(c: ActivityContract): string {
  return c === "INV_ACME" || c === "GOLD_1G" ? ASSET_LABELS[c] : "USDC";
}

/** Turn parsed logs into labelled items for `user`. Pure. */
export function buildActivity(parsed: Parsed[], user: Address, d: Deployment): ActivityItem[] {
  const names = new Map<string, string>([
    [d.DefiLendingVault.toLowerCase(), "Vault"],
    [d.RWAMarketplace.toLowerCase(), "Marketplace"],
  ]);
  const who = (a: unknown): string => {
    if (typeof a !== "string") return "?";
    return names.get(a.toLowerCase()) ?? shortAddr(a);
  };
  const assetOf = (a: unknown): AssetKey | undefined =>
    ASSET_KEYS.find((k) => same(a, d[k]));
  const amt = (k: AssetKey | undefined, v: unknown): string =>
    `${formatToken(v as bigint)} ${k ? ASSET_LABELS[k] : "tokens"}`;

  // Asset Transfers per tx, to attribute marketplace fills (event has no asset field).
  const transfersByTx = new Map<string, Parsed[]>();
  for (const p of parsed) {
    if (p.eventName === "Transfer" && p.contract !== "USDC") {
      const arr = transfersByTx.get(p.txHash) ?? [];
      arr.push(p);
      transfersByTx.set(p.txHash, arr);
    }
  }
  const myListingIds = new Set<string>();
  for (const p of parsed) {
    if (p.eventName === "Listed" && same(p.args.seller, user)) myListingIds.add(String(p.args.id));
  }

  const items: ActivityItem[] = [];
  const push = (p: Parsed, kind: ActivityKind, label: string, asset?: AssetKey) =>
    items.push({
      id: `${p.txHash}-${p.logIndex}`, kind, label, contract: p.contract, asset,
      blockNumber: p.blockNumber, logIndex: p.logIndex, txHash: p.txHash,
    });

  for (const p of parsed) {
    const a = p.args;
    const tokenAsset = p.contract === "INV_ACME" || p.contract === "GOLD_1G" ? p.contract : undefined;
    switch (`${p.contract === "Vault" || p.contract === "Marketplace" ? p.contract : "Token"}:${p.eventName}`) {
      case "Token:Transfer": {
        const isFrom = same(a.from, user);
        const isTo = same(a.to, user);
        if (!isFrom && !isTo) break;
        const value = a.value as bigint;
        const text = tokenAsset ? amt(tokenAsset, value) : formatUsdc(value);
        if (same(a.from, zeroAddress) && isTo) {
          push(p, "mint", tokenAsset ? `Minted ${text}` : `Received ${text} from faucet`, tokenAsset);
        } else if (same(a.to, zeroAddress) && isFrom) {
          push(p, "burn", `Burned ${text}`, tokenAsset);
        } else if (isFrom) {
          push(p, "transfer-out", `Sent ${text} to ${who(a.to)}`, tokenAsset);
        } else {
          push(p, "transfer-in", `Received ${text} from ${who(a.from)}`, tokenAsset);
        }
        break;
      }
      case "Token:Redeemed":
        if (same(a.holder, user))
          push(p, "redeem", `Redeemed ${amt(tokenAsset, a.tokens)} for ${formatUsdc(a.usdcPaid as bigint)}`, tokenAsset);
        break;
      case "Token:DividendsClaimed":
        if (same(a.account, user))
          push(p, "dividends-claimed", `Claimed ${formatUsdc(a.amount as bigint)} dividends (${symbolOf(p.contract)})`, tokenAsset);
        break;
      case "Vault:Supplied":
        if (same(a.lender, user)) push(p, "supply", `Supplied ${formatUsdc(a.usdc as bigint)} to the vault`);
        break;
      case "Vault:Withdrawn":
        if (same(a.lender, user)) push(p, "withdraw", `Withdrew ${formatUsdc(a.usdc as bigint)} from the vault`);
        break;
      case "Vault:Borrowed": {
        if (!same(a.user, user)) break;
        const k = assetOf(a.asset);
        const col = a.collateralAdded as bigint;
        const borrowed = a.usdc as bigint;
        if (col > 0n && borrowed > 0n)
          push(p, "deposit-and-borrow", `Deposited ${amt(k, col)} collateral and borrowed ${formatUsdc(borrowed)}`, k);
        else if (col > 0n) push(p, "deposit-collateral", `Deposited ${amt(k, col)} as collateral`, k);
        else push(p, "borrow", `Borrowed ${formatUsdc(borrowed)} against ${k ? ASSET_LABELS[k] : "collateral"}`, k);
        break;
      }
      case "Vault:Repaid":
        if (same(a.user, user)) push(p, "repay", `Repaid ${formatUsdc(a.usdc as bigint)}`, assetOf(a.asset));
        break;
      case "Vault:AutoRepaid":
        if (same(a.user, user))
          push(p, "auto-repay", `Dividends auto-repaid ${formatUsdc(a.usdc as bigint)} of your loan`, assetOf(a.asset));
        break;
      case "Vault:Liquidated": {
        const k = assetOf(a.asset);
        if (same(a.user, user))
          push(p, "liquidated", `Liquidated: ${formatUsdc(a.repaid as bigint)} of debt repaid, ${amt(k, a.seized)} seized`, k);
        else if (same(a.liquidator, user))
          push(p, "liquidator", `Liquidated ${shortAddr(a.user as string)}: repaid ${formatUsdc(a.repaid as bigint)}, received ${amt(k, a.seized)}`, k);
        break;
      }
      case "Vault:CollateralSettled":
        if (same(a.user, user))
          push(p, "collateral-settled", `Collateral settled: ${formatUsdc(a.paid as bigint)} redeemed, ${formatUsdc(a.debtRepaid as bigint)} repaid debt`, assetOf(a.asset));
        break;
      case "Vault:CollateralWithdrawn": {
        if (!same(a.user, user)) break;
        const k = assetOf(a.asset);
        push(p, "collateral-withdrawn", `Withdrew ${amt(k, a.amount)} collateral`, k);
        break;
      }
      case "Marketplace:Filled": {
        if (!same(a.buyer, user)) break;
        const hit = (transfersByTx.get(p.txHash) ?? []).find(
          (t) => same(t.args.to, user) && t.args.value === a.amount,
        );
        const k = hit ? (hit.contract as AssetKey) : undefined;
        push(p, "buy", `Bought ${amt(k, a.amount)} for ${formatUsdc(a.usdcPaid as bigint)} (listing #${String(a.id)})`, k);
        break;
      }
      case "Marketplace:Listed": {
        if (!same(a.seller, user)) break;
        const k = assetOf(a.asset);
        push(p, "list", `Listed ${amt(k, a.amount)} at ${formatUsdc(a.pricePerToken as bigint, 4)} each (#${String(a.id)})`, k);
        break;
      }
      case "Marketplace:Cancelled":
        if (myListingIds.has(String(a.id))) push(p, "cancel-listing", `Cancelled listing #${String(a.id)}`);
        break;
    }
  }
  return items.sort((x, y) =>
    x.blockNumber === y.blockNumber ? y.logIndex - x.logIndex : x.blockNumber > y.blockNumber ? -1 : 1,
  );
}

/* ----------------------------------------------------------------- hook */

/**
 * Wallet activity reconstructed from chain logs (no indexer). Scans deployBlock -> head in 9,000-block chunks,
 * caches the scanned range per (chain, deployment, wallet) and only fetches new blocks on each refetch (10s).
 */
export function useActivity(): UseActivity {
  const { address } = useAccount();
  const { deployment, chainId, isSupported } = useDeployment();
  const client = usePublicClient({ chainId });

  const q = useQuery({
    queryKey: ["activity", chainId, deployment.MockUSDC, address],
    enabled: isSupported && !!address && !!client,
    refetchInterval: 10_000,
    queryFn: async (): Promise<ActivityItem[]> => {
      if (!client || !address) return [];
      const user = getAddress(address);
      const key = `${chainId}:${deployment.MockUSDC}`;
      const head = await client.getBlockNumber();
      let cache = caches.get(key);
      if (!cache || head < cache.scannedTo) {
        // first scan, or the local chain was reset
        cache = { scannedTo: BigInt(deployment.deployBlock) - 1n, parsed: [], timestamps: new Map() };
      }
      if (head > cache.scannedTo) {
        const raw = await fetchRange(client as PublicClient, deployment, cache.scannedTo + 1n, head);
        cache = { ...cache, scannedTo: head, parsed: [...cache.parsed, ...parse(raw)] };
        caches.set(key, cache);
      }
      const items = buildActivity(cache.parsed, user, deployment);

      const missing = [...new Set(items.map((i) => i.blockNumber))].filter((b) => !cache.timestamps.has(b));
      await mapLimit(missing, PARALLEL, async (blockNumber) => {
        try {
          const block = await client.getBlock({ blockNumber });
          cache.timestamps.set(blockNumber, block.timestamp);
        } catch {
          /* timestamp is cosmetic */
        }
      });
      return items.map((i) => ({ ...i, timestamp: cache.timestamps.get(i.blockNumber) }));
    },
  });

  return {
    items: q.data ?? [],
    isLoading: q.isLoading,
    isFetching: q.isFetching,
    error: q.error,
    refetch: () => void q.refetch(),
  };
}
