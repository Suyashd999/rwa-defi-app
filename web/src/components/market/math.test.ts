import { describe, expect, it } from "vitest";

import { buyCost, signedBps } from "./math";

describe("buyCost", () => {
  it("matches the demo script: 4,000 INV-ACME @ 0.98 = 3,920 USDC", () => {
    expect(buyCost(4_000n * 10n ** 18n, 980_000n)).toBe(3_920_000_000n);
  });
  it("rounds up like Math.mulDiv(..., Ceil)", () => {
    expect(buyCost(1n, 1n)).toBe(1n); // 1 wei of token still costs 1 micro-USDC
    expect(buyCost(10n ** 18n, 65_000_000n)).toBe(65_000_000n);
    expect(buyCost(0n, 65_000_000n)).toBe(0n);
  });
});

describe("signedBps", () => {
  it("adds an explicit sign", () => {
    expect(signedBps(120n)).toBe("+1.20%");
    expect(signedBps(-80n)).toBe("-0.80%");
    expect(signedBps(0n)).toBe("0.00%");
    expect(signedBps(undefined)).toBe("—");
  });
});
