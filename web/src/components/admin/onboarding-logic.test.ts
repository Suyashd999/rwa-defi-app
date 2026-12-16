import { describe, expect, it } from "vitest";
import type { Address } from "viem";

import type { RoleTarget } from "@/hooks/use-onboarding-actions";

import {
  parseAccount,
  parseDays,
  parsePdPercent,
  roleGrantGuard,
  roleRevokeGuard,
  servicingStatus,
  systemAddressGuard,
  parseTenorValue,
  tenorBoundsGuard,
  tenorGuard,
  tenorPlaceholder,
  type RoleCheckInput,
} from "./onboarding-logic";

const ADMIN = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" as Address;
const ISSUER = "0x90F79bf6EB2c4f870365E785982E1f101E93b906" as Address;
const VALIDATOR = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc" as Address;
const OB = "0x59b670e9fA9D0A427751Af201D676719a970857b" as Address;
const TOKEN = "0x00000000000000000000000000000000000000AA" as Address;

const VAL: RoleTarget = { contract: "AssetOnboarding", role: "VALIDATOR_ROLE" };
const OBADMIN: RoleTarget = { contract: "AssetOnboarding", role: "DEFAULT_ADMIN_ROLE" };
const TOKOP: RoleTarget = { contract: "Token", token: TOKEN, symbol: "WO-1", role: "OPERATOR_ROLE" };
const KYC: RoleTarget = { contract: "ComplianceRegistry", role: "KYC_ADMIN" };

const input = (over: Partial<RoleCheckInput>): RoleCheckInput => ({
  target: VAL, account: VALIDATOR, me: ADMIN, callerIsRoleAdmin: true, accountHasRole: false,
  accountIssuerStatus: "None", accountIsValidator: false, accountIsOnboardingAdmin: false, onboarding: OB, ...over,
});
const r = (g: { ok: boolean; reason?: string }) => (g.ok ? "OK" : g.reason);

describe("roleGrantGuard (SoD mirrors C34 / C47 / C48 / C49)", () => {
  it("basic checks", () => {
    expect(r(roleGrantGuard(input({})))).toBe("OK");
    expect(r(roleGrantGuard(input({ account: undefined })))).toBe("Enter a valid address.");
    expect(r(roleGrantGuard(input({ callerIsRoleAdmin: false, target: KYC })))).toBe("Requires DEFAULT_ADMIN on ComplianceRegistry");
    expect(r(roleGrantGuard(input({ accountHasRole: true })))).toBe("Address already has this role");
    expect(r(roleGrantGuard(input({ accountHasRole: undefined })))).toBe("Checking roles…");
  });
  it("validator role", () => {
    expect(r(roleGrantGuard(input({ account: ISSUER, accountIssuerStatus: "Approved" })))).toBe("This address is an issuer and cannot be a validator.");
    expect(r(roleGrantGuard(input({ account: ISSUER, accountIssuerStatus: "Rejected" })))).toBe("OK");
    expect(r(roleGrantGuard(input({ account: ADMIN, accountIsOnboardingAdmin: true })))).toBe(
      "Admins cannot approve credit (four-eyes rule). Use the Platform validation desk wallet.",
    );
  });
  it("onboarding admin role", () => {
    expect(r(roleGrantGuard(input({ target: OBADMIN, account: ISSUER, accountIssuerStatus: "Suspended" })))).toBe(
      "This address is an issuer and cannot be an onboarding admin.",
    );
    expect(r(roleGrantGuard(input({ target: OBADMIN, accountIsValidator: true })))).toBe("Revoke VALIDATOR_ROLE first: validators cannot be admins.");
  });
  it("token roles refuse the token's issuer (UI-only rule)", () => {
    expect(r(roleGrantGuard(input({ target: TOKOP, account: ISSUER, tokenIssuer: ISSUER })))).toBe("The issuer cannot service its own token");
    expect(r(roleGrantGuard(input({ target: TOKOP, account: VALIDATOR, tokenIssuer: ISSUER })))).toBe("OK");
  });
});

describe("roleRevokeGuard", () => {
  it("needs the role and blocks self lock-out", () => {
    expect(r(roleRevokeGuard(input({ accountHasRole: false })))).toBe("Address does not have this role");
    expect(r(roleRevokeGuard(input({ accountHasRole: true })))).toBe("OK");
    expect(r(roleRevokeGuard(input({ target: OBADMIN, account: ADMIN, accountHasRole: true })))).toBe(
      "You cannot revoke your own admin role here (lock-out protection)",
    );
  });
  it("AssetOnboarding keeps OPERATOR on a Tokenized application's token", () => {
    const t = input({ target: TOKOP, account: OB, accountHasRole: true, tokenAppState: "Tokenized" });
    expect(r(roleRevokeGuard(t))).toBe("AssetOnboarding needs OPERATOR_ROLE on WO-1 to process the debtor's payment");
    expect(r(roleRevokeGuard({ ...t, tokenAppState: "Repaid" }))).toBe("OK");
  });
});

