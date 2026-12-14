import { describe, expect, it } from "vitest";
import type { Address } from "viem";

import { APP_STATES, type Application, type AppState } from "@/lib/onboarding";

import { MSG, notAvailable } from "@/lib/onboarding-guards";

import { claimsOf, countByState, filterForTab, isConflicted, parseAppParam, roleBeforeState, tabCounts } from "./review-logic";

const ISSUER = "0x90F79bf6EB2c4f870365E785982E1f101E93b906" as Address;
const DEBTOR = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65" as Address;
const VALIDATOR = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc" as Address;
const OTHER = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as Address;

const app = (id: number, state: AppState, validator: Address | null = null) =>
  ({ id: BigInt(id), issuer: ISSUER, debtor: DEBTOR, state, validator }) as unknown as Application;

const apps = [
  app(1, "Submitted"),
  app(2, "InReview", VALIDATOR),
  app(3, "InReview", OTHER),
  app(4, "Approved", VALIDATOR),
  app(5, "Submitted"),
];

describe("review-logic", () => {
  it("detects conflicts case-insensitively", () => {
    expect(isConflicted(apps[0], ISSUER.toLowerCase())).toBe("the issuer");
    expect(isConflicted(apps[0], DEBTOR)).toBe("the debtor");
    expect(isConflicted(apps[0], VALIDATOR)).toBeUndefined();
    expect(isConflicted(apps[0], undefined)).toBeUndefined();
  });

  it("filters tabs", () => {
    expect(filterForTab(apps, "queue", VALIDATOR).map((a) => a.id)).toEqual([1n, 5n]);
    expect(filterForTab(apps, "mine", VALIDATOR).map((a) => a.id)).toEqual([2n]);
    expect(filterForTab(apps, "all", VALIDATOR)).toHaveLength(5);
    expect(filterForTab(apps, "all", VALIDATOR, "InReview").map((a) => a.id)).toEqual([2n, 3n]);
    expect(tabCounts(apps, VALIDATOR)).toEqual({ queue: 2, mine: 1, all: 5 });
    expect(tabCounts(apps, undefined)).toEqual({ queue: 2, mine: 0, all: 5 });
  });

  it("counts states in enum order", () => {
    expect(countByState(apps, APP_STATES)).toEqual([
      { state: "Submitted", count: 2 },
      { state: "InReview", count: 2 },
      { state: "Approved", count: 1 },
    ]);
  });

  it("lists claims of an address", () => {
    expect(claimsOf(apps, OTHER.toLowerCase()).map((a) => a.id)).toEqual([3n]);
  });

  it("parses ?app=", () => {
    expect(parseAppParam("7")).toBe(7n);
    expect(parseAppParam("0")).toBeUndefined();
    expect(parseAppParam("-1")).toBeUndefined();
    expect(parseAppParam("abc")).toBeUndefined();
    expect(parseAppParam(null)).toBeUndefined();
  });

  it("roleBeforeState: non-validators get the role reason instead of the state reason", () => {
    const submitted = apps[0];
    const stateReason = { ok: false as const, reason: notAvailable("Submitted") };
    expect(roleBeforeState(stateReason, submitted, { isValidator: false })).toEqual({ ok: false, reason: MSG.onlyValidators });
    // validators keep the state reason
    expect(roleBeforeState(stateReason, submitted, { isValidator: true })).toEqual(stateReason);
    // other reasons (connect, revoked claimer, ...) pass through untouched
    const revoked = { ok: false as const, reason: MSG.revokedValidator };
    expect(roleBeforeState(revoked, apps[1], { isValidator: false })).toEqual(revoked);
    const connect = { ok: false as const, reason: MSG.connect };
    expect(roleBeforeState(connect, submitted, { isValidator: false })).toEqual(connect);
    expect(roleBeforeState({ ok: true }, submitted, { isValidator: true })).toEqual({ ok: true });
  });
});
