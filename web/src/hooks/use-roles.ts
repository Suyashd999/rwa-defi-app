"use client";

import { useMemo } from "react";
import { useAccount, useReadContracts } from "wagmi";
import { keccak256, toBytes, zeroHash, type Hex } from "viem";

import {
  complianceRegistryAbi,
  defiLendingVaultAbi,
  riskEngineAbi,
  rWAAssetTokenAbi,
} from "@/abi";
import { ASSET_KEYS, type AssetKey } from "@/lib/assets";
import { pick, type CallResult, type ReadCall } from "@/lib/multicall";
import { POLL_MS } from "@/lib/query";
import { useDeployment } from "@/hooks/use-deployment";

export const ROLE_IDS = {
  DEFAULT_ADMIN: zeroHash,
  KYC_ADMIN: keccak256(toBytes("KYC_ADMIN")),
  ISSUER: keccak256(toBytes("ISSUER_ROLE")),
  OPERATOR: keccak256(toBytes("OPERATOR_ROLE")),
  RISK_ADMIN: keccak256(toBytes("RISK_ADMIN")),
  PRICE_FEEDER: keccak256(toBytes("PRICE_FEEDER")),
} as const satisfies Record<string, Hex>;

export type Roles = {
  /** DEFAULT_ADMIN_ROLE on any of: ComplianceRegistry, RiskEngine, DefiLendingVault, asset tokens */
  defaultAdmin: boolean;
  /** ComplianceRegistry.KYC_ADMIN (can call setKYC) */
  kycAdmin: boolean;
  /** ISSUER_ROLE on any asset token (can mintAsset) */
  issuer: boolean;
  /** OPERATOR_ROLE on any asset token (distributeProfit, grace/cure/default, fund/settle) */
  operator: boolean;
  /** RiskEngine.RISK_ADMIN (setConfig; override price guard) */
  riskAdmin: boolean;
  /** RiskEngine.PRICE_FEEDER (setPrice) */
  priceFeeder: boolean;
  /** Per-asset ISSUER/OPERATOR (roles live on each token) */
  byAsset: Record<AssetKey, { issuer: boolean; operator: boolean }>;
  /** true if the wallet holds any role above — drives the Admin tab visibility */
  isAnyAdmin: boolean;
};

export type UseRoles = Roles & { isLoading: boolean };

const NONE: Roles = {
  defaultAdmin: false, kycAdmin: false, issuer: false, operator: false, riskAdmin: false, priceFeeder: false,
  byAsset: { INV_ACME: { issuer: false, operator: false }, GOLD_1G: { issuer: false, operator: false } },
  isAnyAdmin: false,
};

/** Role checks for the connected wallet (all false when disconnected). */
export function useRoles(): UseRoles {
  const { address } = useAccount();
  const { deployment, isSupported } = useDeployment();

  const calls = useMemo<ReadCall[]>(() => {
    if (!address) return [];
    const cid = deployment.chainId;
    const has = (target: `0x${string}`, abi: ReadCall["abi"], role: Hex): ReadCall => ({
      address: target, abi, functionName: "hasRole", args: [role, address], chainId: cid,
    });
    const out: ReadCall[] = [
      has(deployment.ComplianceRegistry, complianceRegistryAbi, ROLE_IDS.DEFAULT_ADMIN), // 0
      has(deployment.ComplianceRegistry, complianceRegistryAbi, ROLE_IDS.KYC_ADMIN), // 1
      has(deployment.RiskEngine, riskEngineAbi, ROLE_IDS.DEFAULT_ADMIN), // 2
      has(deployment.RiskEngine, riskEngineAbi, ROLE_IDS.RISK_ADMIN), // 3
      has(deployment.RiskEngine, riskEngineAbi, ROLE_IDS.PRICE_FEEDER), // 4
      has(deployment.DefiLendingVault, defiLendingVaultAbi, ROLE_IDS.DEFAULT_ADMIN), // 5
    ];
    for (const key of ASSET_KEYS) {
      const t = deployment[key];
      out.push(
        has(t, rWAAssetTokenAbi, ROLE_IDS.DEFAULT_ADMIN),
        has(t, rWAAssetTokenAbi, ROLE_IDS.ISSUER),
        has(t, rWAAssetTokenAbi, ROLE_IDS.OPERATOR),
      );
    }
    return out;
  }, [address, deployment]);

  const q = useReadContracts({
    contracts: calls,
    allowFailure: true,
    query: { enabled: isSupported && !!address, refetchInterval: POLL_MS * 5 },
  });

  const roles = useMemo<Roles>(() => {
    if (!address || !q.data) return NONE;
    const d = q.data as readonly CallResult[];
    const b = (i: number) => pick<boolean>(d, i) === true;
    const byAsset = {} as Roles["byAsset"];
    let tokenAdmin = false;
    ASSET_KEYS.forEach((key, i) => {
      const o = 6 + i * 3;
      tokenAdmin ||= b(o);
      byAsset[key] = { issuer: b(o + 1), operator: b(o + 2) };
    });
    const defaultAdmin = b(0) || b(2) || b(5) || tokenAdmin;
    const issuer = ASSET_KEYS.some((k) => byAsset[k].issuer);
    const operator = ASSET_KEYS.some((k) => byAsset[k].operator);
    const kycAdmin = b(1);
    const riskAdmin = b(3);
    const priceFeeder = b(4);
    return {
      defaultAdmin, kycAdmin, issuer, operator, riskAdmin, priceFeeder, byAsset,
      isAnyAdmin: defaultAdmin || kycAdmin || issuer || operator || riskAdmin || priceFeeder,
    };
  }, [address, q.data]);

  return { ...roles, isLoading: !!address && isSupported && q.isLoading };
}
