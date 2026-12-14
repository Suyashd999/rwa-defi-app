/**
 * Pure helpers for the validator's risk-parameter form (ONBOARDING-SPEC 6.4, C-RISK).
 * Percent strings <-> bps, per-field bound messages mirroring AssetOnboarding.validateRiskParams,
 * and the live fair-value preview built on lib/risk.ts (same formula as RiskEngine.fairValue).
 */
import { RISK_BOUNDS, validateRiskParams, type RiskParams } from "@/lib/onboarding";
import { BPS, WAD, cashFlowFairValue, discountToFaceBps, maxBorrow } from "@/lib/risk";

/** USDC 6dp face per 1e18 tokens (AssetOnboarding.FACE_VALUE_PER_TOKEN). */
export const FACE_VALUE_PER_TOKEN = 1_000_000n;

export const RISK_FIELDS = ["pdBps", "lgdBps", "discountRateBps", "maxLtvBps", "liqThresholdBps", "liqBonusBps"] as const;
export type RiskField = (typeof RISK_FIELDS)[number];

export type RiskInputs = Record<RiskField, string>;

const pct = (bps: number) => `${(bps / 100).toFixed(2).replace(/\.?0+$/, "")}%`;

/** Field label, bound hint and the range used by the inline error (inclusive, bps). */
export const RISK_FIELD_META: Record<RiskField, { label: string; hint: string }> = {
  pdBps: { label: "Probability of default (PD)", hint: `${pct(RISK_BOUNDS.pd[0])} to ${pct(RISK_BOUNDS.pd[1])}` },
  lgdBps: { label: "Loss given default (LGD)", hint: `${pct(RISK_BOUNDS.lgd[0])} to ${pct(RISK_BOUNDS.lgd[1])}` },
  discountRateBps: { label: "Discount rate (annual)", hint: `${pct(RISK_BOUNDS.rate[0])} to ${pct(RISK_BOUNDS.rate[1])}` },
  maxLtvBps: { label: "Max LTV", hint: `${pct(RISK_BOUNDS.ltv[0])} to ${pct(RISK_BOUNDS.ltv[1])}` },
  liqThresholdBps: { label: "Liquidation threshold", hint: `above max LTV, at most ${pct(RISK_BOUNDS.liqMax)}` },
  liqBonusBps: { label: "Liquidation bonus", hint: `${pct(RISK_BOUNDS.bonus[0])} to ${pct(RISK_BOUNDS.bonus[1])}` },
};

/** bps -> "3", "60", "12.5", "0.01" (percent string for an input). */
export function bpsToPercentInput(bps: number): string {
  const whole = Math.trunc(bps / 100);
  const frac = bps % 100;
  if (frac === 0) return String(whole);
  return `${whole}.${String(frac).padStart(2, "0").replace(/0$/, "")}`;
}

/** "3", "3.5", "3.05", "0.01" -> bps. Integer arithmetic on the string; undefined for invalid / >2 decimals. */
export function percentInputToBps(input: string): number | undefined {
  const s = input.trim().replace(/%$/, "").trim();
  const m = /^(\d{1,3})(?:\.(\d{0,2}))?$/.exec(s);
  if (!m) return undefined;
  const whole = Number(m[1]);
  const frac = Number((m[2] ?? "").padEnd(2, "0"));
  return whole * 100 + frac;
}

export function inputsFromParams(p: RiskParams): RiskInputs {
  return {
    pdBps: bpsToPercentInput(p.pdBps),
    lgdBps: bpsToPercentInput(p.lgdBps),
    discountRateBps: bpsToPercentInput(p.discountRateBps),
    maxLtvBps: bpsToPercentInput(p.maxLtvBps),
    liqThresholdBps: bpsToPercentInput(p.liqThresholdBps),
    liqBonusBps: bpsToPercentInput(p.liqBonusBps),
  };
}

export type ParsedRisk = {
  /** set only when every field parses (bounds not yet checked) */
  params?: RiskParams;
  /** per-field inline error (parse or bound), in field order */
  errors: Partial<Record<RiskField, string>>;
  /** first error overall (same order as the contract), undefined when valid */
  firstError?: string;
};

/**
 * Parses the six percent inputs and evaluates every bound independently (so each field shows its own
 * inline error), then runs the authoritative validateRiskParams (contract order) for `firstError`.
 */
