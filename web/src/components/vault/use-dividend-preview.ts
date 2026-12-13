"use client";

import { useMemo } from "react";
import { useAccount, useReadContracts } from "wagmi";

import { defiLendingVaultAbi, rWAAssetTokenAbi } from "@/abi";
import { ASSET_KEYS, type AssetKey } from "@/lib/assets";
import { pick, type CallResult, type ReadCall } from "@/lib/multicall";
import { POLL_MS } from "@/lib/query";
import { useDeployment } from "@/hooks/use-deployment";

/**
 * Raw inputs for the "sync -> auto-repay" preview, per asset: coupons the vault holds but has not yet harvested
 * (token.earned(vault)), the vault's dividend accumulator and the user's checkpoint.
 */
export type DividendInputs = { vaultEarned: bigint; divAcc: bigint; totalCollateral: bigint; divPaid: bigint };

export function useDividendInputs(): Partial<Record<AssetKey, DividendInputs>> {
  const { address } = useAccount();
  const { deployment, isSupported } = useDeployment();

  const calls = useMemo<ReadCall[]>(() => {
    if (!address) return [];
    const cid = deployment.chainId;
    const out: ReadCall[] = [];
    for (const key of ASSET_KEYS) {
      const token = deployment[key];
      const v = (functionName: string, args: readonly unknown[]): ReadCall => ({
        address: deployment.DefiLendingVault, abi: defiLendingVaultAbi, functionName, args, chainId: cid,
      });
      out.push(
        { address: token, abi: rWAAssetTokenAbi, functionName: "earned", args: [deployment.DefiLendingVault], chainId: cid },
        v("divAcc", [token]),
        v("totalCollateral", [token]),
        v("positions", [token, address]),
      );
    }
    return out;
  }, [address, deployment]);

  const q = useReadContracts({
    contracts: calls,
    allowFailure: true,
    query: { enabled: isSupported && !!address, refetchInterval: POLL_MS },
  });

  return useMemo(() => {
    const d = q.data as readonly CallResult[] | undefined;
    const out: Partial<Record<AssetKey, DividendInputs>> = {};
    if (!d) return out;
    ASSET_KEYS.forEach((key, i) => {
      const s = d.slice(i * 4, i * 4 + 4);
      const pos = pick<readonly [bigint, bigint, bigint]>(s, 3);
      out[key] = {
        vaultEarned: pick<bigint>(s, 0) ?? 0n,
        divAcc: pick<bigint>(s, 1) ?? 0n,
        totalCollateral: pick<bigint>(s, 2) ?? 0n,
        divPaid: pos?.[2] ?? 0n,
      };
    });
    return out;
  }, [q.data]);
}
