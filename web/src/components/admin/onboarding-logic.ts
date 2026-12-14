/**
 * Pure rules for the admin onboarding cards (ONBOARDING-SPEC 1.3, 6.7). No React, no I/O.
 * The Roles card mirrors the on-chain separation-of-duties checks (C34, C47, C48, C49) before sending, and adds
 * the UI-only token rules of 1.3 (no token role for the token's issuer; AssetOnboarding keeps OPERATOR while
 * an application is Tokenized; no self lock-out).
 */
import { isAddress, zeroAddress, type Address } from "viem";

import type { RoleTarget } from "@/hooks/use-onboarding-actions";
import { formatDate, formatDuration } from "@/lib/format";
import type { Application, AppState, IssuerStatus } from "@/lib/onboarding";
import type { Guard, TokenState } from "@/lib/onboarding-guards";

const OK: Guard = { ok: true };
const no = (reason: string): Guard => ({ ok: false, reason });
const same = (a: string | null | undefined, b: string | null | undefined): boolean =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

export const ROLE_MSG = {
  enterAddress: "Enter a valid address.",
  loading: "Checking roles…",
  alreadyHas: "Address already has this role",
  doesNotHave: "Address does not have this role",
  selfLockout: "You cannot revoke your own admin role here (lock-out protection)",
  issuerCannotBeValidator: "This address is an issuer and cannot be a validator.",
  adminCannotBeValidator: "Admins cannot approve credit (four-eyes rule). Use the Platform validation desk wallet.",
  issuerCannotBeAdmin: "This address is an issuer and cannot be an onboarding admin.",
  validatorCannotBeAdmin: "Revoke VALIDATOR_ROLE first: validators cannot be admins.",
  issuerOwnToken: "The issuer cannot service its own token",
  servicerCannotBeIssuer: "The servicer cannot be an issuer.",
  tokenAdminCannotBeIssuer: "The token admin cannot be an issuer.",
} as const;

/** Issuer statuses that count as "an issuer" for separation of duties (spec 1.3). */
export function isIssuerForSoD(status: IssuerStatus | undefined): boolean {
  return status === "Pending" || status === "Approved" || status === "Suspended";
}

/** Contract name used in "Requires DEFAULT_ADMIN on <contract>". */
export function targetContractName(t: RoleTarget): string {
  return t.contract === "Token" ? t.symbol : t.contract;
}

/** Stable select key for a role target. */
export function roleTargetKey(t: RoleTarget): string {
  return t.contract === "Token" ? `Token:${t.token.toLowerCase()}:${t.role}` : `${t.contract}:${t.role}`;
}

export function parseAccount(input: string): Address | undefined {
  const v = input.trim();
  if (!isAddress(v, { strict: false })) return undefined;
  if (v.toLowerCase() === zeroAddress) return undefined;
  return v as Address;
}

export type RoleCheckInput = {
  target: RoleTarget;
  /** parsed target account, undefined when the input is not a valid non-zero address */
  account: Address | undefined;
  /** connected wallet */
  me: Address | undefined;
  /** connected wallet holds getRoleAdmin(role) on the target contract */
  callerIsRoleAdmin: boolean | undefined;
  /** account already holds the role */
  accountHasRole: boolean | undefined;
  /** account's issuer status on AssetOnboarding (SoD) */
  accountIssuerStatus?: IssuerStatus;
  /** account holds VALIDATOR_ROLE on AssetOnboarding */
  accountIsValidator?: boolean;
  /** account holds DEFAULT_ADMIN_ROLE on AssetOnboarding */
  accountIsOnboardingAdmin?: boolean;
  /** token targets: the issuer of the application that minted the token */
  tokenIssuer?: Address;
  /** token targets: state of that application */
  tokenAppState?: AppState;
  /** token targets: application id (for the message) */
  tokenAppId?: bigint;
  /** AssetOnboarding address */
  onboarding?: Address;
};

function common(i: RoleCheckInput): Guard | undefined {
  if (!i.me) return no("Connect a wallet.");
  if (!i.account) return no(ROLE_MSG.enterAddress);
  if (i.callerIsRoleAdmin === undefined || i.accountHasRole === undefined) return no(ROLE_MSG.loading);
  if (!i.callerIsRoleAdmin) return no(`Requires DEFAULT_ADMIN on ${targetContractName(i.target)}`);
  return undefined;
}

/** Grant: caller is role admin, account lacks the role, SoD pairs (C34, C47, C48, C49) and token issuer rule. */
export function roleGrantGuard(i: RoleCheckInput): Guard {
  const c = common(i);
  if (c) return c;
  if (i.accountHasRole) return no(ROLE_MSG.alreadyHas);
  const t = i.target;
  if (t.contract === "AssetOnboarding") {
    if (i.accountIssuerStatus === undefined || i.accountIsValidator === undefined || i.accountIsOnboardingAdmin === undefined)
      return no(ROLE_MSG.loading);
    if (t.role === "VALIDATOR_ROLE") {
      if (isIssuerForSoD(i.accountIssuerStatus)) return no(ROLE_MSG.issuerCannotBeValidator);
      if (i.accountIsOnboardingAdmin) return no(ROLE_MSG.adminCannotBeValidator);
    }
    if (t.role === "DEFAULT_ADMIN_ROLE") {
      if (isIssuerForSoD(i.accountIssuerStatus)) return no(ROLE_MSG.issuerCannotBeAdmin);
      if (i.accountIsValidator) return no(ROLE_MSG.validatorCannotBeAdmin);
    }
  }
  if (t.contract === "Token" && same(i.account, i.tokenIssuer)) return no(ROLE_MSG.issuerOwnToken);
  return OK;
}

