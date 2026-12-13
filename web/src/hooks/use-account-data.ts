"use client";

import { useMemo } from "react";
import { useAccount, useBlock, useReadContracts } from "wagmi";
import type { Address, Hex } from "viem";

import {
  complianceRegistryAbi,
  defiLendingVaultAbi,
  mockUSDCAbi,
  rWAAssetTokenAbi,
} from "@/abi";
import { ASSET_KEYS, type AssetKey } from "@/lib/assets";
import { pick, type CallResult, type ReadCall } from "@/lib/multicall";
import { POLL_MS } from "@/lib/query";
import { useDeployment } from "@/hooks/use-deployment";

export { useInvalidateAll } from "@/hooks/use-invalidate";

const BPS = 10_000n;
const RAY = 10n ** 27n;
const MAX_UINT256 = 2n ** 256n - 1n;

/* ------------------------------------------------------------------ KYC */

export type KycInfo = {
  /** ComplianceRegistry.isVerified (accounts for expiry + system flag) */
  isVerified: boolean;
  /** identities().verified flag (may be true while expired) */
  verifiedFlag: boolean;
  /** system addresses (vault etc.) are always verified */
  isSystem: boolean;
  /** unix seconds; 0 if never attested */
  expiresAt: bigint;
  /** verified flag set but expiresAt is in the past */
  isExpired: boolean;
  claimHash: Hex;
};

export type UseKyc = { kyc: KycInfo | undefined; isLoading: boolean; refetch: () => void };

/** Lightweight KYC-only read (used by the header badge and Onboarding). undefined when disconnected. */
export function useKyc(): UseKyc {
  const { address } = useAccount();
  const { deployment, isSupported } = useDeployment();

  // Expiry is judged against chain time (anvil time can be warped), not the browser clock.
  const { data: block } = useBlock({ chainId: deployment.chainId, watch: true, query: { enabled: isSupported } });
  const chainNow = block?.timestamp;

  const q = useReadContracts({
    contracts: address
      ? [
          { address: deployment.ComplianceRegistry, abi: complianceRegistryAbi, functionName: "identities", args: [address], chainId: deployment.chainId },
          { address: deployment.ComplianceRegistry, abi: complianceRegistryAbi, functionName: "isVerified", args: [address], chainId: deployment.chainId },
        ]
      : [],
    allowFailure: true,
    query: { enabled: isSupported && !!address, refetchInterval: POLL_MS },
  });

  const kyc = useMemo<KycInfo | undefined>(() => {
    if (!address || !q.data) return undefined;
    const d = q.data as readonly CallResult[];
    const id = pick<readonly [boolean, boolean, bigint | number, Hex]>(d, 0);
    const ok = pick<boolean>(d, 1);
    if (!id || ok === undefined) return undefined;
    const expiresAt = BigInt(id[2]);
    return {
      isVerified: ok,
      verifiedFlag: id[0],
      isSystem: id[1],
      expiresAt,
      isExpired: chainNow !== undefined && id[0] && !id[1] && expiresAt < chainNow,
      claimHash: id[3],
    };
  }, [address, q.data, chainNow]);

  return { kyc, isLoading: !!address && isSupported && q.isLoading, refetch: () => void q.refetch() };
}

/* ---------------------------------------------------------------- Vault */

export type VaultStats = {
  /** USDC 6dp */
  cash: bigint;
  reserves: bigint;
  /** lender-owned assets = cash + debt - reserves */
  lenderAssets: bigint;
  totalShares: bigint;
  /** RAY (1e27) */
  borrowIndex: bigint;
  totalScaledDebt: bigint;
  /** totalScaledDebt * borrowIndex / RAY (USDC 6dp) */
  totalDebt: bigint;
  borrowRateBps: bigint;
  /** debt / (cash + debt) in bps */
  utilisationBps: bigint;
  /** borrowRate * utilisation * 90% (reserve factor 10%), bps */
  supplyAprBps: bigint;
  /** cash + debt (gross TVL), USDC 6dp */
  tvl: bigint;
};

