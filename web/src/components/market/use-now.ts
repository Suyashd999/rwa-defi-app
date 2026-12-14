"use client";

import { useEffect, useRef, useState } from "react";

import { useChainTime } from "@/hooks/use-chain-time";

/**
 * Current CHAIN time in unix seconds (bigint), refreshed every `intervalMs` (default 1s).
 *
 * Anchored to the latest block timestamp (`useChainTime`), plus whole seconds elapsed since that block was
 * fetched so countdowns tick between polls (ONBOARDING-SPEC ground rule 3a / 6.10). Anvil time can be warped,
 * so the browser clock is never used as the time source. Before the first block arrives this returns the last
 * known value, or `0n`: callers treat `0n` as "Loading chain time".
 */
export function useNowSeconds(intervalMs = 1_000): bigint {
  const { now: blockTs, blockNumber } = useChainTime();
  const anchor = useRef<{ ts: bigint; at: number } | undefined>(undefined);
  const [now, setNow] = useState<bigint>(blockTs ?? 0n);

  // Re-anchor on every new block (or warped timestamp).
  useEffect(() => {
    if (blockTs === undefined) return;
    anchor.current = { ts: blockTs, at: Date.now() };
    setNow(blockTs);
  }, [blockTs, blockNumber]);

  useEffect(() => {
    const id = setInterval(() => {
      const a = anchor.current;
      if (!a) return;
      // Wall clock only measures elapsed seconds since the anchoring block (allowed interpolation).
      const elapsed = Math.max(0, Math.floor((Date.now() - a.at) / 1000));
      setNow(a.ts + BigInt(elapsed));
    }, intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);

  return now;
}
