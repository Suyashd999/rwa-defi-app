"use client";

import { useEffect, useMemo, useState } from "react";
import { useAccount, useBlock, useReadContracts } from "wagmi";

import { complianceRegistryAbi, defiLendingVaultAbi, mockUSDCAbi, rWAAssetTokenAbi } from "@/abi";
import { ROLE_IDS } from "@/hooks/use-roles";
import { useDeployment } from "@/hooks/use-deployment";
import { pick, type CallResult, type ReadCall } from "@/lib/multicall";
import { POLL_MS } from "@/lib/query";

/**
 * Best estimate of the timestamp the NEXT block will carry, in unix seconds (ticks every second).
 * Uses the pending block (anvil applies evm_increaseTime offsets there); falls back to wall clock if
 * the RPC refuses the pending tag.
 */
export function useChainNow(): bigint {
  const { chainId } = useDeployment();
  const block = useBlock({ chainId, blockTag: "pending", query: { refetchInterval: POLL_MS } });
  const [wall, setWall] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setWall(Date.now()), 1_000);
    return () => clearInterval(id);
  }, []);
  const base = block.data?.timestamp;
  if (base === undefined) return BigInt(Math.floor(wall / 1000));
  const elapsedMs = Math.max(0, wall - block.dataUpdatedAt);
  return base + BigInt(Math.floor(elapsedMs / 1000));
}

export type AdminChain = {
  /** estimated next-block timestamp (unix seconds) */
  now: bigint;
  /** MockUSDC.owner() */
  usdcOwner: `0x${string}` | undefined;
  /** connected wallet == MockUSDC.owner() */
  isUsdcOwner: boolean;
  /** DEFAULT_ADMIN_ROLE on ComplianceRegistry (setSystem) */
  isRegistryAdmin: boolean;
  /** DEFAULT_ADMIN_ROLE on DefiLendingVault (seedReserve) */
  isVaultAdmin: boolean;
  /** connected wallet USDC (6dp) */
  usdcBalance: bigint;
  vault: { cash: bigint; reserves: bigint; totalShares: bigint; totalScaledDebt: bigint };
  /** INV-ACME accPerToken (> 0 after the first distributeProfit) */
  invAccPerToken: bigint;
  isLoading: boolean;
};

/** Admin-specific reads that the shared hooks do not cover, polled with the rest of the app. */
export function useAdminChain(): AdminChain {
  const { address } = useAccount();
  const { deployment, isSupported } = useDeployment();
  const now = useChainNow();

  const calls = useMemo<ReadCall[]>(() => {
    if (!address) return [];
    const cid = deployment.chainId;
    const usdc = (functionName: string, args?: readonly unknown[]): ReadCall => ({
      address: deployment.MockUSDC, abi: mockUSDCAbi, functionName, args, chainId: cid,
    });
    const vault = (functionName: string): ReadCall => ({
      address: deployment.DefiLendingVault, abi: defiLendingVaultAbi, functionName, chainId: cid,
    });
    return [
      usdc("owner"), // 0
      usdc("balanceOf", [address]), // 1
      { address: deployment.ComplianceRegistry, abi: complianceRegistryAbi, functionName: "hasRole", args: [ROLE_IDS.DEFAULT_ADMIN, address], chainId: cid }, // 2
      { address: deployment.DefiLendingVault, abi: defiLendingVaultAbi, functionName: "hasRole", args: [ROLE_IDS.DEFAULT_ADMIN, address], chainId: cid }, // 3
      vault("cash"), // 4
      vault("reserves"), // 5
      vault("totalShares"), // 6
      vault("totalScaledDebt"), // 7
      { address: deployment.INV_ACME, abi: rWAAssetTokenAbi, functionName: "accPerToken", chainId: cid }, // 8
    ];
  }, [address, deployment]);

  const q = useReadContracts({
    contracts: calls,
    allowFailure: true,
    query: { enabled: isSupported && !!address, refetchInterval: POLL_MS },
  });

  const d = q.data as readonly CallResult[] | undefined;
  const usdcOwner = pick<`0x${string}`>(d, 0);
  return {
    now,
    usdcOwner,
    isUsdcOwner: !!address && !!usdcOwner && usdcOwner.toLowerCase() === address.toLowerCase(),
    isRegistryAdmin: pick<boolean>(d, 2) === true,
    isVaultAdmin: pick<boolean>(d, 3) === true,
    usdcBalance: pick<bigint>(d, 1) ?? 0n,
    vault: {
      cash: pick<bigint>(d, 4) ?? 0n,
      reserves: pick<bigint>(d, 5) ?? 0n,
      totalShares: pick<bigint>(d, 6) ?? 0n,
      totalScaledDebt: pick<bigint>(d, 7) ?? 0n,
    },
    invAccPerToken: pick<bigint>(d, 8) ?? 0n,
    isLoading: !!address && isSupported && q.isLoading,
  };
}
