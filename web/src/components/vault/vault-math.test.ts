import { describe, expect, it } from "vitest";

import { parseToken, parseUsdc } from "@/lib/format";
import {
  liquidationQuote,
  pendingCoupons,
  previewBorrow,
  repayAllAmount,
  settlePreview,
  sharesForWithdraw,
  usdcForShares,
} from "./vault-math";

const U = (s: string) => parseUsdc(s)!;
const T = (s: string) => parseToken(s)!;

describe("lend math", () => {
  it("floors shares and caps to the user's shares", () => {
    expect(sharesForWithdraw(U("1000"), U("5000"), U("5000"), U("5000"))).toBe(U("1000"));
    expect(sharesForWithdraw(U("9999"), U("5000"), U("5000"), U("5000"))).toBe(U("5000"));
    expect(sharesForWithdraw(1n, 3n, 4n, 3n)).toBe(0n); // floor(3/4)
    expect(usdcForShares(U("5000"), U("5000"), U("5100"))).toBe(U("5100"));
  });
  it("repay all pads by 0.1% and caps at balance", () => {
    expect(repayAllAmount(U("2400"), U("10000"))).toBe(U("2400") + U("2.4") + 1n);
    expect(repayAllAmount(U("2400"), U("2400"))).toBe(U("2400"));
    expect(repayAllAmount(0n, U("5"))).toBe(0n);
  });
});

describe("borrow preview (demo step 4)", () => {
  it("4000 INV-ACME @0.988, borrow 2500 -> LTV 63.3%, HF ~1.3437", () => {
    const p = previewBorrow({
      existingCollateral: 0n, existingDebt: 0n, addCollateral: T("4000"), addBorrow: U("2500"),
      fairValue: 988_000n, maxLtvBps: 8000n, liqThresholdBps: 8500n, poolCash: U("5000"),
    });
    expect(p.collateralValue).toBe(U("3952"));
    expect(p.maxBorrowTotal).toBe(U("3161.6"));
    expect(p.ltvBps).toBe(6325n);
    expect(Number(p.hf!) / 1e18).toBeCloseTo(1.3437, 3);
    expect(p.exceedsLtv).toBe(false);
    expect(p.exceedsCash).toBe(false);
  });
  it("flags LTV and cash breaches; stale price yields no verdict", () => {
    const base = { existingCollateral: 0n, existingDebt: 0n, addCollateral: T("100"), fairValue: 988_000n as bigint | undefined, maxLtvBps: 8000n, liqThresholdBps: 8500n };
    expect(previewBorrow({ ...base, addBorrow: U("80"), poolCash: U("1000") }).exceedsLtv).toBe(true);
    expect(previewBorrow({ ...base, addBorrow: U("10"), poolCash: U("5") }).exceedsCash).toBe(true);
    const stale = previewBorrow({ ...base, fairValue: undefined, addBorrow: U("10"), poolCash: U("50") });
    expect(stale.hf).toBeUndefined();
    expect(stale.exceedsLtv).toBe(false);
  });
});

describe("liquidation quote (demo step 7)", () => {
  const base = { debt: U("2400"), collateral: T("4000"), fairValue: 700_000n, bonusBps: 500n };
  it("HF 0.9917 -> 50% close factor; seize = repay*1.05/0.70", () => {
    const hf = (T("4000") * 700_000n / 10n ** 18n) * 8500n * 10n ** 18n / (10_000n * U("2400"));
    const q = liquidationQuote({ ...base, hf, requested: U("1200") });
    expect(q.closeRule).toBe("partial");
    expect(q.maxRepay).toBe(U("1200"));
    expect(q.seize).toBe(T("1800"));
    expect(q.profit).toBe(U("1260") - U("1200"));
  });
  it("HF < 0.95 or dust debt -> full debt; collateral cap binds", () => {
    const q = liquidationQuote({ ...base, hf: 9n * 10n ** 17n, requested: U("99999") });
    expect(q.closeRule).toBe("full");
    expect(q.maxRepay).toBe(U("2400"));
    expect(q.seize).toBe(T("3600")); // 2400*1.05/0.7
    const capped = liquidationQuote({ ...base, collateral: T("1000"), hf: 9n * 10n ** 17n, requested: U("2400") });
    expect(capped.cappedByCollateral).toBe(true);
    expect(capped.seize).toBe(T("1000"));
    expect(capped.repay).toBe(U("666.666666"));
    expect(liquidationQuote({ ...base, debt: U("100"), hf: 99n * 10n ** 16n, requested: U("100") }).closeRule).toBe("full");
  });
});

describe("settlement + coupons", () => {
  it("settle at par repays debt first (demo step 8)", () => {
    expect(settlePreview(T("2200"), 1_000_000n, U("1200"))).toEqual({
      paid: U("2200"), debtRepaid: U("1200"), returned: U("1000"), debtRemaining: 0n,
    });
    expect(settlePreview(T("100"), 1_000_000n, U("150")).debtRemaining).toBe(U("50"));
  });
  it("pending coupons auto-repay debt first", () => {
    const r = pendingCoupons({
      collateral: T("4000"), divPaid: 0n, divAcc: 0n, totalCollateral: T("4000"), vaultEarned: U("100"), debt: U("2500"),
    });
    expect(r).toEqual({ pending: U("100"), autoRepay: U("100"), toClaimable: 0n });
    expect(pendingCoupons({ collateral: T("4000"), divPaid: 0n, divAcc: 0n, totalCollateral: T("4000"), vaultEarned: U("100"), debt: U("30") }).toClaimable).toBe(U("70"));
  });
});
