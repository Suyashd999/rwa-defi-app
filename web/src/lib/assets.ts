import type { Deployment } from "@/config/contracts";

/** The two MVP asset tokens, keyed by their field name in the deployment JSON. */
export const ASSET_KEYS = ["INV_ACME", "GOLD_1G"] as const;
export type AssetKey = (typeof ASSET_KEYS)[number];

export const ASSET_LABELS: Record<AssetKey, string> = {
  INV_ACME: "INV-ACME",
  GOLD_1G: "GOLD-1G",
};

export function assetAddress(deployment: Deployment, key: AssetKey): `0x${string}` {
  return deployment[key];
}

/** Reverse lookup: token address -> AssetKey (case-insensitive). */
export function assetKeyByAddress(deployment: Deployment, address: string): AssetKey | undefined {
  const a = address.toLowerCase();
  return ASSET_KEYS.find((k) => deployment[k].toLowerCase() === a);
}

/** RiskEngine.Kind */
export const KIND_LABELS = ["Cash flow", "Commodity"] as const;
/** RWAAssetToken.Status */
export const STATUS_LABELS = ["Active", "Grace", "Defaulted", "Settled"] as const;
export type AssetStatusCode = 0 | 1 | 2 | 3;
