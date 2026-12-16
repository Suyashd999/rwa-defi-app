/**
 * Display + input helpers. All pure; no React. Amount conventions:
 *  - USDC: 6 decimals   - asset tokens: 18 decimals   - bps: 1/100 of a percent
 *  - health factor: 1e18 fixed point (max uint256 = "no debt")
 */

export const USDC_DECIMALS = 6;
export const TOKEN_DECIMALS = 18;
export const MAX_UINT256 = 2n ** 256n - 1n;
export const WAD = 10n ** 18n;
export const BPS = 10_000n;

const EMPTY = "—";

function pow10(n: number): bigint {
  return 10n ** BigInt(n);
}

function group(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Fixed-point bigint -> "1,234.56" (rounded half-up to `dp`, sign preserved). */
export function formatFixed(value: bigint, decimals: number, dp: number): string {
  const neg = value < 0n;
  const abs = neg ? -value : value;
  const scale = pow10(decimals);
  const target = pow10(dp);
  // Scale to `dp` decimals with half-up rounding.
  const scaled =
    decimals >= dp
      ? (abs * target + scale / 2n) / scale
      : abs * (target / scale);
  const int = scaled / target;
  const frac = dp > 0 ? (scaled % target).toString().padStart(dp, "0") : "";
  const body = dp > 0 ? `${group(int.toString())}.${frac}` : group(int.toString());
  const isZero = scaled === 0n;
  return neg && !isZero ? `-${body}` : body;
}

/** 6dp bigint -> "$1,234.56". Pass dp=4 for per-token prices ("$0.9689"). */
export function formatUsdc(value: bigint | undefined, dp = 2): string {
  if (value === undefined) return EMPTY;
  const s = formatFixed(value, USDC_DECIMALS, dp);
  return s.startsWith("-") ? `-$${s.slice(1)}` : `$${s}`;
}

/** 18dp bigint -> "1,234.50" (no symbol). */
export function formatToken(value: bigint | undefined, dp = 2): string {
  if (value === undefined) return EMPTY;
  return formatFixed(value, TOKEN_DECIMALS, dp);
}

/** Basis points -> "7.00%". */
export function formatBps(bps: bigint | number | undefined, dp = 2): string {
  if (bps === undefined) return EMPTY;
  const v = typeof bps === "bigint" ? bps : BigInt(Math.round(bps));
  return `${formatFixed(v, 2, dp)}%`;
}

/** Fraction (0.1234) -> "12.3%". For plain JS numbers only. */
export function formatPct(fraction: number | undefined, dp = 1): string {
  if (fraction === undefined || !Number.isFinite(fraction)) return EMPTY;
  return `${(fraction * 100).toFixed(dp)}%`;
}

/** Health factor (1e18 fixed point) -> "1.34"; max uint / no-debt -> "∞". */
export function formatHf(hf: bigint | undefined, dp = 2): string {
  if (hf === undefined) return EMPTY;
  if (isInfiniteHf(hf)) return "∞";
  return formatFixed(hf, 18, dp);
}

/** True for the vault's "no debt" sentinel (type(uint256).max, or anything absurdly large). */
export function isInfiniteHf(hf: bigint): boolean {
  return hf >= 10n ** 36n;
}

/** Health factor as a JS number (Infinity for no debt) — for gauges / comparisons only. */
export function hfToNumber(hf: bigint): number {
  if (isInfiniteHf(hf)) return Number.POSITIVE_INFINITY;
  return Number(hf / 10n ** 12n) / 1e6;
}

/** "0x1234…abcd". */
export function shortAddr(addr: string | undefined, chars = 4): string {
  if (!addr) return EMPTY;
  if (addr.length <= 2 + chars * 2) return addr;
  return `${addr.slice(0, 2 + chars)}…${addr.slice(-chars)}`;
}

/** Shorten any hex hash (tx hash, document hash). */
export const shortHash = (h: string | undefined, chars = 6): string => shortAddr(h, chars);

/** Unix seconds beyond this are treated as "never" (e.g. GOLD-1G maturity = uint64 max). */
const NEVER_THRESHOLD = 4_102_444_800n; // 2100-01-01

/** Unix seconds -> "Jan 12, 2027"; with `time` -> "Jan 12, 2027, 14:03". Uint64-max -> "Never". */
export function formatDate(seconds: bigint | number | undefined, opts: { time?: boolean } = {}): string {
  if (seconds === undefined) return EMPTY;
  const s = typeof seconds === "bigint" ? seconds : BigInt(Math.trunc(seconds));
  if (s === 0n) return EMPTY;
  if (s >= NEVER_THRESHOLD) return "Never";
  const d = new Date(Number(s) * 1000);
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    ...(opts.time ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  });
}

/** Seconds -> "12d 4h" / "3h 20m" / "45s". Non-positive -> "0s". */
export function formatDuration(seconds: bigint | number): string {
  let s = Math.max(0, Number(seconds));
  const d = Math.floor(s / 86_400);
  s -= d * 86_400;
  const h = Math.floor(s / 3_600);
  s -= h * 3_600;
  const m = Math.floor(s / 60);
  s = Math.floor(s - m * 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/** Compact duration for limits: "10m", "1m", "365d", "1d 1h", "1h 1m". Drops zero parts, keeps at most two. Non-positive -> "0s". */
export function formatDurationCompact(seconds: bigint | number): string {
  let s = Math.max(0, Math.trunc(Number(seconds)));
  if (s === 0) return "0s";
  const parts: string[] = [];
  for (const [size, unit] of [[86_400, "d"], [3_600, "h"], [60, "m"], [1, "s"]] as const) {
    const n = Math.floor(s / size);
    s -= n * size;
    if (n > 0) parts.push(`${n}${unit}`);
  }
  return parts.slice(0, 2).join(" ");
}

/**
 * Parse a user-typed decimal string into fixed-point units.
 * Accepts "1234", "1,234.5", "$12.50", ".5", "5." ; rejects empty, negatives, exponents,
 * and more fractional digits than `decimals`. Returns undefined when invalid.
 * Zero is valid ("0") — callers decide whether to require > 0.
 */
export function parseUnitsStrict(input: string, decimals: number): bigint | undefined {
  const s = input.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return undefined;
  const [intPart = "", fracPart = ""] = s.split(".");
  if (fracPart.length > decimals) return undefined;
  const digits = (intPart || "0") + fracPart.padEnd(decimals, "0");
  return BigInt(digits);
}

/** "1,000.50" -> 1000500000n (6dp). undefined if invalid. */
export const parseUsdc = (input: string): bigint | undefined => parseUnitsStrict(input, USDC_DECIMALS);

/** "4000" -> 4000e18 (18dp). undefined if invalid. */
export const parseToken = (input: string): bigint | undefined => parseUnitsStrict(input, TOKEN_DECIMALS);

/** Bigint fixed-point -> plain decimal string without grouping ("1000.5"), for pre-filling inputs (MAX). */
export function toInputString(value: bigint, decimals: number): string {
  const scale = pow10(decimals);
  const int = value / scale;
  const frac = (value % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  return frac ? `${int}.${frac}` : int.toString();
}
