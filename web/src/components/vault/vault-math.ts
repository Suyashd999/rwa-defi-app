/**
 * Vault-tab-local pure helpers (bigint, no React). Mirrors DefiLendingVault rules that lib/risk.ts does not cover:
 * share conversion, repay-all buffer, liquidation close factor + seize, settlement at par, borrow previews.
 */
import { BPS, WAD, collateralValue, healthFactor, liquidationPrice, ltvBps, maxBorrow } from "@/lib/risk";

/** Contract constants (DefiLendingVault). */
export const CLOSE_FACTOR_BPS = 5_000n;
export const FULL_LIQ_HF = 95n * 10n ** 16n; // 0.95e18
export const DUST_DEBT = 100_000_000n; // 100 USDC (6dp)
export const HF_ONE = WAD;
/** Positions with HF below this are shown greyed as "near risk". */
export const NEAR_RISK_HF = 11n * 10n ** 17n;

/** Interest accrues between the last on-chain accrual and tx inclusion; pad by 0.1%. */
export const REPAY_BUFFER_BPS = 10n;

/** shares = floor(amount * totalShares / lenderAssets), capped to the user's shares. */
export function sharesForWithdraw(
  usdcAmount: bigint,
  totalShares: bigint,
  lenderAssets: bigint,
  userShares: bigint,
): bigint {
  if (usdcAmount <= 0n || totalShares === 0n || lenderAssets === 0n) return 0n;
  const s = (usdcAmount * totalShares) / lenderAssets;
  return s > userShares ? userShares : s;
}

/** USDC the vault pays for `shares` (floor), as in `withdraw`. */
export function usdcForShares(shares: bigint, totalShares: bigint, lenderAssets: bigint): bigint {
  return totalShares === 0n ? 0n : (shares * lenderAssets) / totalShares;
}

/** "Repay all" amount: debt + 0.1% (+1 wei), capped at the wallet balance. The vault only pulls what is owed. */
export function repayAllAmount(debt: bigint, usdcBalance: bigint): bigint {
  if (debt === 0n) return 0n;
  const padded = debt + (debt * REPAY_BUFFER_BPS) / BPS + 1n;
  return padded > usdcBalance ? usdcBalance : padded;
}

/** Debt padded for interest accrued before inclusion — used for safe "max withdraw" / "max borrow" maths. */
export function padDebt(debt: bigint): bigint {
  return debt === 0n ? 0n : debt + (debt * REPAY_BUFFER_BPS) / BPS + 1n;
}

export type LiquidationQuote = {
  /** contract-rule ceiling for a single call */
  maxRepay: bigint;
  /** "full" when HF < 0.95 or debt <= 100 USDC, else the 50% close factor */
  closeRule: "full" | "partial";
  /** USDC actually repaid (after max + collateral caps) */
  repay: bigint;
  /** collateral tokens (18dp) the liquidator receives */
  seize: bigint;
  /** USD (6dp) value of the seized collateral at fair value */
  seizeValue: bigint;
  /** seizeValue - repay (the bonus) */
  profit: bigint;
  /** true when the collateral cap bound the seize */
  cappedByCollateral: boolean;
};

/** Exact mirror of DefiLendingVault.liquidate arithmetic (given post-sync debt/hf). */
export function liquidationQuote(p: {
  debt: bigint;
  hf: bigint;
  collateral: bigint;
  fairValue: bigint;
  bonusBps: bigint;
  requested: bigint;
}): LiquidationQuote {
  const full = p.hf < FULL_LIQ_HF || p.debt <= DUST_DEBT;
  const maxRepay = full ? p.debt : (p.debt * CLOSE_FACTOR_BPS) / BPS;
  let repay = p.requested < maxRepay ? p.requested : maxRepay;
  let seize = p.fairValue === 0n ? 0n : (repay * (BPS + p.bonusBps) * WAD) / (BPS * p.fairValue);
  let capped = false;
  if (seize > p.collateral) {
    capped = true;
    seize = p.collateral;
    repay = (seize * p.fairValue * BPS) / (WAD * (BPS + p.bonusBps));
  }
  const seizeValue = collateralValue(seize, p.fairValue);
  return {
    maxRepay,
    closeRule: full ? "full" : "partial",
    repay,
    seize,
    seizeValue,
    profit: seizeValue > repay ? seizeValue - repay : 0n,
    cappedByCollateral: capped,
  };
}

/** settleCollateral preview: collateral redeemed at face, debt repaid first, remainder returned. */
export function settlePreview(collateral: bigint, face: bigint, debt: bigint) {
  const paid = (collateral * face) / WAD;
  const used = paid < debt ? paid : debt;
  return { paid, debtRepaid: used, returned: paid - used, debtRemaining: debt - used };
}

export type BorrowPreviewInput = {
  existingCollateral: bigint;
  existingDebt: bigint;
  addCollateral: bigint;
  addBorrow: bigint;
  /** undefined = price stale/unavailable */
  fairValue: bigint | undefined;
  maxLtvBps: bigint;
  liqThresholdBps: bigint;
  poolCash: bigint;
};

export type BorrowPreview = {
  collateral: bigint;
  debt: bigint;
  /** undefined when price unavailable */
  collateralValue: bigint | undefined;
  maxBorrowTotal: bigint | undefined;
  /** extra USDC still borrowable on top of existing debt (before pool cash cap) */
  headroom: bigint | undefined;
  ltvBps: bigint | undefined;
  hf: bigint | undefined;
  liqPrice: bigint | undefined;
  exceedsLtv: boolean;
  exceedsCash: boolean;
};

/** Live borrow preview using (existing + new) collateral and (existing + new) debt. */
export function previewBorrow(i: BorrowPreviewInput): BorrowPreview {
  const collateral = i.existingCollateral + i.addCollateral;
  const debt = i.existingDebt + i.addBorrow;
  const fv = i.fairValue;
  const cv = fv === undefined ? undefined : collateralValue(collateral, fv);
  const cap = fv === undefined ? undefined : maxBorrow(collateral, fv, i.maxLtvBps);
  return {
    collateral,
    debt,
    collateralValue: cv,
    maxBorrowTotal: cap,
    headroom: cap === undefined ? undefined : cap > i.existingDebt ? cap - i.existingDebt : 0n,
    ltvBps: fv === undefined ? undefined : ltvBps(collateral, fv, debt),
    hf: fv === undefined ? undefined : healthFactor(collateral, fv, i.liqThresholdBps, debt),
    liqPrice: debt === 0n ? undefined : liquidationPrice(debt, collateral, i.liqThresholdBps),
    exceedsLtv: i.addBorrow > 0n && cap !== undefined && debt > cap,
    exceedsCash: i.addBorrow > i.poolCash,
  };
}

/** Vault dividend auto-repay preview for one position (pure). All USDC 6dp. */
export function pendingCoupons(p: {
  collateral: bigint;
  divPaid: bigint;
  divAcc: bigint;
  totalCollateral: bigint;
  /** token.earned(vault): coupons the vault has not harvested yet */
  vaultEarned: bigint;
  debt: bigint;
}) {
  const ACC = 10n ** 30n;
  const accNow = p.totalCollateral > 0n ? p.divAcc + (p.vaultEarned * ACC) / p.totalCollateral : p.divAcc;
  const pending = accNow > p.divPaid ? (p.collateral * (accNow - p.divPaid)) / ACC : 0n;
  const autoRepay = pending < p.debt ? pending : p.debt;
  return { pending, autoRepay, toClaimable: pending - autoRepay };
}
