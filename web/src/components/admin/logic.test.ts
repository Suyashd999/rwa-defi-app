import { describe, expect, it } from "vitest";

import {
  bpsToPercentText,
  configToDraftText,
  kycExpiry,
  parseAddress,
  parseRiskDraft,
  payoutPerToken,
  previewFairValue,
  priceAge,
  priceMove,
  resolveClaimHash,
  settleBlockers,
  settlementRequired,
  settlementShortfall,
  validateRiskDraft,
  type ConfigLike,
} from "./logic";

const acme: ConfigLike = {
  maxLtvBps: 8000n, liqThresholdBps: 8500n, liqBonusBps: 500n, discountRateBps: 1200n,
  pdBps: 200n, lgdBps: 6000n, maxPriceAge: 0n,
};
const E18 = 10n ** 18n;

describe("risk draft", () => {
  it("round-trips config <-> text", () => {
    const text = configToDraftText(acme);
    expect(text).toEqual({
      maxLtv: "80", liqThreshold: "85", bonus: "5", discountRate: "12", pd: "2", lgd: "60", maxPriceAge: "0",
    });
    const { draft, fieldErrors } = parseRiskDraft(text);
    expect(fieldErrors).toEqual({});
    expect(draft).toEqual(acme);
  });

  it("formats fractional percents", () => {
    expect(bpsToPercentText(250n)).toBe("2.5");
    expect(bpsToPercentText(5n)).toBe("0.05");
    expect(bpsToPercentText(5000n)).toBe("50");
  });

  it("flags unparsable and overflowing fields", () => {
    const t = { ...configToDraftText(acme), pd: "abc", maxLtv: "700", maxPriceAge: "-1" };
    const { draft, fieldErrors } = parseRiskDraft(t);
    expect(draft).toBeUndefined();
    expect(Object.keys(fieldErrors).sort()).toEqual(["maxLtv", "maxPriceAge", "pd"]);
  });

  it("mirrors setConfig requires", () => {
    const ok = { ...acme };
    expect(validateRiskDraft(ok)).toEqual([]);
    expect(validateRiskDraft({ ...ok, liqThresholdBps: 8000n })).toHaveLength(1); // threshold == LTV
    expect(validateRiskDraft({ ...ok, pdBps: 10_001n })).toHaveLength(1);
    expect(validateRiskDraft({ ...ok, lgdBps: 10_001n })).toHaveLength(1);
    // 9500 * 10600 = 100.7M >= 1e8 -> unpayable
    expect(validateRiskDraft({ ...ok, maxLtvBps: 9000n, liqThresholdBps: 9500n, liqBonusBps: 600n })).toHaveLength(1);
    // 9500 * 10500 = 99.75M < 1e8 -> fine
    expect(validateRiskDraft({ ...ok, maxLtvBps: 9000n, liqThresholdBps: 9500n, liqBonusBps: 500n })).toEqual([]);
  });

  it("previews demo fair values (PD 2% -> 0.988, PD 50% -> 0.70 at maturity)", () => {
    const base = { face: 1_000_000n, status: 0, maturity: 1000n, now: 1000n };
    expect(previewFairValue({ ...base, draft: parseRiskDraft(configToDraftText(acme)).draft! })).toBe(988_000n);
    expect(previewFairValue({ ...base, draft: { ...acme, pdBps: 5000n } })).toBe(700_000n);
  });
});

describe("cash flows", () => {
  it("per-token payout = amount / supply", () => {
    expect(payoutPerToken(2_500_000_000n, 100_000n * E18)).toBe(25_000n); // $0.025
    expect(payoutPerToken(1n, 0n)).toBeUndefined();
  });

  it("settlement quick-fill = supply x face - pool", () => {
    expect(settlementRequired(100_000n * E18, 1_000_000n)).toBe(100_000_000_000n);
    expect(settlementShortfall(100_000n * E18, 1_000_000n, 0n)).toBe(100_000_000_000n);
    expect(settlementShortfall(100_000n * E18, 1_000_000n, 40_000_000_000n)).toBe(60_000_000_000n);
    expect(settlementShortfall(100_000n * E18, 1_000_000n, 200_000_000_000n)).toBe(0n);
  });

  it("markSettled blockers", () => {
    const ok = { status: 0, maturity: 10n, now: 10n, pool: 5n, required: 5n };
    expect(settleBlockers(ok)).toEqual([]);
    expect(settleBlockers({ ...ok, now: 9n })).toHaveLength(1);
    expect(settleBlockers({ ...ok, pool: 4n })).toHaveLength(1);
    expect(settleBlockers({ ...ok, status: 1, now: 0n, pool: 0n })).toHaveLength(3);
  });
});

describe("price feed", () => {
  it("applies the 20% guard exactly like the contract", () => {
    expect(priceMove(65_000_000n, 78_000_000n)?.exceedsGuard).toBe(false); // +20.00% allowed
    expect(priceMove(65_000_000n, 78_000_001n)?.exceedsGuard).toBe(true);
    expect(priceMove(65_000_000n, 52_000_000n)?.exceedsGuard).toBe(false); // -20.00% allowed
    expect(priceMove(65_000_000n, 51_999_999n)?.exceedsGuard).toBe(true);
    expect(priceMove(65_000_000n, 65_000_000n)).toEqual({ diffBps: 0n, negative: false, exceedsGuard: false });
    expect(priceMove(0n, 5n)).toBeUndefined();
  });

  it("price age", () => {
    expect(priceAge(1_100n, 1_000n)).toBe(100n);
    expect(priceAge(900n, 1_000n)).toBe(0n);
    expect(priceAge(900n, 0n)).toBe(0n);
  });
});

describe("compliance inputs", () => {
  it("parses addresses and claim hashes", () => {
    expect(parseAddress(" 0xa0Ee7A142d267C1f36714E4a8F75612F20a79720 ")).toBe("0xa0Ee7A142d267C1f36714E4a8F75612F20a79720");
    expect(parseAddress("0x123")).toBeUndefined();
    expect(resolveClaimHash("")).toBe(`0x${"0".repeat(64)}`);
    const h = `0x${"ab".repeat(32)}`;
    expect(resolveClaimHash(h)).toBe(h);
    expect(resolveClaimHash("kyc-demo")).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it("KYC expiry defaults to +days", () => {
    expect(kycExpiry(1_000n, "365")).toBe(1_000n + 365n * 86_400n);
    expect(kycExpiry(1_000n, "0")).toBeUndefined();
    expect(kycExpiry(1_000n, "1.5")).toBeUndefined();
  });
});
