import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { zeroAddress, zeroHash, type Address, type Hex } from "viem";

import {
  APP_STATES,
  DEFAULT_RISK_PARAMS,
  REVERT_MESSAGES,
  displayStage,
  isExpirable,
  isValidNote,
  normalizeRef,
  refKeyOf,
  revertMessage,
  termsHashOf,
  toApplication,
  validateRiskParams,
  type Application,
  type RawApplication,
} from "./onboarding";
import { makeApp } from "./onboarding.fixtures";

const ISSUER = "0x90F79bf6EB2c4f870365E785982E1f101E93b906" as Address;
const DEBTOR = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65" as Address;
const OB = "0x59b670e9fA9D0A427751Af201D676719a970857b" as Address;

describe("hash parity with AssetOnboarding", () => {
  it("termsHashOf matches the forge vector (test_termsHash_vector)", () => {
    const h = termsHashOf(31337, "0xa23D88253daCB292104f5759bE2e4FC34e784d65", {
      id: 1n,
      revision: 1,
      issuer: "0x7cE2157fA69F6fd9a31F9e973B45c191ab43001d",
      debtor: "0x776F7b2a9F9cE7e0e272d2BAc52627E40297b251",
      faceAmount: 50_000_000_000n,
      dueDate: 1_700_604_800n,
      documentHash: "0xd109394fc55c445cfb6dec7b5d0f7c7f8bfa90cdfd00b68f11863f3ef47d0cfe",
      refKey: "0x22573da5d24b98aa020880cba3378ed2254202a1322f1ef24e3baf76c4c923df",
    });
    expect(h).toBe("0xbc83e2f0607a68b4262fc88a9f51d96280847c6411337d9074608d49733a2a7e");
  });

  it("termsHashOf matches a cast abi-encode vector (uint32 revision, uint64 due date)", () => {
    const h = termsHashOf(31337, OB, {
      id: 7n, revision: 2, issuer: ISSUER, debtor: DEBTOR, faceAmount: 50_000_000_000n, dueDate: 1_767_225_600n,
      documentHash: `0x${"11".repeat(32)}`, refKey: `0x${"22".repeat(32)}`,
    });
    expect(h).toBe("0x1af94a2a94dd5d08b4eff23955cb26fa1cf4c367fd1d0093ebd5062924fb268b");
  });

  it("refKeyOf matches the deployed contract's refKeyOf", () => {
    expect(refKeyOf(DEBTOR, "SC-2026-0142")).toBe("0x6f2675a7437848c0bab38508f38bfdcb332a71ae54ee9320d9c4602889ba047c");
  });

  it("toApplication computes termsHash and maps enums / zero addresses", () => {
    const raw: RawApplication = {
      id: 1n, issuer: ISSUER, debtor: DEBTOR, validator: zeroAddress, approvedBy: zeroAddress, state: 2, debtorStatus: 1,
      revision: 1, dueDate: 5n, submittedAt: 1n, decidedAt: 0n, tokenizedAt: 0n, repaidAt: 0n, faceAmount: 1n,
      documentHash: `0x${"11".repeat(32)}` as Hex, refKey: `0x${"22".repeat(32)}` as Hex, debtorTermsHash: zeroHash,
      priorDocApp: 0n, priorRefApp: 3n,
      risk: { pdBps: 0, lgdBps: 0, discountRateBps: 0, maxLtvBps: 0, liqThresholdBps: 0, liqBonusBps: 0 },
      token: zeroAddress, workOrderRef: "A", debtorName: "B", debtorCheck: "",
    };
    const a = toApplication(raw, 31337, OB);
    expect(a.state).toBe("InReview");
    expect(a.debtorStatus).toBe("Confirmed");
    expect(a.validator).toBeNull();
    expect(a.token).toBeNull();
    expect(a.risk).toBeNull();
    expect(a.priorRefApp).toBe(3n);
    expect(a.termsHash).toBe(termsHashOf(31337, OB, a));
  });
});

describe("normalizeRef", () => {
  it("uppercases, strips disallowed characters and caps at 32", () => {
    expect(normalizeRef("sc-2026/0142.a_b")).toBe("SC-2026/0142.A_B");
    expect(normalizeRef("a b!c#d")).toBe("ABCD");
    expect(normalizeRef("x".repeat(40))).toHaveLength(32);
    expect(normalizeRef("")).toBe("");
  });
});

