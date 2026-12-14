"use client";

import { useMemo } from "react";

import type { AssetAccount, UseAccountData } from "@/hooks/use-account-data";
import { useAccountAssets, useAllAssets, type AnyAssetAccount, type AnyAssetInfo } from "@/hooks/use-all-assets";
import type { AssetInfo, UseAssets } from "@/hooks/use-assets";
import { ASSET_KEYS, ASSET_LABELS, type AssetKey } from "@/lib/assets";

/** A vault-usable asset: a seed asset (key set) or an onboarded work-order token (key null). */
export type VaultAsset = Omit<AssetInfo, "key"> & { key: AssetKey | null; source: "seed" | "onboarding" };
export type VaultAccount = Omit<AssetAccount, "key"> & { key: AssetKey | null };

export type VaultEntry = {
  /** seed: the AssetKey ("INV_ACME"); onboarded: the lowercased token address */
  id: string;
  asset: VaultAsset;
  acct: VaultAccount | undefined;
};

export type UseVaultAssets = {
  /** seed assets first (fixed demo order), then onboarded tokens by application id */
  entries: VaultEntry[];
  byId: Record<string, VaultEntry>;
  /** lowercased token address -> entry */
  byAddress: Record<string, VaultEntry>;
};

/** Display label: the seed label for INV-ACME / GOLD-1G (unchanged demo text), the on-chain symbol (WO-n) otherwise. */
export function vaultAssetLabel(asset: { key: AssetKey | null; symbol: string }): string {
  return asset.key ? ASSET_LABELS[asset.key] : asset.symbol;
}

/**
 * Seed assets keep coming from the existing useAssets / useAccountData reads (so the demo numbers and labels are
 * unchanged); onboarded tokens (spec 6.8) come from useAllAssets / useAccountAssets. Only tokens listed in the
 * RiskEngine are included, because the vault rejects anything else.
 */
export function useVaultAssets(assets: UseAssets, account: UseAccountData): UseVaultAssets {
  const all = useAllAssets();
  const accts = useAccountAssets();

  return useMemo(() => {
    const entries: VaultEntry[] = [];
    for (const key of ASSET_KEYS) {
      const a = assets.byKey[key];
      if (!a) continue;
      entries.push({ id: key, asset: { ...a, source: "seed" }, acct: account.byKey[key] });
    }
    for (const a of all.assets as AnyAssetInfo[]) {
      if (a.source !== "onboarding" || !a.config.listed) continue;
      const id = a.address.toLowerCase();
      const acct: AnyAssetAccount | undefined = accts.byAddress[id];
      entries.push({ id, asset: { ...a, key: null, source: "onboarding" }, acct });
    }
    const byId: Record<string, VaultEntry> = {};
    const byAddress: Record<string, VaultEntry> = {};
    for (const e of entries) {
      byId[e.id] = e;
      byAddress[e.asset.address.toLowerCase()] = e;
    }
    return { entries, byId, byAddress };
  }, [assets.byKey, account.byKey, all.assets, accts.byAddress]);
}