/** value (USDC 6dp) of `shares` at the current exchange rate. */
export function shareValue(vault: Pick<VaultStats, "lenderAssets" | "totalShares">, shares: bigint): bigint {
  return vault.totalShares === 0n ? shares : (shares * vault.lenderAssets) / vault.totalShares;
}

export type UseVaultStats = { vault: VaultStats | undefined; isLoading: boolean; refetch: () => void };

/** Pool-level vault stats; works without a wallet. */
export function useVaultStats(): UseVaultStats {
  const { deployment, isSupported } = useDeployment();
  const v = (functionName: string): ReadCall => ({
    address: deployment.DefiLendingVault, abi: defiLendingVaultAbi, functionName, chainId: deployment.chainId,
  });
  const q = useReadContracts({
    contracts: [v("cash"), v("reserves"), v("lenderAssets"), v("totalShares"), v("borrowIndex"), v("totalScaledDebt"), v("borrowRateBps")],
    allowFailure: true,
    query: { enabled: isSupported, refetchInterval: POLL_MS },
  });

  const vault = useMemo<VaultStats | undefined>(() => {
    if (!q.data) return undefined;
    const d = q.data as readonly CallResult[];
    const cash = pick<bigint>(d, 0) ?? 0n;
    const reserves = pick<bigint>(d, 1) ?? 0n;
    const lenderAssets = pick<bigint>(d, 2) ?? 0n;
    const totalShares = pick<bigint>(d, 3) ?? 0n;
    const borrowIndex = pick<bigint>(d, 4) ?? RAY;
    const totalScaledDebt = pick<bigint>(d, 5) ?? 0n;
    const borrowRateBps = pick<bigint>(d, 6) ?? 0n;
    const totalDebt = (totalScaledDebt * borrowIndex) / RAY;
    const gross = cash + totalDebt;
    const utilisationBps = gross === 0n ? 0n : (totalDebt * BPS) / gross;
    const supplyAprBps = (borrowRateBps * utilisationBps * 9_000n) / (BPS * BPS);
    return {
      cash, reserves, lenderAssets, totalShares, borrowIndex, totalScaledDebt, totalDebt,
      borrowRateBps, utilisationBps, supplyAprBps, tvl: gross,
    };
  }, [q.data]);

  return { vault, isLoading: isSupported && q.isLoading, refetch: () => void q.refetch() };
}

/* -------------------------------------------------------- Account data */

export type AssetAccount = {
  key: AssetKey;
  /** The asset TOKEN contract address (RWAAssetToken), NOT the user's wallet address. */
  address: Address;
  /** wallet balance, 18dp */
  walletBalance: bigint;
  /** RWAAssetToken.earned(user): unclaimed dividends, USDC 6dp */
  earned: bigint;
  /** collateral locked in the vault, 18dp */
  collateral: bigint;
  scaledDebt: bigint;
  /** vault.debtOf, USDC 6dp (rounded up, includes accrued interest) */
  debt: bigint;
  /** vault.healthFactor, 1e18. MAX_UINT256 when no debt. undefined if price stale/unavailable. */
  healthFactor: bigint | undefined;
  /** vault.divClaimable: dividends left after auto-repay, USDC 6dp */
  divClaimable: bigint;
  /** token.allowance(user, vault), 18dp */
  allowanceVault: bigint;
  /** token.allowance(user, marketplace), 18dp */
  allowanceMarketplace: bigint;
};

export type UseAccountData = {
  address: Address | undefined;
  isConnected: boolean;
  /** false until first successful read for the connected address */
  isLoading: boolean;
  kyc: KycInfo | undefined;
  usdc: {
    /** 6dp */
    balance: bigint;
    allowanceVault: bigint;
    allowanceMarketplace: bigint;
  };
  assets: AssetAccount[];
  byKey: Partial<Record<AssetKey, AssetAccount>>;
  vault: VaultStats | undefined;
  /** lender position */
  lender: {
    shares: bigint;
    /** current USDC value of `shares` */
    value: bigint;
  };
  refetch: () => void;
};

const PER_ASSET = 8; // balanceOf, earned, positions, debtOf, healthFactor, divClaimable, allowanceVault, allowanceMarketplace
const NO_DEBT = MAX_UINT256;