describe("settings guards", () => {
  it("servicer / token admin (C45, C50, C51)", () => {
    const g = (kind: "servicer" | "tokenAdmin", over = {}) =>
      r(systemAddressGuard(kind, { isAdmin: true, account: VALIDATOR, current: ADMIN, issuerStatus: "None", ...over }));
    expect(g("servicer")).toBe("OK");
    expect(g("servicer", { issuerStatus: "Pending" })).toBe("The servicer cannot be an issuer.");
    expect(g("tokenAdmin", { issuerStatus: "Approved" })).toBe("The token admin cannot be an issuer.");
    expect(g("servicer", { account: undefined })).toBe("Enter a valid address.");
    expect(g("servicer", { account: ADMIN })).toBe("Already set to this address.");
    expect(g("servicer", { isAdmin: false })).toBe("Requires DEFAULT_ADMIN on AssetOnboarding");
  });
  it("tenor bounds (C43)", () => {
    const cur = { min: 86_400n, max: 365n * 86_400n };
    expect(r(tenorGuard(true, parseDays("2"), parseDays("30"), cur))).toBe("OK");
    expect(r(tenorGuard(true, parseDays("31"), parseDays("30"), cur))).toBe("Min tenor must be > 0 and <= max tenor (max 10 years).");
    expect(r(tenorGuard(true, parseDays("1"), parseDays("3651"), cur))).toBe("Min tenor must be > 0 and <= max tenor (max 10 years).");
    expect(r(tenorGuard(true, parseDays("1"), parseDays("365"), cur))).toBe("No changes to apply.");
    expect(r(tenorGuard(true, parseDays("x"), parseDays("365"), cur))).toBe("Enter whole days for both bounds.");
  });
  it("parsers", () => {
    expect(parseDays("0")).toBeUndefined();
    expect(parseDays("7")).toBe(604_800n);
    expect(parsePdPercent("20")).toBe(2000);
    expect(parsePdPercent("0.01")).toBe(1);
    expect(parsePdPercent("100.5")).toBeUndefined();
    expect(parseAccount("0x0000000000000000000000000000000000000000")).toBeUndefined();
    expect(parseAccount(VALIDATOR.toLowerCase())).toBe(VALIDATOR.toLowerCase());
  });
});

describe("servicingStatus (chain time)", () => {
  const app = { state: "Tokenized" as const, dueDate: 1_000n };
  it("covers every stage", () => {
    expect(servicingStatus(app, { status: 0, graceEndsAt: 0n }, 500n).text).toMatch(/^Not due/);
    expect(servicingStatus(app, { status: 0, graceEndsAt: 0n }, 4_600n)).toMatchObject({ text: "Overdue by 1h 0m", overdue: true });
    expect(servicingStatus(app, { status: 1, graceEndsAt: 9_000n }, 5_400n).text).toBe("Grace ends in 1h 0m");
    expect(servicingStatus(app, { status: 1, graceEndsAt: 9_000n }, 9_000n).text).toBe("Grace ended, payable until defaulted");
    expect(servicingStatus(app, { status: 2, graceEndsAt: 0n }, 9_000n).text).toBe("Defaulted");
    expect(servicingStatus(app, { status: 3, graceEndsAt: 0n }, 9_000n).text).toBe("Settled, needs reconcile");
    expect(servicingStatus({ ...app, state: "Repaid" }, undefined, 9_000n).text).toBe("Settled");
    expect(servicingStatus({ ...app, state: "WrittenOff" }, undefined, 9_000n).text).toBe("Written off");
    expect(servicingStatus(app, { status: 0, graceEndsAt: 0n }, undefined).text).toBe("Loading chain time");
  });
});

describe("tenor bounds with units", () => {
  const cur = { min: 86_400n, max: 365n * 86_400n };
  const g = (minText: string, minUnit: "days" | "hours" | "minutes", maxText = "", maxUnit: "days" | "hours" | "minutes" = "days", admin = true) =>
    tenorBoundsGuard(admin, { minText, minUnit, maxText, maxUnit }, cur);

  it("converts units to exact seconds", () => {
    expect(parseTenorValue("10", "minutes")).toBe(600n);
    expect(parseTenorValue("1", "minutes")).toBe(60n);
    expect(parseTenorValue("2", "hours")).toBe(7_200n);
    expect(parseTenorValue("7", "days")).toBe(parseDays("7"));
    expect(parseTenorValue("0", "minutes")).toBeUndefined();
    expect(parseTenorValue("1.5", "hours")).toBeUndefined();
    expect(parseTenorValue("", "days")).toBeUndefined();
  });
  it("lowers the minimum to 10 minutes / 60 seconds", () => {
    const a = g("10", "minutes");
    expect(r(a.guard)).toBe("OK");
    expect([a.min, a.max]).toEqual([600n, cur.max]);
    const b = g("1", "minutes");
    expect(r(b.guard)).toBe("OK");
    expect(b.min).toBe(60n);
  });
  it("mirrors the contract bounds", () => {
    expect(r(g("0", "minutes").guard)).toBe("Min must be a whole number greater than 0.");
    expect(r(g("2", "days", "1", "days").guard)).toBe("Min must not exceed max.");
    expect(r(g("90", "minutes", "1", "hours").guard)).toBe("Min must not exceed max.");
    expect(r(g("", "days", "3651", "days").guard)).toBe("Max must be at most 3650 days (10 years).");
    expect(r(g("", "days", "3650", "days").guard)).toBe("OK");
    expect(r(g("", "days", "5256001", "minutes").guard)).toBe("Max must be at most 3650 days (10 years).");
    expect(r(g("x", "days").guard)).toBe("Min must be a whole number greater than 0.");
  });
  it("keeps the default days path: blank / unchanged -> No changes to apply.", () => {
    expect(r(g("", "days").guard)).toBe("No changes to apply.");
    expect(r(g("1", "days", "365", "days").guard)).toBe("No changes to apply.");
    expect(r(g("2", "days", "30", "days").guard)).toBe("OK");
  });
  it("requires admin", () => {
    expect(r(g("10", "minutes", "", "days", false).guard)).toBe("Requires DEFAULT_ADMIN on AssetOnboarding");
  });
  it("placeholders show exact values only", () => {
    expect(tenorPlaceholder(86_400n, "days")).toBe("1");
    expect(tenorPlaceholder(600n, "minutes")).toBe("10");
    expect(tenorPlaceholder(600n, "days")).toBe("");
  });
});
