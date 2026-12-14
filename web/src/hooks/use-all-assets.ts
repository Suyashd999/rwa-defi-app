"use client";

import { useMemo } from "react";
import { useAccount, useReadContracts } from "wagmi";
import { getAddress, keccak256, toBytes, zeroAddress, type Abi, type Address, type Hex } from "viem";

import { assetOnboardingAbi, defiLendingVaultAbi, rWAAssetTokenAbi, rWAFactoryAbi } from "@/abi";
import type { AssetAccount } from "@/hooks/use-account-data";
import { ASSET_READS_PER_ASSET, assetReadCalls, parseAssetReads, type AssetInfo } from "@/hooks/use-assets";
import { useDeployment } from "@/hooks/use-deployment";
import { ASSET_KEYS, assetKeyByAddress, type AssetKey } from "@/lib/assets";
import { pick, type CallResult, type ReadCall } from "@/lib/multicall";
import type { RawApplication } from "@/lib/onboarding";
import { POLL_MS } from "@/lib/query";

const OPERATOR_ROLE: Hex = keccak256(toBytes("OPERATOR_ROLE"));
const MAX_UINT256 = 2n ** 256n - 1n;

export type Provenance = {
  applicationId: bigint; issuer: Address; issuerName: string; debtor: Address; debtorName: string;
  validator: Address; approvedAt: bigint; dueDate: bigint; documentHash: Hex; workOrderRef: string;
};

export type AnyAssetInfo = Omit<AssetInfo, "key"> & {
  key: AssetKey | null; source: "seed" | "onboarding"; provenance?: Provenance; isOperator: boolean;
};

type Listed = { address: Address; key: AssetKey | null; appId: bigint };

/** Factory asset list: seed assets first (ASSET_KEYS order), then onboarded tokens by application id. */
function useAssetDirectory(): { listed: Listed[]; isLoading: boolean; error: Error | null; refetch: () => void } {
  const { deployment, isSupported } = useDeployment();
  const cid = deployment.chainId;
  const onboarding = deployment.AssetOnboarding;

  const countQ = useReadContracts({
    contracts: [{ address: deployment.RWAFactory, abi: rWAFactoryAbi as Abi, functionName: "assetCount", chainId: cid }],
    allowFailure: true,
    query: { enabled: isSupported, refetchInterval: POLL_MS },
  });
  const count = Number(pick<bigint>((countQ.data ?? []) as readonly CallResult[], 0) ?? 0n);

  const addrQ = useReadContracts({
    contracts: Array.from({ length: count }, (_, i): ReadCall => ({
      address: deployment.RWAFactory, abi: rWAFactoryAbi as Abi, functionName: "allAssets", args: [BigInt(i)], chainId: cid,
    })),
    allowFailure: true,
    query: { enabled: isSupported && count > 0 },
  });
  const addrs = useMemo(
    () => ((addrQ.data ?? []) as readonly CallResult[]).map((_, i) => pick<Address>(addrQ.data as readonly CallResult[], i)).filter((a): a is Address => !!a),
    [addrQ.data],
  );

  const idQ = useReadContracts({
    contracts: onboarding
      ? addrs.map((a): ReadCall => ({ address: onboarding, abi: assetOnboardingAbi as Abi, functionName: "applicationIdByToken", args: [a], chainId: cid }))
      : [],
    allowFailure: true,
    query: { enabled: isSupported && !!onboarding && addrs.length > 0 },
  });

  const listed = useMemo<Listed[]>(() => {
    const ids = (idQ.data ?? []) as readonly CallResult[];
    const seed: Listed[] = [];
    const onboarded: Listed[] = [];
    // Seed assets always come from the deployment file, in their fixed demo order.
    for (const key of ASSET_KEYS) seed.push({ address: deployment[key], key, appId: 0n });
    addrs.forEach((a, i) => {
      if (assetKeyByAddress(deployment, a)) return;
      const appId = pick<bigint>(ids, i) ?? 0n;
      // Factory assets that are neither seed nor onboarded are not shown (no provenance, unknown origin).
      if (appId > 0n) onboarded.push({ address: getAddress(a), key: null, appId });
    });
    onboarded.sort((x, y) => (x.appId === y.appId ? 0 : x.appId < y.appId ? -1 : 1));
    return [...seed, ...onboarded];
  }, [addrs, idQ.data, deployment]);

  return {
    listed,
    isLoading: isSupported && (countQ.isLoading || addrQ.isLoading || idQ.isLoading),
    error: countQ.error ?? addrQ.error ?? idQ.error,
    refetch: () => {
      void countQ.refetch();
      void addrQ.refetch();
      void idQ.refetch();
    },
  };
}

