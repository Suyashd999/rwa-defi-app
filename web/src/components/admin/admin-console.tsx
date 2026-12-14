"use client";

import { useState } from "react";
import { useAccount } from "wagmi";

import { ConnectGate } from "@/components/connect-gate";
import { AssetStatusBadge } from "@/components/asset-status-badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { useAssets } from "@/hooks/use-assets";
import { useOnboardingRoles } from "@/hooks/use-onboarding";
import { useRoles } from "@/hooks/use-roles";
import { ASSET_KEYS, ASSET_LABELS, type AssetKey } from "@/lib/assets";
import { cn } from "@/lib/utils";

import { AccessDenied } from "./access-denied";
import { AssetOverview } from "./asset-overview";
import { CashFlowsCard } from "./cash-flows-card";
import { ComplianceCard } from "./compliance-card";
import { GoldPriceCard } from "./gold-price-card";
import { IssuanceCard } from "./issuance-card";
import { LifecycleCard } from "./lifecycle-card";
import { OnboardingAdmin } from "./onboarding/onboarding-admin";
import { RiskCard } from "./risk-card";
import { RunbookPanel } from "./runbook-panel";
import { TreasuryCard } from "./treasury-card";
import { useAdminChain } from "./use-admin-chain";

/** /admin: role-gated operator / risk / issuer console. */
export function AdminConsole() {
  return (
    <section className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
        <p className="text-sm text-muted-foreground">
          Operator, risk and issuer console used to drive the live demo. Every control shows the role it needs.
        </p>
      </header>
      <ConnectGate message="Connect a role-holding wallet to use the admin console.">
        <RoleGate />
      </ConnectGate>
    </section>
  );
}

function RoleGate() {
  const { address } = useAccount();
  const roles = useRoles();
  const chain = useAdminChain();
  const onboardingRoles = useOnboardingRoles();

  if (roles.isLoading || chain.isLoading || onboardingRoles.isLoading) return <Skeleton className="h-64 w-full" />;
  if (!roles.isAnyAdmin && !chain.isUsdcOwner && !onboardingRoles.isOnboardingAdmin) return <AccessDenied address={address} />;
  return <Console />;
}

function Console() {
  const roles = useRoles();
  const chain = useAdminChain();
  const { byKey, isLoading, error } = useAssets();
  const [key, setKey] = useState<AssetKey>("INV_ACME");

  const asset = byKey[key];
  const gold = byKey.GOLD_1G;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Asset">
        {ASSET_KEYS.map((k) => {
          const a = byKey[k];
          const active = k === key;
          return (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setKey(k)}
              className={cn(
                "flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
                active
                  ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-400"
                  : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {ASSET_LABELS[k]}
              {a && <AssetStatusBadge status={a.status} />}
            </button>
          );
        })}
        <span className="ml-auto text-xs text-muted-foreground">
          Asset-scoped cards below follow this selector; the gold feed always targets GOLD-1G.
        </span>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>Could not read assets: {error.message.split("\n")[0]}</AlertDescription>
        </Alert>
      )}

      {!asset ? (
        <Skeleton className="h-40 w-full" aria-busy={isLoading} />
      ) : (
        <>
          <AssetOverview asset={asset} now={chain.now} />
          <RunbookPanel inv={byKey.INV_ACME} chain={chain} />
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <div className="space-y-4">
              <CashFlowsCard key={asset.key} asset={asset} roles={roles} chain={chain} />
              <RiskCard key={asset.key} asset={asset} roles={roles} chain={chain} />
              <GoldPriceCard gold={gold} roles={roles} chain={chain} />
            </div>
            <div className="space-y-4">
              <LifecycleCard key={asset.key} asset={asset} roles={roles} chain={chain} />
              <IssuanceCard key={asset.key} asset={asset} roles={roles} chain={chain} />
              <ComplianceCard roles={roles} chain={chain} />
              <TreasuryCard chain={chain} />
            </div>
          </div>
        </>
      )}

      <OnboardingAdmin />
    </div>
  );
}
