/**
 * Pure bigint mirrors of the on-chain risk math (RiskEngine + DefiLendingVault), for UI previews.
 * Units: token amounts 18dp, fair value / prices / debt 6dp (USDC), ratios in bps, HF in 1e18.
 * Rounding matches the contracts (floor) unless noted.
 */

export const BPS = 10_000n;
export const WAD = 10n ** 18n;
export const MAX_UINT256 = 2n ** 256n - 1n;
const YEAR = 365n * 24n * 3600n;

/** Value (USDC 6dp) of `tokens` (18dp) at `fairValue` (USDC 6dp per 1e18 tokens). */
export function collateralValue(tokens: bigint, fairValue: bigint): bigint {
  return (tokens * fairValue) / WAD;
}

/** Max USDC borrowable against `tokens` (ignores existing debt). Vault: debt*BPS <= value*maxLtv. */
export function maxBorrow(tokens: bigint, fairValue: bigint, maxLtvBps: bigint): bigint {
  return (collateralValue(tokens, fairValue) * maxLtvBps) / BPS;
}

/** Remaining borrow headroom = maxBorrow - existing debt (floored at 0). */
export function borrowHeadroom(tokens: bigint, fairValue: bigint, maxLtvBps: bigint, debt: bigint): bigint {
  const cap = maxBorrow(tokens, fairValue, maxLtvBps);
  return cap > debt ? cap - debt : 0n;
}

/** Health factor in 1e18 fixed point; MAX_UINT256 when debt is 0 (matches vault). */
export function healthFactor(tokens: bigint, fairValue: bigint, liqThresholdBps: bigint, debt: bigint): bigint {
  if (debt === 0n) return MAX_UINT256;
  const v = collateralValue(tokens, fairValue);
  return (v * liqThresholdBps * WAD) / (BPS * debt);
}

/**
 * Fair value (USDC 6dp per token) at which HF = 1: debt / (tokens * threshold).
 * Returns 0n when there is no debt, undefined when there is debt but no collateral/threshold.
 */
export function liquidationPrice(debt: bigint, tokens: bigint, liqThresholdBps: bigint): bigint | undefined {
  if (debt === 0n) return 0n;
  if (tokens === 0n || liqThresholdBps === 0n) return undefined;
  return (debt * BPS * WAD) / (tokens * liqThresholdBps);
}

/** Current LTV in bps (debt / collateral value). undefined if collateral value is 0. */
export function ltvBps(tokens: bigint, fairValue: bigint, debt: bigint): bigint | undefined {
  const v = collateralValue(tokens, fairValue);
  if (v === 0n) return undefined;
  return (debt * BPS) / v;
}

/**
 * Collateral (18dp) that can be withdrawn while keeping debt <= maxLtv.
 * Vault check: debt*BPS <= value*maxLtv -> minCollateral = ceil(debt*BPS*1e18 / (fv*maxLtv)).
 */
export function withdrawableCollateral(
  collateral: bigint,
  fairValue: bigint,
  maxLtvBps: bigint,
  debt: bigint,
): bigint {
  if (debt === 0n) return collateral;
  if (fairValue === 0n || maxLtvBps === 0n) return 0n;
  const denom = fairValue * maxLtvBps;
  const minCollateral = (debt * BPS * WAD + denom - 1n) / denom;
  return collateral > minCollateral ? collateral - minCollateral : 0n;
}

/** (face - fairValue) / face in bps; positive = trades at a discount. undefined when face is 0 (e.g. gold). */
export function discountToFaceBps(face: bigint, fairValue: bigint): bigint | undefined {
  if (face === 0n) return undefined;
  return ((face - fairValue) * BPS) / face;
}

/** Listing price vs fair value in bps: negative = discount to fair, positive = premium. undefined if fv is 0. */
export function premiumToFairBps(price: bigint, fairValue: bigint): bigint | undefined {
  if (fairValue === 0n) return undefined;
  return ((price - fairValue) * BPS) / fairValue;
}

export type HfLevel = "none" | "safe" | "caution" | "danger";

/** Gauge tiers: >1.5 safe (green), 1.1–1.5 caution (amber), <1.1 danger (red); no debt = "none". */
export function hfLevel(hf: bigint): HfLevel {
  if (hf >= 10n ** 36n) return "none";
  if (hf > 15n * 10n ** 17n) return "safe";
  if (hf >= 11n * 10n ** 17n) return "caution";
  return "danger";
}

export type CashFlowParams = {
  face: bigint; // USDC 6dp per 1e18 tokens
  pdBps: bigint;
  lgdBps: bigint;
  discountRateBps: bigint;
  /** 0 Active, 1 Grace, 2 Defaulted, 3 Settled */
  status: number;
  maturity: bigint; // unix seconds
  now: bigint; // unix seconds
};

/** Mirror of RiskEngine.fairValue for cash-flow assets (admin "what if PD = x" previews). */
export function cashFlowFairValue(p: CashFlowParams): bigint {
  if (p.status === 3) return p.face;
  const pd = p.status === 2 ? BPS : p.pdBps;
  const expected = (p.face * (BPS - (pd * p.lgdBps) / BPS)) / BPS;
  const secs = p.maturity > p.now ? p.maturity - p.now : 0n;
  return (expected * YEAR * BPS) / (YEAR * BPS + p.discountRateBps * secs);
}