/**
 * Seed + onboarded assets with the same 13 reads per asset as useAssets, provenance from getApplication,
 * and whether the connected wallet holds OPERATOR_ROLE on each. A newly tokenized asset appears on the next poll.
 */
export function useAllAssets(): {
  assets: AnyAssetInfo[]; byAddress: Record<string, AnyAssetInfo>; isLoading: boolean; error: Error | null; refetch: () => void;
} {
  const { address: account } = useAccount();
  const { deployment, isSupported } = useDeployment();
  const dir = useAssetDirectory();
  const cid = deployment.chainId;
  const onboarding = deployment.AssetOnboarding;

  const calls = useMemo<ReadCall[]>(() => {
    const out: ReadCall[] = [];
    for (const l of dir.listed) out.push(...assetReadCalls(l.address, deployment));
    for (const l of dir.listed) {
      out.push({ address: l.address, abi: rWAAssetTokenAbi as Abi, functionName: "hasRole", args: [OPERATOR_ROLE, account ?? zeroAddress], chainId: cid });
    }
    for (const l of dir.listed) {
      if (l.appId > 0n && onboarding)
        out.push({ address: onboarding, abi: assetOnboardingAbi as Abi, functionName: "getApplication", args: [l.appId], chainId: cid });
    }
    return out;
  }, [dir.listed, deployment, account, cid, onboarding]);

  const q = useReadContracts({ contracts: calls, allowFailure: true, query: { enabled: isSupported && calls.length > 0, refetchInterval: POLL_MS } });

  const assets = useMemo<AnyAssetInfo[]>(() => {
    const d = q.data as readonly CallResult[] | undefined;
    if (!d) return [];
    const n = dir.listed.length;
    let provIdx = n * ASSET_READS_PER_ASSET + n;
    return dir.listed.map((l, i) => {
      const info = parseAssetReads(d.slice(i * ASSET_READS_PER_ASSET, (i + 1) * ASSET_READS_PER_ASSET), l.address);
      const isOperator = !!account && pick<boolean>(d, n * ASSET_READS_PER_ASSET + i) === true;
      let provenance: Provenance | undefined;
      if (l.appId > 0n && onboarding) {
        const raw = pick<RawApplication>(d, provIdx++);
        if (raw) {
          provenance = {
            applicationId: l.appId,
            issuer: getAddress(raw.issuer),
            issuerName: "",
            debtor: getAddress(raw.debtor),
            debtorName: raw.debtorName,
            validator: getAddress(raw.approvedBy),
            approvedAt: BigInt(raw.decidedAt),
            dueDate: BigInt(raw.dueDate),
            documentHash: raw.documentHash,
            workOrderRef: raw.workOrderRef,
          };
        }
      }
      return { ...info, key: l.key, source: l.key ? "seed" : "onboarding", provenance, isOperator } satisfies AnyAssetInfo;
    });
  }, [q.data, dir.listed, account, onboarding]);

  // Issuer company names for provenance (one getIssuer per distinct issuer).
  const issuers = useMemo(() => [...new Set(assets.map((a) => a.provenance?.issuer).filter((x): x is Address => !!x))], [assets]);
  const issuerQ = useReadContracts({
    contracts: onboarding
      ? issuers.map((i): ReadCall => ({ address: onboarding, abi: assetOnboardingAbi as Abi, functionName: "getIssuer", args: [i], chainId: cid }))
      : [],
    allowFailure: true,
    query: { enabled: isSupported && !!onboarding && issuers.length > 0, refetchInterval: POLL_MS * 5 },
  });
  const withNames = useMemo(() => {
    const names = new Map<string, string>();
    issuers.forEach((i, idx) => {
      const p = pick<{ companyName: string }>((issuerQ.data ?? []) as readonly CallResult[], idx);
      if (p) names.set(i.toLowerCase(), p.companyName);
    });
    return assets.map((a) =>
      a.provenance ? { ...a, provenance: { ...a.provenance, issuerName: names.get(a.provenance.issuer.toLowerCase()) ?? "" } } : a,
    );
  }, [assets, issuers, issuerQ.data]);

  const byAddress = useMemo(() => {
    const m: Record<string, AnyAssetInfo> = {};
    for (const a of withNames) m[a.address.toLowerCase()] = a;
    return m;
  }, [withNames]);

  return {
    assets: withNames,
    byAddress,
    isLoading: dir.isLoading || (isSupported && q.isLoading),
    error: dir.error ?? q.error,
    refetch: () => {
      dir.refetch();
      void q.refetch();
    },
  };
}