export function parseRiskInputs(inputs: RiskInputs): ParsedRisk {
  const errors: Partial<Record<RiskField, string>> = {};
  const parsed: Partial<Record<RiskField, number>> = {};
  for (const f of RISK_FIELDS) {
    const v = percentInputToBps(inputs[f]);
    if (v === undefined) errors[f] = "Enter a percentage with at most 2 decimals";
    else parsed[f] = v;
  }
  const inRange = (v: number | undefined, [lo, hi]: [number, number]) => v === undefined || (v >= lo && v <= hi);
  const b = RISK_BOUNDS;
  if (!errors.pdBps && !inRange(parsed.pdBps, b.pd)) errors.pdBps = `PD must be ${pct(b.pd[0])}-${pct(b.pd[1])}`;
  if (!errors.lgdBps && !inRange(parsed.lgdBps, b.lgd)) errors.lgdBps = `LGD must be ${pct(b.lgd[0])}-${pct(b.lgd[1])}`;
  if (!errors.discountRateBps && !inRange(parsed.discountRateBps, b.rate))
    errors.discountRateBps = `Discount rate must be ${pct(b.rate[0])}-${pct(b.rate[1])}`;
  if (!errors.maxLtvBps && !inRange(parsed.maxLtvBps, b.ltv)) errors.maxLtvBps = `Max LTV must be ${pct(b.ltv[0])}-${pct(b.ltv[1])}`;
  if (!errors.liqThresholdBps && parsed.liqThresholdBps !== undefined) {
    const t = parsed.liqThresholdBps;
    if (t > b.liqMax) errors.liqThresholdBps = `Liquidation threshold must be at most ${pct(b.liqMax)}`;
    else if (parsed.maxLtvBps !== undefined && t <= parsed.maxLtvBps)
      errors.liqThresholdBps = "Liquidation threshold must be above max LTV";
  }
  if (!errors.liqBonusBps && !inRange(parsed.liqBonusBps, b.bonus))
    errors.liqBonusBps = `Liquidation bonus must be ${pct(b.bonus[0])}-${pct(b.bonus[1])}`;
  if (!errors.liqBonusBps && !errors.liqThresholdBps && parsed.liqThresholdBps !== undefined && parsed.liqBonusBps !== undefined) {
    if (parsed.liqThresholdBps * (10_000 + parsed.liqBonusBps) >= 10_000 * 10_000)
      errors.liqBonusBps = "Threshold x (1 + bonus) must stay below 100% (bonus unpayable)";
  }

  const complete = RISK_FIELDS.every((f) => parsed[f] !== undefined);
  const params = complete ? (parsed as RiskParams) : undefined;
  let firstError: string | undefined = RISK_FIELDS.map((f) => errors[f]).find(Boolean);
  if (!firstError && params) {
    const v = validateRiskParams(params);
    if (!v.ok) firstError = v.reason;
  }
  return { params, errors, firstError };
}

export type RiskPreview = {
  /** USDC 6dp per token, RiskEngine.fairValue at `now` for a fresh (Active) token */
  fairValuePerToken: bigint;
  /** expected value at maturity without time discount: face x (1 - PD x LGD) */
  expectedAtMaturity: bigint;
  /** bps below face (positive = discount) */
  discountToFaceBps: bigint;
  /** USDC 6dp value of the whole order (faceAmount tokens) */
  orderValue: bigint;
  /** USDC 6dp max borrow against 1,000 tokens at max LTV */
  maxBorrowPer1000: bigint;
  /** threshold x (1 + bonus) in bps; must be < 10,000 */
  liqCoverBps: number;
  liqCoverOk: boolean;
  /** seconds to maturity used by the discount */
  secondsToMaturity: bigint;
};

/** Live preview for the form (spec 6.4): same formula as RiskEngine.fairValue via lib/risk.cashFlowFairValue. */
export function riskPreview(p: RiskParams, faceAmount: bigint, dueDate: bigint, now: bigint): RiskPreview {
  const fv = cashFlowFairValue({
    face: FACE_VALUE_PER_TOKEN,
    pdBps: BigInt(p.pdBps),
    lgdBps: BigInt(p.lgdBps),
    discountRateBps: BigInt(p.discountRateBps),
    status: 0,
    maturity: dueDate,
    now,
  });
  const expected = cashFlowFairValue({
    face: FACE_VALUE_PER_TOKEN,
    pdBps: BigInt(p.pdBps),
    lgdBps: BigInt(p.lgdBps),
    discountRateBps: BigInt(p.discountRateBps),
    status: 0,
    maturity: now,
    now,
  });
  const liqCoverBps = Math.floor((p.liqThresholdBps * (10_000 + p.liqBonusBps)) / 10_000);
  return {
    fairValuePerToken: fv,
    expectedAtMaturity: expected,
    discountToFaceBps: discountToFaceBps(FACE_VALUE_PER_TOKEN, fv) ?? 0n,
    // tokens = faceAmount * 1e12; value = tokens * fv / 1e18 = faceAmount * fv / 1e6
    orderValue: (faceAmount * fv) / FACE_VALUE_PER_TOKEN,
    maxBorrowPer1000: maxBorrow(1_000n * WAD, fv, BigInt(p.maxLtvBps)),
    liqCoverBps,
    liqCoverOk: BigInt(p.liqThresholdBps) * (BPS + BigInt(p.liqBonusBps)) < BPS * BPS,
    secondsToMaturity: dueDate > now ? dueDate - now : 0n,
  };
}
