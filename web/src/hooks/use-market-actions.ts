"use client";

import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { encodeEventTopics, getAddress, parseEventLogs, type Abi, type Address, type Hex, type PublicClient } from "viem";
import { usePublicClient } from "wagmi";

import { rWAMarketplaceAbi } from "@/abi";
import { useDeployment } from "@/hooks/use-deployment";
import { useApproveAndSend, useTx, type TxResult } from "@/hooks/use-tx";
import { blockTimestamps, byBlockAndIndex, chunk, getLogsChunked, topicOf } from "@/lib/logs";
import { POLL_MS } from "@/lib/query";

/** Approve the token to the marketplace if needed ("Approve <symbol> (1/2)"), then list ("List on marketplace (2/2)"). */
export function useCreateListing(): {
  createListing(asset: Address, symbol: string, amount: bigint, pricePerToken: bigint): Promise<TxResult | null>; isPending: boolean;
} {
  const { deployment, isSupported } = useDeployment();
  const { approveAndSend, isPending } = useApproveAndSend();
  const createListing = useCallback(
    (asset: Address, symbol: string, amount: bigint, pricePerToken: bigint): Promise<TxResult | null> => {
      if (!isSupported) {
        toast.error("List on marketplace failed", { description: "Unsupported network." });
        return Promise.resolve(null);
      }
      if (amount <= 0n || pricePerToken <= 0n) {
        toast.error("List on marketplace failed", { description: "Amount and price must be greater than 0." });
        return Promise.resolve(null);
      }
      return approveAndSend({
        approvals: { token: asset, spender: deployment.RWAMarketplace, amount, symbol },
        tx: {
          label: "List on marketplace",
          address: deployment.RWAMarketplace,
          abi: rWAMarketplaceAbi as Abi,
          functionName: "list",
          args: [asset, amount, pricePerToken],
        } as never,
      });
    },
    [approveAndSend, deployment.RWAMarketplace, isSupported],
  );
  return { createListing, isPending };
}

/** "Cancel listing". */
export function useCancelListing(): { cancelListing(id: bigint): Promise<TxResult | null>; isPending: boolean } {
  const { deployment } = useDeployment();
  const { send, isPending } = useTx();
  const cancelListing = useCallback(
    (id: bigint) =>
      send({ label: "Cancel listing", address: deployment.RWAMarketplace, abi: rWAMarketplaceAbi as Abi, functionName: "cancel", args: [id] } as never),
    [deployment.RWAMarketplace, send],
  );
  return { cancelListing, isPending };
}

export type SellerListing = {
  id: bigint; asset: Address; remaining: bigint; pricePerToken: bigint;
  fills: { buyer: Address; amount: bigint; usdcPaid: bigint; fairValueAtFill: bigint; txHash: Hex; timestamp?: bigint }[];
};

const t0 = (eventName: string) => encodeEventTopics({ abi: rWAMarketplaceAbi, eventName } as never)[0] as Hex;

/**
 * Listings created by `seller` that are not cancelled (remaining may be 0 when fully filled), with their fills.
 * Newest listing first.
 */
export function useSellerListings(seller: Address | undefined): { listings: SellerListing[]; isLoading: boolean; error: Error | null } {
  const { deployment, chainId, isSupported } = useDeployment();
  const client = usePublicClient({ chainId });
  const q = useQuery({
    queryKey: ["seller-listings", chainId, deployment.RWAMarketplace, seller],
    enabled: isSupported && !!client && !!seller,
    refetchInterval: POLL_MS * 2,
    queryFn: async (): Promise<SellerListing[]> => {
      const c = client as PublicClient;
      const head = await c.getBlockNumber();
      const from = BigInt(deployment.deployBlock);
      const abi = rWAMarketplaceAbi as Abi;
      const listedLogs = await getLogsChunked(c, {
        address: deployment.RWAMarketplace, topics: [t0("Listed"), null, topicOf(seller as Address)], fromBlock: from, toBlock: head,
      });
      const listed = parseEventLogs({ abi: rWAMarketplaceAbi, logs: listedLogs, eventName: "Listed" });
      const ids = listed.map((e) => e.args.id);
      if (ids.length === 0) return [];
      const fillLogs = [];
      for (const group of chunk(ids, 50)) {
        fillLogs.push(...(await getLogsChunked(c, {
          address: deployment.RWAMarketplace,
          topics: [[t0("Filled"), t0("Cancelled")], group.map((id) => topicOf(id))],
          fromBlock: from,
          toBlock: head,
        })));
      }
      const events = parseEventLogs({ abi, logs: fillLogs, strict: false });
      const times = await blockTimestamps(c, events.map((e) => e.blockHash).filter((h): h is Hex => !!h));
      // Plain reads, not client.multicall: the local anvil chain has no Multicall3 deployment, so multicall throws there.
      const state = await Promise.all(
        ids.map((id) => c.readContract({ address: deployment.RWAMarketplace, abi: rWAMarketplaceAbi, functionName: "listings", args: [id] })),
      );
      const out: SellerListing[] = [];
      listed.forEach((l, i) => {
        const [s, , remaining] = state[i] as readonly [Address, Address, bigint, bigint];
        const cancelled = events.some((e) => e.eventName === "Cancelled" && (e.args as { id?: bigint }).id === l.args.id);
        if (cancelled || s.toLowerCase() !== (seller as Address).toLowerCase()) return;
        const fills = events
          .filter((e) => e.eventName === "Filled" && (e.args as { id?: bigint }).id === l.args.id)
          .sort((a, b) => byBlockAndIndex({ blockNumber: a.blockNumber ?? 0n, logIndex: a.logIndex ?? 0 }, { blockNumber: b.blockNumber ?? 0n, logIndex: b.logIndex ?? 0 }))
          .map((e) => {
            const a = e.args as { buyer: Address; amount: bigint; usdcPaid: bigint; fairValueAtFill: bigint };
            return {
              buyer: getAddress(a.buyer), amount: a.amount, usdcPaid: a.usdcPaid, fairValueAtFill: a.fairValueAtFill,
              txHash: e.transactionHash as Hex, timestamp: e.blockHash ? times.get(e.blockHash) : undefined,
            };
          });
        out.push({ id: l.args.id, asset: getAddress(l.args.asset), remaining, pricePerToken: l.args.pricePerToken, fills });
      });
      return out.sort((a, b) => (a.id === b.id ? 0 : a.id > b.id ? -1 : 1));
    },
  });
  return { listings: q.data ?? [], isLoading: !!seller && isSupported && q.isLoading, error: q.error };
}
