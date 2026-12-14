import { describe, expect, it } from "vitest";

import { DEFAULT_RISK_PARAMS, validateRiskParams } from "@/lib/onboarding";
import { cashFlowFairValue } from "@/lib/risk";

import {
  bpsToPercentInput,
  inputsFromParams,
  parseRiskInputs,
  percentInputToBps,
  riskPreview,
} from "./risk-form-math";

const DAY = 86_400n;

describe("percent <-> bps", () => {
  it("round-trips the defaults", () => {
    const inputs = inputsFromParams(DEFAULT_RISK_PARAMS);
    expect(inputs).toEqual({ pdBps: "3", lgdBps: "60", discountRateBps: "12", maxLtvBps: "70", liqThresholdBps: "80", liqBonusBps: "5" });
    expect(parseRiskInputs(inputs).params).toEqual(DEFAULT_RISK_PARAMS);
  });

  it("parses decimals exactly with integer arithmetic", () => {
    expect(percentInputToBps("0.01")).toBe(1);
    expect(percentInputToBps("3.5")).toBe(350);
    expect(percentInputToBps("3.05")).toBe(305);
    expect(percentInputToBps("12.34%")).toBe(1234);
    expect(percentInputToBps("5.")).toBe(500);
    expect(bpsToPercentInput(305)).toBe("3.05");
    expect(bpsToPercentInput(350)).toBe("3.5");
    expect(bpsToPercentInput(1)).toBe("0.01");
  });

  it("rejects invalid input", () => {
    for (const s of ["", "abc", "-1", "1.234", "1e2", ".5"]) expect(percentInputToBps(s)).toBeUndefined();
  });
});

describe("parseRiskInputs", () => {
  const base = inputsFromParams(DEFAULT_RISK_PARAMS);

  it("is valid for the defaults", () => {
    const r = parseRiskInputs(base);
    expect(r.firstError).toBeUndefined();
    expect(r.errors).toEqual({});
  });

  it("flags each bound inline, matching the contract messages", () => {
    expect(parseRiskInputs({ ...base, pdBps: "0" }).errors.pdBps).toBe("PD must be 0.01%-50%");
    expect(parseRiskInputs({ ...base, pdBps: "50.01" }).errors.pdBps).toBe("PD must be 0.01%-50%");
    expect(parseRiskInputs({ ...base, lgdBps: "9" }).errors.lgdBps).toBe("LGD must be 10%-100%");
    expect(parseRiskInputs({ ...base, discountRateBps: "51" }).errors.discountRateBps).toBe("Discount rate must be 1%-50%");
    expect(parseRiskInputs({ ...base, maxLtvBps: "81" }).errors.maxLtvBps).toBe("Max LTV must be 10%-80%");
    expect(parseRiskInputs({ ...base, liqThresholdBps: "70" }).errors.liqThresholdBps).toBe("Liquidation threshold must be above max LTV");
    expect(parseRiskInputs({ ...base, liqThresholdBps: "91" }).errors.liqThresholdBps).toBe("Liquidation threshold must be at most 90%");
    expect(parseRiskInputs({ ...base, liqBonusBps: "16" }).errors.liqBonusBps).toBe("Liquidation bonus must be 1%-15%");
  });

  it("flags an unpayable bonus (threshold x (1 + bonus) >= 100%)", () => {
    const r = parseRiskInputs({ ...base, maxLtvBps: "80", liqThresholdBps: "90", liqBonusBps: "12" });
    expect(r.errors.liqBonusBps).toMatch(/bonus unpayable/);
    expect(r.firstError).toMatch(/bonus unpayable/);
  });

  it("agrees with validateRiskParams on every sampled combination", () => {
    const samples = ["0", "0.01", "1", "5", "10", "12", "50", "60", "70", "80", "85", "90", "100"];
    for (const ltv of samples)
      for (const liq of samples)
        for (const bonus of ["0.5", "1", "5", "11", "15", "16"]) {
          const r = parseRiskInputs({ ...base, maxLtvBps: ltv, liqThresholdBps: liq, liqBonusBps: bonus });
          expect(r.params).toBeDefined();
          expect(r.firstError === undefined).toBe(validateRiskParams(r.params!).ok);
        }
  });
});

describe("riskPreview", () => {
  it("uses the same formula as RiskEngine (about $0.9797 for 7 days with defaults)", () => {
    const now = 1_800_000_000n;
    const due = now + 7n * DAY;
    const p = riskPreview(DEFAULT_RISK_PARAMS, 50_000_000_000n, due, now);
    const expected = cashFlowFairValue({ face: 1_000_000n, pdBps: 300n, lgdBps: 6_000n, discountRateBps: 1_200n, status: 0, maturity: due, now });
    expect(p.fairValuePerToken).toBe(expected);
    expect(Number(p.fairValuePerToken) / 1e6).toBeCloseTo(0.9797, 4);
    expect(p.expectedAtMaturity).toBe(982_000n);
    expect(p.orderValue).toBe((50_000_000_000n * expected) / 1_000_000n);
    expect(p.maxBorrowPer1000).toBe((1_000n * expected * 7_000n) / 10_000n);
    expect(p.liqCoverBps).toBe(8_400);
    expect(p.liqCoverOk).toBe(true);
    expect(p.discountToFaceBps).toBeGreaterThan(0n);
  });

  it("stops discounting time once the due date has passed", () => {
    const now = 1_800_000_000n;
    const p = riskPreview(DEFAULT_RISK_PARAMS, 1_000_000n, now - DAY, now);
    expect(p.fairValuePerToken).toBe(982_000n);
    expect(p.secondsToMaturity).toBe(0n);
  });
});
