"use client";

import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useBlock, usePublicClient } from "wagmi";

import { useDeployment } from "@/hooks/use-deployment";
import { decodeTxError } from "@/lib/errors";

/** Latest block (watched). `now` is the latest block timestamp: the only clock used for deadlines. */
export function useChainTime(): { now: bigint | undefined; blockNumber: bigint | undefined } {
  const { deployment, isSupported } = useDeployment();
  const { data: block } = useBlock({ chainId: deployment.chainId, watch: true, query: { enabled: isSupported } });
  return { now: block?.timestamp, blockNumber: block?.number ?? undefined };
}

/**
 * Display-only ticking chain time: latest block timestamp + whole seconds elapsed since that block was
 * fetched (ground rule 3a). Never use it for guards; use `useChainTime().now`.
 */
export function useChainNowTicking(): bigint | undefined {
  const { now, blockNumber } = useChainTime();
  const [tick, setTick] = useState<{ anchor: bigint | undefined; at: number; elapsed: number }>({
    anchor: undefined, at: 0, elapsed: 0,
  });

  // Re-anchor whenever a new block (or a warped timestamp) arrives.
  useEffect(() => {
    setTick({ anchor: now, at: Date.now(), elapsed: 0 });
  }, [now, blockNumber]);

  useEffect(() => {
    if (tick.anchor === undefined) return;
    const id = window.setInterval(() => {
      setTick((t) => ({ ...t, elapsed: Math.max(0, Math.floor((Date.now() - t.at) / 1000)) }));
    }, 1_000);
    return () => window.clearInterval(id);
  }, [tick.anchor]);

  if (tick.anchor === undefined) return now;
  return tick.anchor + BigInt(tick.elapsed);
}

const MAX_TRAVEL_SECONDS = 3650 * 86_400;

/** Local anvil time machine (31337 only): evm_increaseTime + evm_mine via the public client. */
export function useTimeTravel(): { canTravel: boolean; advance(seconds: number): Promise<boolean>; isPending: boolean } {
  const { chainId, isSupported } = useDeployment();
  const client = usePublicClient({ chainId });
  const queryClient = useQueryClient();
  const [isPending, setPending] = useState(false);
  const canTravel = isSupported && chainId === 31337 && !!client;

  const advance = useCallback(
    async (seconds: number): Promise<boolean> => {
      const label = "Advance chain time";
      if (!canTravel || !client) {
        toast.error(`${label} failed`, { description: "Only available on the local anvil chain (31337)." });
        return false;
      }
      if (!Number.isInteger(seconds) || seconds <= 0 || seconds > MAX_TRAVEL_SECONDS) {
        toast.error(`${label} failed`, { description: "Enter a whole number of seconds between 1 and 10 years." });
        return false;
      }
      const id = toast.loading(`${label}…`, { description: `+${seconds.toLocaleString("en-US")} s` });
      setPending(true);
      try {
        await client.request({ method: "evm_increaseTime", params: [seconds] } as never);
        await client.request({ method: "evm_mine", params: [] } as never);
        toast.success(`${label}: confirmed`, { id, description: `Chain time advanced by ${seconds.toLocaleString("en-US")} s` });
        await queryClient.invalidateQueries();
        return true;
      } catch (err) {
        toast.error(`${label} failed`, { id, description: decodeTxError(err) });
        return false;
      } finally {
        setPending(false);
      }
    },
    [canTravel, client, queryClient],
  );

  return { canTravel, advance, isPending };
}
