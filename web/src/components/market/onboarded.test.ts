import { describe, expect, it } from "vitest";

import type { MarketAsset } from "./onboarded";
import { listBlockForStatus, listingAvailability, tokenStateOf } from "./onboarded";

const WAD = 10n ** 18n;
const seller = "0x90F79bf6EB2c4f870365E785982E1f101E93b906" as const;

const asset = (over: Partial<MarketAsset> = {}): MarketAsset =>
  ({
    key: null, source: "onboarding", address: "0x0000000000000000000000000000000000000abc", name: "Work Order SC-1", symbol: "WO-1",
    totalSupply: 0n, maxSupply: 0n, faceValuePerToken: 1_000_000n, maturity: 0n, documentHash: "0x", status: 0,
    statusLabel: "Active", graceEndsAt: 0n, settlementPool: 0n, fairValue: 960_000n, fairValueStatus: "ok", isStale: false,
    spot: { usdPerToken: 0n, updatedAt: 0n }, discountToFaceBps: 400n,
    config: { kind: 0, kindLabel: "Cash flow", listed: true, maxLtvBps: 7000n, liqThresholdBps: 8000n, liqBonusBps: 500n, discountRateBps: 1200n, pdBps: 300n, lgdBps: 6000n, maxPriceAge: 0n },
    ...over,
  }) as MarketAsset;

const listing = (over: Partial<{ remaining: bigint; sellerBalance: bigint; sellerAllowance: bigint }> = {}) => ({
  id: 3n, seller, remaining: 1_000n * WAD, pricePerToken: 960_000n, sellerBalance: 1_000n * WAD, sellerAllowance: 1_000n * WAD, ...over,
});

describe("listingAvailability (onboarded assets, spec 6.8)", () => {
  it("is ok when the seller funds the whole remaining amount", () => {
    expect(listingAvailability(listing(), asset(), true)).toEqual({ kind: "ok" });
  });
  it("marks settled and defaulted tokens as stale with the guard texts", () => {
    expect(listingAvailability(listing(), asset({ status: 3 }), true)).toEqual({
      kind: "stale", reason: "Token settled: holders redeem at par; this listing is stale",
    });
    expect(listingAvailability(listing(), asset({ status: 2, fairValue: 400_000n }), true)).toEqual({
      kind: "stale", reason: "Token defaulted: fair value $0.4000; this listing is stale",
    });
  });
  it("greys out listings the seller can no longer fill", () => {
    expect(listingAvailability(listing({ sellerBalance: 10n * WAD }), asset(), true)).toEqual({
      kind: "unfillable", reason: "Seller holds only 10.00; listing cannot be filled",
    });
    expect(listingAvailability(listing({ sellerAllowance: 0n }), asset(), true)).toEqual({
      kind: "unfillable", reason: "Seller's approval is below this amount; listing cannot be filled",
    });
  });
  it("never shows a listing as fillable before funding is read", () => {
    expect(listingAvailability(listing(), asset(), false).kind).toBe("loading");
    expect(listingAvailability(listing(), undefined, true).kind).toBe("loading");
  });
});

describe("tokenStateOf / listBlockForStatus", () => {
  it("maps asset reads to the guard token state", () => {
    expect(tokenStateOf(asset({ status: 1, graceEndsAt: 99n }))).toMatchObject({ status: 1, graceEndsAt: 99n, fairValue: 960_000n });
  });
  it("blocks listing stale onboarded tokens but never seed assets", () => {
    expect(listBlockForStatus(asset({ status: 3 }))).toMatch(/settled/);
    expect(listBlockForStatus(asset({ status: 2 }))).toMatch(/defaulted/);
    expect(listBlockForStatus(asset())).toBeNull();
    expect(listBlockForStatus(asset({ source: "seed", key: "INV_ACME", status: 3 }))).toBeNull();
  });
});
