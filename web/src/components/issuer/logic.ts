/** Pure helpers for the issuer workspace (unit-tested in logic.test.ts). */

const DAY = 86_400n;
/** Extra hour on top of whole days: absorbs anvil's next-block timestamp drift (spec 6.3 B). */
const DRIFT = 3_600n;

/** "Due in (days)" bounds from the onboarding tenor limits: min ceil(minTenor/1d), max floor((maxTenor - 1h)/1d). */
export function tenorDays(minTenor: bigint, maxTenor: bigint): { min: number; max: number } {
  const min = Math.max(1, Math.ceil(Number(minTenor) / 86_400));
  const max = Math.floor((Number(maxTenor) - 3_600) / 86_400);
  return { min, max };
}

/** Due date for "due in N days", anchored to chain time: now + N days + 1 hour. */
export function dueDateFromDays(chainNow: bigint, days: number): bigint {
  return chainNow + BigInt(days) * DAY + DRIFT;
}

/** How far `price` sits below (or above) `ref`, e.g. "2.04% below fair value". Both USDC 6dp per token. */
export function discountText(price: bigint, ref: bigint | undefined, what: string): string {
  if (ref === undefined || ref === 0n) return `${what}: n/a`;
  const bps = Number(((ref - price) * 10_000n) / ref);
  const pct = (Math.abs(bps) / 100).toFixed(2);
  return bps >= 0 ? `${pct}% below ${what}` : `${pct}% above ${what}`;
}
