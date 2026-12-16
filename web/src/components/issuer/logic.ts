/** Pure helpers for the issuer workspace (unit-tested in logic.test.ts). */

import { formatDurationCompact } from "@/lib/format";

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

/** "Due in" units. Days is the default; hours/minutes are offered only when the on-chain minimum tenor is below 1 day (testnet). */
export type DueUnit = "days" | "hours" | "minutes";
export const DUE_UNITS: readonly { value: DueUnit; label: string; seconds: bigint }[] = [
  { value: "days", label: "Days", seconds: DAY },
  { value: "hours", label: "Hours", seconds: 3_600n },
  { value: "minutes", label: "Minutes", seconds: 60n },
];
/** Drift on top of a sub-day due date: absorbs the gap between displayed chain time and the block that mines the tx. */
const SUBDAY_DRIFT = 30n;

export function dueUnitSeconds(unit: DueUnit): bigint {
  return unit === "days" ? DAY : unit === "hours" ? 3_600n : 60n;
}

/** The unit select (and sub-day units) show only when the live minimum tenor is below 1 day. */
export function showDueUnitSelect(minTenor: bigint): boolean {
  return minTenor > 0n && minTenor < DAY;
}

/** Whole-number bounds for "Due in (<unit>)". Days is exactly tenorDays; sub-day units use ceil(min/unit) .. floor((max - drift)/unit). */
export function tenorBoundsForUnit(unit: DueUnit, minTenor: bigint, maxTenor: bigint): { min: number; max: number } {
  if (unit === "days") return tenorDays(minTenor, maxTenor);
  const u = dueUnitSeconds(unit);
  const min = Math.max(1, Math.ceil(Number(minTenor) / Number(u)));
  const max = Math.floor((Number(maxTenor) - Number(SUBDAY_DRIFT)) / Number(u));
  return { min, max };
}

/** Due date for "due in N <unit>", anchored to chain time. Days is exactly dueDateFromDays (+1h drift); sub-day units add 30s drift. */
export function dueDateFromDuration(chainNow: bigint, value: number, unit: DueUnit): bigint {
  if (unit === "days") return dueDateFromDays(chainNow, value);
  return chainNow + BigInt(value) * dueUnitSeconds(unit) + SUBDAY_DRIFT;
}

/** Whole non-negative integer input, or undefined. */
export function parseWholeNumber(text: string): number | undefined {
  const v = text.trim();
  return /^\d+$/.test(v) ? Number(v) : undefined;
}

/** "10 minutes" / "1 minute" / "365 days": largest unit dividing the seconds evenly, else compact ("1d 1h"). */
export function tenorBoundText(seconds: bigint): string {
  for (const [size, one, many] of [[DAY, "day", "days"], [3_600n, "hour", "hours"], [60n, "minute", "minutes"]] as const) {
    if (seconds >= size && seconds % size === 0n) {
      const n = seconds / size;
      return `${n} ${n === 1n ? one : many}`;
    }
  }
  return formatDurationCompact(seconds);
}

/**
 * Validation message for the due-in input (undefined = valid). Days with minTenor >= 1 day reproduces the original wording.
 * Sub-day minimums use the live bounds: "Between 1 minute and 365 days (tenor limits)."
 */
export function dueInError(
  text: string, unit: DueUnit, minTenor: bigint, maxTenor: bigint,
): string | undefined {
  if (maxTenor === 0n) return undefined;
  const value = parseWholeNumber(text);
  if (value === undefined) return `Enter a whole number of ${unit}.`;
  const b = tenorBoundsForUnit(unit, minTenor, maxTenor);
  if (value >= b.min && value <= b.max) return undefined;
  if (showDueUnitSelect(minTenor)) return `Between ${tenorBoundText(minTenor)} and ${tenorBoundText(maxTenor)} (tenor limits).`;
  return `Between ${b.min} and ${b.max} days (tenor limits).`;
}

/** How far `price` sits below (or above) `ref`, e.g. "2.04% below fair value". Both USDC 6dp per token. */
export function discountText(price: bigint, ref: bigint | undefined, what: string): string {
  if (ref === undefined || ref === 0n) return `${what}: n/a`;
  const bps = Number(((ref - price) * 10_000n) / ref);
  const pct = (Math.abs(bps) / 100).toFixed(2);
  return bps >= 0 ? `${pct}% below ${what}` : `${pct}% above ${what}`;
}