/** Everything the UI needs about the connected wallet, polled every 4s. Safe when disconnected (zeros). */
export function useAccountData(): UseAccountData {
  const { address, isConnected } = useAccount();
  const { deployment, isSupported } = useDeployment();
  const { kyc, refetch: refetchKyc } = useKyc();
  const { vault, refetch: refetchVault } = useVaultStats();

  const calls = useMemo<ReadCall[]>(() => {
    if (!address) return [];
    const cid = deployment.chainId;
    const usdc = (functionName: string, args: readonly unknown[]): ReadCall => ({
      address: deployment.MockUSDC, abi: mockUSDCAbi, functionName, args, chainId: cid,
    });
    const out: ReadCall[] = [
      usdc("balanceOf", [address]),
      usdc("allowance", [address, deployment.DefiLendingVault]),
      usdc("allowance", [address, deployment.RWAMarketplace]),
      { address: deployment.DefiLendingVault, abi: defiLendingVaultAbi, functionName: "shares", args: [address], chainId: cid },
    ];
    for (const key of ASSET_KEYS) {
      const token = deployment[key];
      const t = (functionName: string, args: readonly unknown[]): ReadCall => ({
        address: token, abi: rWAAssetTokenAbi, functionName, args, chainId: cid,
      });
      const vlt = (functionName: string, args: readonly unknown[]): ReadCall => ({
        address: deployment.DefiLendingVault, abi: defiLendingVaultAbi, functionName, args, chainId: cid,
      });
      out.push(
        t("balanceOf", [address]),
        t("earned", [address]),
        vlt("positions", [token, address]),
        vlt("debtOf", [token, address]),
        vlt("healthFactor", [token, address]),
        vlt("divClaimable", [token, address]),
        t("allowance", [address, deployment.DefiLendingVault]),
        t("allowance", [address, deployment.RWAMarketplace]),
      );
    }
    return out;
  }, [address, deployment]);

  const q = useReadContracts({
    contracts: calls,
    allowFailure: true,
    query: { enabled: isSupported && !!address, refetchInterval: POLL_MS },
  });

  const data = useMemo(() => {
    const d = (q.data ?? []) as readonly CallResult[];
    const usdc = {
      balance: pick<bigint>(d, 0) ?? 0n,
      allowanceVault: pick<bigint>(d, 1) ?? 0n,
      allowanceMarketplace: pick<bigint>(d, 2) ?? 0n,
    };
    const shares = pick<bigint>(d, 3) ?? 0n;
    const assets: AssetAccount[] = ASSET_KEYS.map((key, i) => {
      const o = d.slice(4 + i * PER_ASSET, 4 + (i + 1) * PER_ASSET);
      const pos = pick<readonly [bigint, bigint, bigint]>(o, 2);
      return {
        key,
        address: deployment[key],
        walletBalance: pick<bigint>(o, 0) ?? 0n,
        earned: pick<bigint>(o, 1) ?? 0n,
        collateral: pos?.[0] ?? 0n,
        scaledDebt: pos?.[1] ?? 0n,
        debt: pick<bigint>(o, 3) ?? 0n,
        healthFactor: pick<bigint>(o, 4) ?? ((pos?.[1] ?? 0n) === 0n ? NO_DEBT : undefined),
        divClaimable: pick<bigint>(o, 5) ?? 0n,
        allowanceVault: pick<bigint>(o, 6) ?? 0n,
        allowanceMarketplace: pick<bigint>(o, 7) ?? 0n,
      };
    });
    return { usdc, shares, assets };
  }, [q.data, deployment]);

  const byKey = useMemo(() => {
    const m: Partial<Record<AssetKey, AssetAccount>> = {};
    for (const a of data.assets) m[a.key] = a;
    return m;
  }, [data.assets]);

  return {
    address,
    isConnected,
    isLoading: !!address && isSupported && q.isLoading,
    kyc,
    usdc: data.usdc,
    assets: data.assets,
    byKey,
    vault,
    lender: { shares: data.shares, value: vault ? shareValue(vault, data.shares) : 0n },
    refetch: () => {
      void q.refetch();
      refetchKyc();
      refetchVault();
    },
  };
}