export type AnyAssetAccount = Omit<AssetAccount, "key"> & { key: AssetKey | null };

const PER_ACCOUNT = 8; // same reads, same order as useAccountData

/** Connected wallet's per-asset state (wallet balance, dividends, vault position, allowances) for every asset. */
export function useAccountAssets(): { byAddress: Record<string, AnyAssetAccount>; isLoading: boolean; refetch: () => void } {
  const { address } = useAccount();
  const { deployment, isSupported } = useDeployment();
  const dir = useAssetDirectory();
  const cid = deployment.chainId;

  const calls = useMemo<ReadCall[]>(() => {
    if (!address) return [];
    const out: ReadCall[] = [];
    for (const l of dir.listed) {
      const t = (functionName: string, args: readonly unknown[]): ReadCall => ({ address: l.address, abi: rWAAssetTokenAbi as Abi, functionName, args, chainId: cid });
      const v = (functionName: string, args: readonly unknown[]): ReadCall => ({ address: deployment.DefiLendingVault, abi: defiLendingVaultAbi as Abi, functionName, args, chainId: cid });
      out.push(
        t("balanceOf", [address]),
        t("earned", [address]),
        v("positions", [l.address, address]),
        v("debtOf", [l.address, address]),
        v("healthFactor", [l.address, address]),
        v("divClaimable", [l.address, address]),
        t("allowance", [address, deployment.DefiLendingVault]),
        t("allowance", [address, deployment.RWAMarketplace]),
      );
    }
    return out;
  }, [address, dir.listed, deployment, cid]);

  const q = useReadContracts({ contracts: calls, allowFailure: true, query: { enabled: isSupported && !!address && calls.length > 0, refetchInterval: POLL_MS } });

  const byAddress = useMemo(() => {
    const m: Record<string, AnyAssetAccount> = {};
    const d = (q.data ?? []) as readonly CallResult[];
    if (!address || !q.data) return m;
    dir.listed.forEach((l, i) => {
      const o = d.slice(i * PER_ACCOUNT, (i + 1) * PER_ACCOUNT);
      const pos = pick<readonly [bigint, bigint, bigint]>(o, 2);
      m[l.address.toLowerCase()] = {
        key: l.key,
        address: l.address,
        walletBalance: pick<bigint>(o, 0) ?? 0n,
        earned: pick<bigint>(o, 1) ?? 0n,
        collateral: pos?.[0] ?? 0n,
        scaledDebt: pos?.[1] ?? 0n,
        debt: pick<bigint>(o, 3) ?? 0n,
        healthFactor: pick<bigint>(o, 4) ?? ((pos?.[1] ?? 0n) === 0n ? MAX_UINT256 : undefined),
        divClaimable: pick<bigint>(o, 5) ?? 0n,
        allowanceVault: pick<bigint>(o, 6) ?? 0n,
        allowanceMarketplace: pick<bigint>(o, 7) ?? 0n,
      };
    });
    return m;
  }, [q.data, dir.listed, address]);

  return { byAddress, isLoading: !!address && isSupported && (dir.isLoading || q.isLoading), refetch: () => { dir.refetch(); void q.refetch(); } };
}