describe("validateRiskParams", () => {
  it("accepts the defaults", () => {
    expect(validateRiskParams(DEFAULT_RISK_PARAMS)).toEqual({ ok: true });
  });
  it("rejects each bound in contract order", () => {
    const bad = (p: Partial<typeof DEFAULT_RISK_PARAMS>) => validateRiskParams({ ...DEFAULT_RISK_PARAMS, ...p });
    expect(bad({ pdBps: 0 })).toMatchObject({ ok: false, field: "pdBps", reason: "PD must be 0.01%-50%" });
    expect(bad({ pdBps: 5001 })).toMatchObject({ ok: false, field: "pdBps" });
    expect(bad({ lgdBps: 999 })).toMatchObject({ ok: false, field: "lgdBps" });
    expect(bad({ discountRateBps: 5001 })).toMatchObject({ ok: false, field: "discountRateBps" });
    expect(bad({ maxLtvBps: 8001 })).toMatchObject({ ok: false, field: "maxLtvBps" });
    expect(bad({ liqThresholdBps: 7000 })).toMatchObject({ ok: false, field: "liqThresholdBps" });
    expect(bad({ liqThresholdBps: 9001 })).toMatchObject({ ok: false, field: "liqThresholdBps" });
    expect(bad({ liqBonusBps: 99 })).toMatchObject({ ok: false, field: "liqBonusBps" });
    // 9000 * (10000 + 1200) = 100.8M >= 100M -> bonus unpayable
    expect(bad({ maxLtvBps: 8000, liqThresholdBps: 9000, liqBonusBps: 1200 })).toMatchObject({ ok: false, reason: expect.stringContaining("unpayable") });
    expect(bad({ pdBps: 1.5 })).toMatchObject({ ok: false, field: "pdBps" });
  });
});

describe("displayStage (state labels)", () => {
  it("maps every pre-tokenization and terminal state", () => {
    const now = 0n;
    const expected: Record<string, string> = {
      Submitted: "Submitted", InReview: "In review", ChangesRequested: "Changes requested", Approved: "Approved",
      Rejected: "Rejected", Withdrawn: "Withdrawn", Cancelled: "Cancelled", Expired: "Expired", Repaid: "Repaid",
      WrittenOff: "Written off",
    };
    for (const [state, label] of Object.entries(expected)) {
      expect(displayStage(makeApp({ state: state as Application["state"] }), undefined, now)).toBe(label);
    }
  });
  it("derives the tokenized sub-stage from token status and chain time", () => {
    const app = makeApp({ state: "Tokenized", dueDate: 100n });
    expect(displayStage(app, 0, 99n)).toBe("Tokenized");
    expect(displayStage(app, 0, 100n)).toBe("Overdue");
    expect(displayStage(app, 1, 50n)).toBe("Grace");
    expect(displayStage(app, 2, 50n)).toBe("Defaulted");
    expect(displayStage(app, 3, 50n)).toBe("Settled (reconcile)");
    expect(displayStage(app, undefined, 500n)).toBe("Tokenized");
  });
  it("flags expirable open applications only", () => {
    expect(isExpirable(makeApp({ state: "Approved", dueDate: 10n }), 10n)).toBe(true);
    expect(isExpirable(makeApp({ state: "Approved", dueDate: 10n }), 9n)).toBe(false);
    expect(isExpirable(makeApp({ state: "Tokenized", dueDate: 10n }), 20n)).toBe(false);
    expect(isExpirable(makeApp({ state: "Submitted", dueDate: 10n }), undefined)).toBe(false);
  });
  it("has a label for every enum value", () => {
    expect(APP_STATES).toHaveLength(12);
  });
});

describe("notes and revert messages", () => {
  it("validates 1..280 bytes (UTF-8)", () => {
    expect(isValidNote("")).toBe(false);
    expect(isValidNote("x")).toBe(true);
    expect(isValidNote("x".repeat(280))).toBe(true);
    expect(isValidNote("x".repeat(281))).toBe(false);
    expect(isValidNote("é".repeat(141))).toBe(false); // 282 bytes
  });
  it("maps revert strings to UI messages and passes unknown ones through", () => {
    expect(revertMessage("admin cannot be validator")).toContain("four-eyes");
    expect(revertMessage("conflict of interest")).toBe("You are the issuer or debtor on this work order.");
    expect(revertMessage("something else")).toBe("something else");
    expect(Object.keys(REVERT_MESSAGES).length).toBeGreaterThan(60);
  });
  it("covers every revert string of AssetOnboarding.sol", () => {
    const src = readFileSync(path.resolve(process.cwd(), "../contracts/src/AssetOnboarding.sol"), "utf8");
    const strings = [...src.matchAll(/uint256 private constant E_[A-Z_]+ = \d+; \/\/ "([^"]+)"/g)].map((m) => m[1] as string);
    expect(strings.length).toBeGreaterThan(60);
    const missing = strings.filter((s) => !(s in REVERT_MESSAGES));
    expect(missing).toEqual([]);
  });
});
