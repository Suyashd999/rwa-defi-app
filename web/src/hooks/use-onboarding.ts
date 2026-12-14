"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAccount, usePublicClient, useReadContract, useReadContracts } from "wagmi";
import {
  encodeEventTopics,
  getAddress,
  keccak256,
  parseEventLogs,
  toBytes,
  zeroAddress,
  zeroHash,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";

import {
  assetOnboardingAbi,
  assetOnboardingLensAbi,
  complianceRegistryAbi,
  mockUSDCAbi,
  riskEngineAbi,
  rWAAssetTokenAbi,
  rWAFactoryAbi,
} from "@/abi";
import { useKyc } from "@/hooks/use-account-data";
import { useChainTime } from "@/hooks/use-chain-time";
import { useDeployment } from "@/hooks/use-deployment";
import { useRoles } from "@/hooks/use-roles";
import type { AssetStatusCode } from "@/lib/assets";
import { byBlockAndIndex, getLogsChunked, topicOf, txSenders } from "@/lib/logs";
import { pick, type CallResult, type ReadCall } from "@/lib/multicall";
import {
  normalizeRef,
  refKeyOf,
  toApplication,
  toIssuerProfile,
  type Application,
  type AppState,
  type IssuerProfile,
  type IssuerStatus,
  type OnboardingConfig,
  type RawApplication,
  type RawIssuerProfile,
} from "@/lib/onboarding";
import { buildGuardCtx, type BaseGuardCtx, type GuardCtx, type TokenState } from "@/lib/onboarding-guards";
import { POLL_MS } from "@/lib/query";

export type { OnboardingConfig } from "@/lib/onboarding";

export const VALIDATOR_ROLE: Hex = keccak256(toBytes("VALIDATOR_ROLE"));
export const DEFAULT_ADMIN_ROLE: Hex = zeroHash;
const OPERATOR_ROLE: Hex = keccak256(toBytes("OPERATOR_ROLE"));
const PAGE = 100n;

const EMPTY_CONFIG: OnboardingConfig = {
  address: zeroAddress, paused: false, minTenor: 0n, maxTenor: 0n, defaultExposureLimit: 0n,
  servicer: zeroAddress, tokenAdmin: zeroAddress, applicationCount: 0n, selfAttestEnabled: false,
};

/** Onboarding addresses of the active deployment; `isDeployed` false when absent (e.g. 84532). */
export function useOnboardingAddresses(): {
  onboarding: Address | undefined; lens: Address | undefined; chainId: number; isDeployed: boolean;
} {
  const { deployment, isSupported } = useDeployment();
  const onboarding = isSupported ? deployment.AssetOnboarding : undefined;
  const lens = isSupported ? deployment.AssetOnboardingLens : undefined;
  return { onboarding, lens, chainId: deployment.chainId, isDeployed: !!onboarding };
}

/* --------------------------------------------------------------- config */

export function useOnboardingConfig(): {
  config: OnboardingConfig | undefined; isDeployed: boolean; isLoading: boolean; error: Error | null; refetch: () => void;
} {
  const { deployment } = useDeployment();
  const { onboarding, chainId, isDeployed } = useOnboardingAddresses();
  const c = (functionName: string): ReadCall => ({
    address: onboarding ?? zeroAddress, abi: assetOnboardingAbi as Abi, functionName, chainId,
  });
  const q = useReadContracts({
    contracts: isDeployed
      ? [
          c("paused"), c("minTenor"), c("maxTenor"), c("defaultExposureLimit"), c("servicer"), c("tokenAdmin"),
          c("applicationCount"),
          { address: deployment.ComplianceRegistry, abi: complianceRegistryAbi as Abi, functionName: "testnetSelfAttest", chainId },
        ]
      : [],
    allowFailure: true,
    query: { enabled: isDeployed, refetchInterval: POLL_MS },
  });

  const config = useMemo<OnboardingConfig | undefined>(() => {
    if (!onboarding || !q.data) return undefined;
    const d = q.data as readonly CallResult[];
    const paused = pick<boolean>(d, 0);
    const count = pick<bigint>(d, 6);
    if (paused === undefined || count === undefined) return undefined;
    return {
      address: onboarding,
      paused,
      minTenor: BigInt(pick<bigint | number>(d, 1) ?? 0),
      maxTenor: BigInt(pick<bigint | number>(d, 2) ?? 0),
      defaultExposureLimit: pick<bigint>(d, 3) ?? 0n,
      servicer: pick<Address>(d, 4) ?? zeroAddress,
      tokenAdmin: pick<Address>(d, 5) ?? zeroAddress,
      applicationCount: count,
      selfAttestEnabled: pick<boolean>(d, 7) ?? false,
    };
  }, [onboarding, q.data]);

  return {
    config,
    isDeployed,
    isLoading: isDeployed && q.isLoading,
    error: q.error,
    refetch: () => void q.refetch(),
  };
}

/* --------------------------------------------------------- applications */

async function fetchApplications(
  client: PublicClient, chainId: number, onboarding: Address, lens: Address | undefined, count: bigint,
): Promise<Application[]> {
  const out: Application[] = [];
  if (count === 0n) return out;
  if (lens) {
    for (let from = 1n; from <= count; from += PAGE) {
      const to = from + PAGE - 1n > count ? count : from + PAGE - 1n;
      const page = (await client.readContract({
        address: lens, abi: assetOnboardingLensAbi, functionName: "getApplications", args: [from, to],
      })) as unknown as RawApplication[];
      for (const raw of page) out.push(toApplication(raw, chainId, onboarding));
    }
  } else {
    const ids = Array.from({ length: Number(count) }, (_, i) => BigInt(i + 1));
    const res = await client.multicall({
      contracts: ids.map((id) => ({ address: onboarding, abi: assetOnboardingAbi, functionName: "getApplication", args: [id] }) as const),
      allowFailure: false,
    });
    for (const raw of res) out.push(toApplication(raw as unknown as RawApplication, chainId, onboarding));
  }
  return out.sort((a, b) => (a.id === b.id ? 0 : a.id > b.id ? -1 : 1));
}

export type ApplicationsFilter = { issuer?: Address; debtor?: Address; validator?: Address; states?: AppState[] };

/** Every application (paged getApplications, 100 per call), newest first, optionally filtered. */
export function useApplications(filter?: ApplicationsFilter): {
  applications: Application[]; byId: Map<bigint, Application>; isLoading: boolean; error: Error | null; refetch: () => void;
} {
  const { onboarding, lens, chainId, isDeployed } = useOnboardingAddresses();
  const { config } = useOnboardingConfig();
  const client = usePublicClient({ chainId });
  const count = config?.applicationCount;

  const q = useQuery({
    queryKey: ["onboarding-applications", chainId, onboarding, String(count)],
    enabled: isDeployed && !!client && count !== undefined,
    refetchInterval: POLL_MS,
    queryFn: () => fetchApplications(client as PublicClient, chainId, onboarding as Address, lens, count ?? 0n),
  });

  const fIssuer = filter?.issuer?.toLowerCase();
  const fDebtor = filter?.debtor?.toLowerCase();
  const fValidator = filter?.validator?.toLowerCase();
  const fStates = filter?.states?.join(",");

  const applications = useMemo(() => {
    const all = q.data ?? [];
    const states = fStates ? fStates.split(",") : undefined;
    return all.filter(
      (a) =>
        (!fIssuer || a.issuer.toLowerCase() === fIssuer) &&
        (!fDebtor || a.debtor.toLowerCase() === fDebtor) &&
        (!fValidator || a.validator?.toLowerCase() === fValidator || a.approvedBy?.toLowerCase() === fValidator) &&
        (!states || states.includes(a.state)),
    );
  }, [q.data, fIssuer, fDebtor, fValidator, fStates]);

  const byId = useMemo(() => new Map(applications.map((a) => [a.id, a])), [applications]);

  return {
    applications,
    byId,
    isLoading: isDeployed && (q.isLoading || count === undefined),
    error: q.error,
    refetch: () => void q.refetch(),
  };
}

/** One application by id (live). */
export function useApplication(id: bigint | undefined): {
  application: Application | undefined; isLoading: boolean; error: Error | null; refetch: () => void;
} {
  const { onboarding, chainId, isDeployed } = useOnboardingAddresses();
  const enabled = isDeployed && id !== undefined && id > 0n;
  const q = useReadContract({
    address: onboarding,
    abi: assetOnboardingAbi,
    functionName: "getApplication",
    args: enabled ? [id as bigint] : undefined,
    chainId,
    query: { enabled, refetchInterval: POLL_MS, retry: false },
  });
  const application = useMemo(
    () => (q.data && onboarding ? toApplication(q.data as unknown as RawApplication, chainId, onboarding) : undefined),
    [q.data, chainId, onboarding],
  );
  return { application, isLoading: enabled && q.isLoading, error: q.error, refetch: () => void q.refetch() };
}

/* -------------------------------------------------------------- issuers */

/** Issuer profile of `address` (defaults to the connected wallet). */
export function useIssuer(address?: Address): { issuer: IssuerProfile | undefined; isLoading: boolean; refetch: () => void } {
  const { address: account } = useAccount();
  const target = address ?? account;
  const { onboarding, chainId, isDeployed } = useOnboardingAddresses();
  const enabled = isDeployed && !!target;
  const q = useReadContracts({
    contracts: enabled
      ? [
          { address: onboarding as Address, abi: assetOnboardingAbi as Abi, functionName: "getIssuer", args: [target], chainId },
          { address: onboarding as Address, abi: assetOnboardingAbi as Abi, functionName: "exposureLimitOf", args: [target], chainId },
        ]
      : [],
    allowFailure: true,
    query: { enabled, refetchInterval: POLL_MS },
  });
  const issuer = useMemo(() => {
    if (!target || !q.data) return undefined;
    const d = q.data as readonly CallResult[];
    const raw = pick<RawIssuerProfile>(d, 0);
    const limit = pick<bigint>(d, 1);
    if (!raw || limit === undefined) return undefined;
    // exposureLimitOf already resolves the override, so it doubles as the default when no override is set.
    return { ...toIssuerProfile(target, raw, limit), effectiveLimit: limit };
  }, [target, q.data]);
  return { issuer, isLoading: enabled && q.isLoading, refetch: () => void q.refetch() };
}

const ISSUER_ORDER: Record<IssuerStatus, number> = { Pending: 0, Approved: 1, Suspended: 2, Rejected: 3, None: 4 };

/** Every issuer that ever applied (getIssuers, one RPC per 100), Pending first then newest applied; paged client-side. */
export function useIssuers(opts?: { page?: number; pageSize?: number; status?: IssuerStatus }): {
  issuers: IssuerProfile[]; total: number; isLoading: boolean; error: Error | null; refetch: () => void;
} {
  const { onboarding, lens, chainId, isDeployed } = useOnboardingAddresses();
  const { config } = useOnboardingConfig();
  const client = usePublicClient({ chainId });
  const defaultLimit = config?.defaultExposureLimit;

  const q = useQuery({
    queryKey: ["onboarding-issuers", chainId, onboarding, String(defaultLimit)],
    enabled: isDeployed && !!client && defaultLimit !== undefined,
    refetchInterval: POLL_MS,
    queryFn: async (): Promise<IssuerProfile[]> => {
      const c = client as PublicClient;
      const count = (await c.readContract({
        address: onboarding as Address, abi: assetOnboardingAbi, functionName: "issuerCount",
      })) as bigint;
      const out: IssuerProfile[] = [];
      if (count === 0n) return out;
      if (lens) {
        for (let from = 0n; from < count; from += PAGE) {
          const to = from + PAGE - 1n;
          const [addrs, profiles] = (await c.readContract({
            address: lens, abi: assetOnboardingLensAbi, functionName: "getIssuers", args: [from, to],
          })) as unknown as [Address[], RawIssuerProfile[]];
          addrs.forEach((a, i) => out.push(toIssuerProfile(a, profiles[i] as RawIssuerProfile, defaultLimit ?? 0n)));
        }
      } else {
        const idx = Array.from({ length: Number(count) }, (_, i) => BigInt(i));
        const addrs = (await c.multicall({
          contracts: idx.map((i) => ({ address: onboarding as Address, abi: assetOnboardingAbi, functionName: "issuerList", args: [i] }) as const),
          allowFailure: false,
        })) as Address[];
        const profiles = (await c.multicall({
          contracts: addrs.map((a) => ({ address: onboarding as Address, abi: assetOnboardingAbi, functionName: "getIssuer", args: [a] }) as const),
          allowFailure: false,
        })) as unknown as RawIssuerProfile[];
        addrs.forEach((a, i) => out.push(toIssuerProfile(a, profiles[i] as RawIssuerProfile, defaultLimit ?? 0n)));
      }
      return out;
    },
  });

  const pageSize = Math.min(Math.max(opts?.pageSize ?? 25, 1), 100);
  const page = Math.max(opts?.page ?? 0, 0);
  const status = opts?.status;

  const { issuers, total } = useMemo(() => {
    const all = (q.data ?? [])
      .filter((p) => !status || p.status === status)
      .sort((a, b) => ISSUER_ORDER[a.status] - ISSUER_ORDER[b.status] || (a.appliedAt === b.appliedAt ? 0 : a.appliedAt > b.appliedAt ? -1 : 1));
    return { issuers: all.slice(page * pageSize, (page + 1) * pageSize), total: all.length };
  }, [q.data, status, page, pageSize]);

  return { issuers, total, isLoading: isDeployed && q.isLoading, error: q.error, refetch: () => void q.refetch() };
}

/* ---------------------------------------------------------------- roles */

/** Onboarding roles of the connected wallet (all false / "None" when disconnected or not deployed). */
export function useOnboardingRoles(): {
  isDeployed: boolean; isOnboardingAdmin: boolean; isValidator: boolean; issuerStatus: IssuerStatus;
  isActiveIssuer: boolean; debtorApplicationCount: number; isLoading: boolean;
} {
  const { address } = useAccount();
  const { onboarding, chainId, isDeployed } = useOnboardingAddresses();
  const enabled = isDeployed && !!address;
  const q = useReadContracts({
    contracts: enabled
      ? [
          { address: onboarding as Address, abi: assetOnboardingAbi as Abi, functionName: "hasRole", args: [DEFAULT_ADMIN_ROLE, address], chainId },
          { address: onboarding as Address, abi: assetOnboardingAbi as Abi, functionName: "hasRole", args: [VALIDATOR_ROLE, address], chainId },
        ]
      : [],
    allowFailure: true,
    query: { enabled, refetchInterval: POLL_MS * 2 },
  });
  const { issuer, isLoading: issuerLoading } = useIssuer();
  const { applications, isLoading: appsLoading } = useApplications(address ? { debtor: address } : { debtor: zeroAddress });

  const d = (q.data ?? []) as readonly CallResult[];
  const isOnboardingAdmin = enabled && pick<boolean>(d, 0) === true;
  const isValidator = enabled && pick<boolean>(d, 1) === true;
  const issuerStatus: IssuerStatus = enabled ? (issuer?.status ?? "None") : "None";
  return {
    isDeployed,
    isOnboardingAdmin,
    isValidator,
    issuerStatus,
    isActiveIssuer: issuerStatus === "Approved",
    debtorApplicationCount: enabled ? applications.length : 0,
    isLoading: enabled && (q.isLoading || issuerLoading || appsLoading),
  };
}

/* ----------------------------------------------------------- uniqueness */

/**
 * Live C20 / C20b / C21 lookups for the submit form. `docOwner` / `refOwner` are the application ids holding
 * the lock (0n = free); an owner equal to `selfId` (resubmit) is reported as 0n.
 */
export function useUniquenessCheck(input: { documentHash?: Hex; debtor?: Address; workOrderRef?: string; selfId?: bigint }): {
  docOwner: bigint | undefined; refOwner: bigint | undefined; docTokenized: boolean; isLoading: boolean;
} {
  const { deployment } = useDeployment();
  const { onboarding, chainId, isDeployed } = useOnboardingAddresses();
  const ref = input.workOrderRef !== undefined ? normalizeRef(input.workOrderRef) : "";
  const refKey = input.debtor && ref ? refKeyOf(input.debtor, ref) : undefined;
  const hasDoc = !!input.documentHash && /^0x[0-9a-fA-F]{64}$/.test(input.documentHash);
  const calls: ReadCall[] = [];
  if (isDeployed && hasDoc) {
    calls.push(
      { address: onboarding as Address, abi: assetOnboardingAbi as Abi, functionName: "docHashOwner", args: [input.documentHash], chainId },
      { address: deployment.RWAFactory, abi: rWAFactoryAbi as Abi, functionName: "tokenByDocHash", args: [input.documentHash], chainId },
    );
  }
  if (isDeployed && refKey) {
    calls.push({ address: onboarding as Address, abi: assetOnboardingAbi as Abi, functionName: "refKeyOwner", args: [refKey], chainId });
  }
  const q = useReadContracts({ contracts: calls, allowFailure: true, query: { enabled: calls.length > 0, refetchInterval: POLL_MS } });
  const d = (q.data ?? []) as readonly CallResult[];
  const self = (v: bigint | undefined) => (v !== undefined && input.selfId !== undefined && v === input.selfId ? 0n : v);
  const docOwner = hasDoc ? self(pick<bigint>(d, 0)) : undefined;
  const tokenAddr = hasDoc ? pick<Address>(d, 1) : undefined;
  const refOwner = refKey ? self(pick<bigint>(d, hasDoc ? 2 : 0)) : undefined;
  return {
    docOwner,
    refOwner,
    docTokenized: !!tokenAddr && tokenAddr.toLowerCase() !== zeroAddress,
    isLoading: calls.length > 0 && q.isLoading,
  };
}

/* --------------------------------------------------------- guard context */

/** Wallet-level guard context: chain time, KYC, roles, config, USDC balance. */
export function useBaseGuardCtx(): BaseGuardCtx {
  const { address } = useAccount();
  const { deployment, chainId } = useDeployment();
  const { now } = useChainTime();
  const { config, isDeployed, isLoading: cfgLoading } = useOnboardingConfig();
  const { kyc, isLoading: kycLoading } = useKyc();
  const roles = useOnboardingRoles();
  const { riskAdmin } = useRoles();
  const { issuer: me } = useIssuer();
  const usdc = useReadContract({
    address: deployment.MockUSDC,
    abi: mockUSDCAbi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: deployment.chainId,
    query: { enabled: !!address && isDeployed, refetchInterval: POLL_MS },
  });

  return useMemo<BaseGuardCtx>(
    () => ({
      account: address,
      chainId,
      now,
      paused: config?.paused ?? false,
      kycVerified: kyc?.isVerified ?? false,
      isOnboardingAdmin: roles.isOnboardingAdmin,
      isValidator: roles.isValidator,
      isRiskAdmin: riskAdmin,
      me,
      config: config ?? EMPTY_CONFIG,
      usdcBalance: usdc.data as bigint | undefined,
      isDeployed,
      loading: !!address && isDeployed && (cfgLoading || !config || kycLoading || roles.isLoading),
    }),
    [address, chainId, now, config, kyc, kycLoading, cfgLoading, roles.isOnboardingAdmin, roles.isValidator, roles.isLoading, riskAdmin, me, usdc.data, isDeployed],
  );
}

const lc = (a: string) => a.toLowerCase();

/**
 * Per-application guard contexts for a list: one batched multicall for all issuers (profile + KYC), debtor KYC,
 * claimer roles and tokens (status, grace end, fair value, caller roles, onboarding operator role, caller balance).
 */
export function useGuardCtxMap(apps: Application[]): Map<bigint, GuardCtx> {
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const { onboarding, chainId, isDeployed } = useOnboardingAddresses();
  const base = useBaseGuardCtx();

  const plan = useMemo(() => {
    const issuers = [...new Set(apps.map((a) => lc(a.issuer)))];
    const debtors = [...new Set(apps.map((a) => lc(a.debtor)))];
    const claimers = [...new Set(apps.filter((a) => a.validator).map((a) => lc(a.validator as Address)))];
    const tokens = [...new Set(apps.filter((a) => a.token).map((a) => lc(a.token as Address)))];
    const calls: ReadCall[] = [];
    const ob = (onboarding ?? zeroAddress) as Address;
    const reg = deployment.ComplianceRegistry;
    for (const i of issuers) {
      calls.push(
        { address: ob, abi: assetOnboardingAbi as Abi, functionName: "getIssuer", args: [i], chainId },
        { address: ob, abi: assetOnboardingAbi as Abi, functionName: "exposureLimitOf", args: [i], chainId },
        { address: reg, abi: complianceRegistryAbi as Abi, functionName: "isVerified", args: [i], chainId },
      );
    }
    for (const d of debtors) calls.push({ address: reg, abi: complianceRegistryAbi as Abi, functionName: "isVerified", args: [d], chainId });
    for (const v of claimers) calls.push({ address: ob, abi: assetOnboardingAbi as Abi, functionName: "hasRole", args: [VALIDATOR_ROLE, v], chainId });
    const acct = address ?? zeroAddress;
    for (const t of tokens) {
      const tok = (functionName: string, args?: readonly unknown[]): ReadCall => ({
        address: t as Address, abi: rWAAssetTokenAbi as Abi, functionName, args, chainId,
      });
      calls.push(
        tok("status"), tok("graceEndsAt"),
        { address: deployment.RiskEngine, abi: riskEngineAbi as Abi, functionName: "fairValue", args: [t], chainId },
        tok("hasRole", [OPERATOR_ROLE, acct]), tok("hasRole", [DEFAULT_ADMIN_ROLE, acct]), tok("hasRole", [OPERATOR_ROLE, ob]),
        tok("balanceOf", [acct]),
      );
    }
    return { issuers, debtors, claimers, tokens, calls };
  }, [apps, address, onboarding, chainId, deployment.ComplianceRegistry, deployment.RiskEngine]);

  const q = useReadContracts({
    contracts: plan.calls,
    allowFailure: true,
    query: { enabled: isDeployed && plan.calls.length > 0, refetchInterval: POLL_MS },
  });

  return useMemo(() => {
    const d = (q.data ?? []) as readonly CallResult[];
    let i = 0;
    const issuerByAddr = new Map<string, IssuerProfile>();
    const issuerKyc = new Map<string, boolean>();
    for (const a of plan.issuers) {
      const raw = pick<RawIssuerProfile>(d, i);
      const limit = pick<bigint>(d, i + 1);
      const kyc = pick<boolean>(d, i + 2);
      if (raw && limit !== undefined) issuerByAddr.set(a, { ...toIssuerProfile(getAddress(a), raw, limit), effectiveLimit: limit });
      if (kyc !== undefined) issuerKyc.set(a, kyc);
      i += 3;
    }
    const debtorKyc = new Map<string, boolean>();
    for (const a of plan.debtors) {
      const v = pick<boolean>(d, i++);
      if (v !== undefined) debtorKyc.set(a, v);
    }
    const claimerRole = new Map<string, boolean>();
    for (const a of plan.claimers) {
      const v = pick<boolean>(d, i++);
      if (v !== undefined) claimerRole.set(a, v);
    }
    const tokenByAddr = new Map<string, TokenState>();
    const balances = new Map<string, bigint>();
    for (const t of plan.tokens) {
      const status = pick<number>(d, i);
      if (status !== undefined) {
        tokenByAddr.set(t, {
          status: Number(status) as AssetStatusCode,
          graceEndsAt: BigInt(pick<bigint | number>(d, i + 1) ?? 0),
          fairValue: pick<bigint>(d, i + 2),
          isOperator: !!address && pick<boolean>(d, i + 3) === true,
          isTokenAdmin: !!address && pick<boolean>(d, i + 4) === true,
          onboardingIsOperator: pick<boolean>(d, i + 5) === true,
        });
      }
      const bal = pick<bigint>(d, i + 6);
      if (bal !== undefined && address) balances.set(t, bal);
      i += 7;
    }
    const out = new Map<bigint, GuardCtx>();
    for (const app of apps) {
      const ctx = buildGuardCtx(base, app, issuerByAddr, tokenByAddr, {
        debtorVerified: debtorKyc.get(lc(app.debtor)),
        issuerVerified: issuerKyc.get(lc(app.issuer)),
        claimerIsValidator: app.validator ? claimerRole.get(lc(app.validator)) : undefined,
      });
      if (app.token) ctx.balance = balances.get(lc(app.token));
      out.set(app.id, ctx);
    }
    return out;
  }, [q.data, plan, apps, base, address]);
}

/** Single-application guard context (= buildGuardCtx(useBaseGuardCtx(), app, ...)). */
export function useGuardCtx(app?: Application): GuardCtx {
  const list = useMemo(() => (app ? [app] : []), [app]);
  const map = useGuardCtxMap(list);
  const base = useBaseGuardCtx();
  return (app && map.get(app.id)) || base;
}

/* -------------------------------------------------------------- history */

const HISTORY_DEPTH = 10;

/** Walks priorDocApp / priorRefApp up to 10 back (spec 2.2 history; review panel). */
export function useApplicationHistory(app?: Application): {
  docHistory: Application[]; refHistory: Application[]; isLoading: boolean;
} {
  const { onboarding, chainId, isDeployed } = useOnboardingAddresses();
  const client = usePublicClient({ chainId });
  const q = useQuery({
    queryKey: ["onboarding-history", chainId, onboarding, String(app?.id), String(app?.priorDocApp), String(app?.priorRefApp), app?.revision],
    enabled: isDeployed && !!client && !!app,
    queryFn: async () => {
      const c = client as PublicClient;
      const cache = new Map<bigint, Application>();
      const get = async (id: bigint) => {
        const hit = cache.get(id);
        if (hit) return hit;
        const raw = (await c.readContract({
          address: onboarding as Address, abi: assetOnboardingAbi, functionName: "getApplication", args: [id],
        })) as unknown as RawApplication;
        const a = toApplication(raw, chainId, onboarding as Address);
        cache.set(id, a);
        return a;
      };
      const walk = async (start: bigint, next: (a: Application) => bigint) => {
        const out: Application[] = [];
        const seen = new Set<bigint>([(app as Application).id]);
        let id = start;
        while (id !== 0n && out.length < HISTORY_DEPTH && !seen.has(id)) {
          seen.add(id);
          const a = await get(id);
          out.push(a);
          id = next(a);
        }
        return out;
      };
      const a = app as Application;
      const [docHistory, refHistory] = await Promise.all([
        walk(a.priorDocApp, (x) => x.priorDocApp),
        walk(a.priorRefApp, (x) => x.priorRefApp),
      ]);
      return { docHistory, refHistory };
    },
  });
  return { docHistory: q.data?.docHistory ?? [], refHistory: q.data?.refHistory ?? [], isLoading: !!app && isDeployed && q.isLoading };
}

/* ----------------------------------------------------------- KYC source */

const KYC_TOPIC = encodeEventTopics({ abi: complianceRegistryAbi, eventName: "KYCStatusUpdated" })[0] as Hex;

/** Who set the latest KYC status of `address`: the wallet itself ("self", testnet self-attest), a KYC admin, or system. */
export function useKycSource(address?: Address): {
  source: "self" | "admin" | "system" | "none" | undefined; setBy?: Address; expiresAt?: bigint; isLoading: boolean;
} {
  const { deployment, chainId, isSupported } = useDeployment();
  const client = usePublicClient({ chainId });
  const ident = useReadContract({
    address: deployment.ComplianceRegistry,
    abi: complianceRegistryAbi,
    functionName: "identities",
    args: address ? [address] : undefined,
    chainId: deployment.chainId,
    query: { enabled: isSupported && !!address, refetchInterval: POLL_MS },
  });
  const q = useQuery({
    queryKey: ["kyc-source", chainId, deployment.ComplianceRegistry, address],
    enabled: isSupported && !!client && !!address,
    refetchInterval: POLL_MS * 2,
    queryFn: async (): Promise<{ setBy?: Address }> => {
      const c = client as PublicClient;
      const head = await c.getBlockNumber();
      const logs = await getLogsChunked(c, {
        address: deployment.ComplianceRegistry,
        topics: [KYC_TOPIC, topicOf(address as Address)],
        fromBlock: BigInt(deployment.deployBlock),
        toBlock: head,
      });
      const parsed = parseEventLogs({ abi: complianceRegistryAbi, logs, eventName: "KYCStatusUpdated" });
      const latest = [...parsed].sort((a, b) => byBlockAndIndex(
        { blockNumber: a.blockNumber ?? 0n, logIndex: a.logIndex ?? 0 },
        { blockNumber: b.blockNumber ?? 0n, logIndex: b.logIndex ?? 0 },
      )).pop();
      if (!latest?.transactionHash) return {};
      const senders = await txSenders(c, chainId, [latest.transactionHash]);
      return { setBy: senders.get(latest.transactionHash) };
    },
  });
  const id = ident.data as readonly [boolean, boolean, bigint | number, Hex] | undefined;
  let source: "self" | "admin" | "system" | "none" | undefined;
  if (address && id && q.data) {
    if (id[1]) source = "system";
    else if (!q.data.setBy) source = "none";
    else source = lc(q.data.setBy) === lc(address) ? "self" : "admin";
  }
  return {
    source,
    setBy: q.data?.setBy,
    expiresAt: id ? BigInt(id[2]) : undefined,
    isLoading: !!address && isSupported && (q.isLoading || ident.isLoading),
  };
}
