"use client";

import { useAccount } from "wagmi";

import { getDeployment, type Deployment } from "@/config/contracts";

const ZERO = "0x0000000000000000000000000000000000000000" as const;

/** Inert placeholder used only if no deployment JSON is usable at all. */
const EMPTY_DEPLOYMENT: Deployment = {
  chainId: 31337,
  deployBlock: 0,
  MockUSDC: ZERO,
  ComplianceRegistry: ZERO,
  RiskEngine: ZERO,
  RWAFactory: ZERO,
  INV_ACME: ZERO,
  GOLD_1G: ZERO,
  DefiLendingVault: ZERO,
  RWAMarketplace: ZERO,
};

/** Chain used when no wallet is connected. */
export const DEFAULT_CHAIN_ID = Number(process.env.NEXT_PUBLIC_DEFAULT_CHAIN_ID) || 31337;

export type UseDeployment = {
  /** Addresses for the active chain. Always defined; when `!isSupported` it is the fallback (31337) deployment — do not read from it. */
  deployment: Deployment;
  /** Active chain id: wallet chain when connected, else DEFAULT_CHAIN_ID (31337). */
  chainId: number;
  /** True when a valid deployments/<chainId>.json exists for the active chain. Gate reads/writes on this. */
  isSupported: boolean;
};

/** Pure resolver (usable outside React). */
export function resolveDeployment(chainId: number): { deployment: Deployment; isSupported: boolean } {
  const found = getDeployment(chainId);
  if (found) return { deployment: found, isSupported: true };
  return { deployment: getDeployment(DEFAULT_CHAIN_ID) ?? EMPTY_DEPLOYMENT, isSupported: false };
}

export function useDeployment(): UseDeployment {
  const { chainId: walletChainId, isConnected } = useAccount();
  const chainId = isConnected && walletChainId !== undefined ? walletChainId : DEFAULT_CHAIN_ID;
  const { deployment, isSupported } = resolveDeployment(chainId);
  return { deployment, chainId, isSupported };
}
