import { describe, expect, it } from "vitest";

import { parseToken, parseUsdc, formatUsdc, formatHf, formatToken, formatBps, MAX_UINT256 } from "./format";
import {
  borrowHeadroom,
  cashFlowFairValue,
  collateralValue,
  discountToFaceBps,
  healthFactor,
  hfLevel,
  liquidationPrice,
  ltvBps,
  maxBorrow,
  withdrawableCollateral,
} from "./risk";

const tokens = 4_000n * 10n ** 18n;
const fv = 988_000n; // 0.988 USDC
const debt = 2_500_000_000n; // 2,500 USDC

describe("SPEC demo numbers (INV-ACME)", () => {
  it("collateral value 3,952", () => {
    expect(collateralValue(tokens, fv)).toBe(3_952_000_000n);
  });
  it("max borrow @ 80% LTV = 3,161.6", () => {
    expect(maxBorrow(tokens, fv, 8000n)).toBe(3_161_600_000n);
    expect(formatUsdc(maxBorrow(tokens, fv, 8000n))).toBe("$3,161.60");
  });
  it("HF with 2,500 debt @ 85% threshold ≈ 1.3437", () => {
    const hf = healthFactor(tokens, fv, 8500n, debt);
    expect(Number(hf) / 1e18).toBeCloseTo(1.3437, 4);
    expect(formatHf(hf, 4)).toBe("1.3437");
  });
  it("liquidation price = 0.7353", () => {
    expect(formatUsdc(liquidationPrice(debt, tokens, 8500n), 4)).toBe("$0.7353");
  });
  it("LTV 63.3%", () => {
    expect(formatBps(ltvBps(tokens, fv, debt))).toBe("63.25%");
  });
  it("no debt -> infinite HF, zero liq price", () => {
    expect(healthFactor(tokens, fv, 8500n, 0n)).toBe(MAX_UINT256);
    expect(formatHf(MAX_UINT256)).toBe("∞");
    expect(liquidationPrice(0n, tokens, 8500n)).toBe(0n);
  });
  it("PD 50% -> fair 0.70 -> HF ≈ 0.99 with 2,400 debt", () => {
    const fair = cashFlowFairValue({
      face: 1_000_000n, pdBps: 5000n, lgdBps: 6000n, discountRateBps: 1200n,
      status: 0, maturity: 0n, now: 1_000n,
    });
    expect(fair).toBe(700_000n);
    const hf = healthFactor(tokens, fair, 8500n, 2_400_000_000n);
    expect(Number(hf) / 1e18).toBeCloseTo(0.9917, 4);
  });
  it("60d worked example fair value ≈ 0.968888 (floor: 968887)", () => {
    const fair = cashFlowFairValue({
      face: 1_000_000n, pdBps: 200n, lgdBps: 6000n, discountRateBps: 1200n,
      status: 0, maturity: 60n * 86_400n, now: 0n,
    });
    expect(fair).toBe(968_887n);
  });
  it("headroom, withdrawable collateral, tiers, discount", () => {
    expect(borrowHeadroom(tokens, fv, 8000n, debt)).toBe(661_600_000n);
    // debt 2,500 needs collateral >= 2500/(0.988*0.8) = 3,162.9... tokens
    const w = withdrawableCollateral(tokens, fv, 8000n, debt);
    expect(w > 836n * 10n ** 18n && w < 838n * 10n ** 18n).toBe(true);
    expect(hfLevel(16n * 10n ** 17n)).toBe("safe");
    expect(hfLevel(13n * 10n ** 17n)).toBe("caution");
    expect(hfLevel(10n ** 18n)).toBe("danger");
    expect(hfLevel(MAX_UINT256)).toBe("none");
    expect(discountToFaceBps(1_000_000n, 988_000n)).toBe(120n);
  });
});

describe("format parsing", () => {
  it("parses valid and rejects invalid input", () => {
    expect(parseUsdc("1,234.56")).toBe(1_234_560_000n);
    expect(parseUsdc("$5")).toBe(5_000_000n);
    expect(parseUsdc(".5")).toBe(500_000n);
    expect(parseUsdc("1.1234567")).toBeUndefined();
    expect(parseUsdc("")).toBeUndefined();
    expect(parseUsdc("-1")).toBeUndefined();
    expect(parseUsdc("1e3")).toBeUndefined();
    expect(parseToken("0.000000000000000001")).toBe(1n);
    expect(formatToken(4_000n * 10n ** 18n)).toBe("4,000.00");
    expect(formatUsdc(-1_500_000n)).toBe("-$1.50");
  });
});
