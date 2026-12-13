"use client";

import { useEffect, useState } from "react";

/** Current unix time in seconds as bigint, refreshed every `intervalMs` (default 1s). */
export function useNowSeconds(intervalMs = 1_000): bigint {
  const [now, setNow] = useState(() => BigInt(Math.floor(Date.now() / 1000)));
  useEffect(() => {
    const id = setInterval(() => setNow(BigInt(Math.floor(Date.now() / 1000))), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