/** Revoke: caller is role admin, account holds the role, no self lock-out, AssetOnboarding keeps OPERATOR on Tokenized. */
export function roleRevokeGuard(i: RoleCheckInput): Guard {
  const c = common(i);
  if (c) return c;
  if (!i.accountHasRole) return no(ROLE_MSG.doesNotHave);
  const t = i.target;
  if (t.role === "DEFAULT_ADMIN_ROLE" && same(i.account, i.me)) return no(ROLE_MSG.selfLockout);
  if (t.contract === "Token" && t.role === "OPERATOR_ROLE" && same(i.account, i.onboarding) && i.tokenAppState === "Tokenized")
    return no(`AssetOnboarding needs OPERATOR_ROLE on ${t.symbol} to process the debtor's payment`);
  return OK;
}

/** Servicer / token admin setters: non-zero address, not an issuer (C45, C50, C51). */
export function systemAddressGuard(
  kind: "servicer" | "tokenAdmin",
  input: { isAdmin: boolean; account: Address | undefined; current: Address | undefined; issuerStatus: IssuerStatus | undefined },
): Guard {
  if (!input.isAdmin) return no("Requires DEFAULT_ADMIN on AssetOnboarding");
  if (!input.account) return no(ROLE_MSG.enterAddress);
  if (same(input.account, input.current)) return no("Already set to this address.");
  if (input.issuerStatus === undefined) return no(ROLE_MSG.loading);
  if (isIssuerForSoD(input.issuerStatus))
    return no(kind === "servicer" ? ROLE_MSG.servicerCannotBeIssuer : ROLE_MSG.tokenAdminCannotBeIssuer);
  return OK;
}

export const DAY = 86_400n;
export const MAX_TENOR_SECONDS = 3650n * DAY;

/** Whole days input (1..3650) -> seconds; undefined when not a positive integer. */
export function parseDays(text: string): bigint | undefined {
  const v = text.trim();
  if (!/^\d{1,4}$/.test(v)) return undefined;
  const d = BigInt(v);
  return d > 0n ? d * DAY : undefined;
}

/** C43: 0 < min <= max <= 3650 days. */
export function tenorGuard(isAdmin: boolean, min: bigint | undefined, max: bigint | undefined, current: { min: bigint; max: bigint }): Guard {
  if (!isAdmin) return no("Requires DEFAULT_ADMIN on AssetOnboarding");
  if (min === undefined || max === undefined) return no("Enter whole days for both bounds.");
  if (min <= 0n || min > max || max > MAX_TENOR_SECONDS) return no("Min tenor must be > 0 and <= max tenor (max 10 years).");
  if (min === current.min && max === current.max) return no("No changes to apply.");
  return OK;
}

export type ServicingTone = "neutral" | "good" | "warn" | "bad";

/** Chain-time servicing status for an onboarded token (spec 6.7 card 5). */
export function servicingStatus(
  app: Pick<Application, "state" | "dueDate">,
  token: Pick<TokenState, "status" | "graceEndsAt"> | undefined,
  now: bigint | undefined,
): { text: string; tone: ServicingTone; overdue: boolean } {
  if (app.state === "Repaid") return { text: "Settled", tone: "good", overdue: false };
  if (app.state === "WrittenOff") return { text: "Written off", tone: "bad", overdue: false };
  if (!token) return { text: "Loading token…", tone: "neutral", overdue: false };
  if (now === undefined) return { text: "Loading chain time", tone: "neutral", overdue: false };
  switch (token.status) {
    case 3:
      return { text: "Settled, needs reconcile", tone: "warn", overdue: false };
    case 2:
      return { text: "Defaulted", tone: "bad", overdue: false };
    case 1:
      return now < token.graceEndsAt
        ? { text: `Grace ends in ${formatDuration(token.graceEndsAt - now)}`, tone: "warn", overdue: true }
        : { text: "Grace ended, payable until defaulted", tone: "bad", overdue: true };
    default:
      return now < app.dueDate
        ? { text: `Not due (due ${formatDate(app.dueDate, { time: true })})`, tone: "neutral", overdue: false }
        : { text: `Overdue by ${formatDuration(now - app.dueDate)}`, tone: "warn", overdue: true };
  }
}

/** Re-rate PD input (percent, 0-100, up to 2 dp) -> bps; RiskEngine accepts pdBps <= 10,000. */
export function parsePdPercent(text: string): number | undefined {
  const v = text.trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(v)) return undefined;
  const bps = Math.round(Number(v) * 100);
  return bps >= 0 && bps <= 10_000 ? bps : undefined;
}
