"use client";

import { useQuery } from "@tanstack/react-query";
import { encodeEventTopics, parseEventLogs, type Address, type Hex, type PublicClient } from "viem";
import { usePublicClient } from "wagmi";

import { assetOnboardingAbi } from "@/abi";
import { useDeployment } from "@/hooks/use-deployment";
import { blockTimestamps, byBlockAndIndex, getLogsChunked, topicOf } from "@/lib/logs";
import { ISSUER_STATUSES, type IssuerStatus } from "@/lib/onboarding";
import { POLL_MS } from "@/lib/query";

export type IssuerStatusEvent = {
  status: IssuerStatus;
  reason: string;
  by: Address;
  txHash: Hex;
  timestamp?: bigint;
};

const STATUS_TOPIC = encodeEventTopics({ abi: assetOnboardingAbi, eventName: "IssuerStatusChanged" })[0] as Hex;

/**
 * Latest `IssuerStatusChanged(issuer)` event (status, reason, admin, chain time). Local helper for the
 * issuer profile card: the foundation hooks expose the profile but not the decision reason.
 * Errors are surfaced through `error` (the card shows them), never swallowed.
 */
export function useIssuerStatusReason(issuer: Address | undefined): {
  latest: IssuerStatusEvent | undefined; isLoading: boolean; error: Error | null;
} {
  const { deployment, chainId, isSupported } = useDeployment();
  const onboarding = isSupported ? deployment.AssetOnboarding : undefined;
  const client = usePublicClient({ chainId });

  const q = useQuery({
    queryKey: ["issuer-status-reason", chainId, onboarding, issuer],
    enabled: !!onboarding && !!client && !!issuer,
    refetchInterval: POLL_MS * 2,
    queryFn: async (): Promise<IssuerStatusEvent | null> => {
      const c = client as PublicClient;
      const head = await c.getBlockNumber();
      const logs = await getLogsChunked(c, {
        address: onboarding as Address,
        topics: [STATUS_TOPIC, topicOf(issuer as Address)],
        fromBlock: BigInt(deployment.deployBlock),
        toBlock: head,
      });
      const parsed = parseEventLogs({ abi: assetOnboardingAbi, logs, eventName: "IssuerStatusChanged" });
      const last = [...parsed]
        .sort((a, b) =>
          byBlockAndIndex(
            { blockNumber: a.blockNumber ?? 0n, logIndex: a.logIndex ?? 0 },
            { blockNumber: b.blockNumber ?? 0n, logIndex: b.logIndex ?? 0 },
          ),
        )
        .pop();
      if (!last || !last.transactionHash) return null;
      const times = last.blockHash ? await blockTimestamps(c, [last.blockHash]) : new Map<string, bigint>();
      return {
        status: ISSUER_STATUSES[Number(last.args.status)] ?? "None",
        reason: String(last.args.reason ?? ""),
        by: last.args.by as Address,
        txHash: last.transactionHash,
        timestamp: last.blockHash ? times.get(last.blockHash) : undefined,
      };
    },
  });

  return { latest: q.data ?? undefined, isLoading: !!issuer && !!onboarding && q.isLoading, error: q.error };
}
