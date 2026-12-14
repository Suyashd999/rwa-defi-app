"use client";

import { useState } from "react";
import { useAccount } from "wagmi";

import { PageHeader, PageShell } from "@/components/app/page-header";
import { Notice } from "@/components/app/notice";
import { Section } from "@/components/app/section";
import { ConnectGate } from "@/components/connect-gate";
import { AssetStatusBadge } from "@/components/asset-status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAssets } from "@/hooks/use-assets";
import { useRoles } from "@/hooks/use-roles";
import { ASSET_KEYS, ASSET_LABELS, type AssetKey } from "@/lib/assets";

import { AccessDenied } from "./access-denied";
import { AssetOverview } from "./asset-overview";
import { CashFlowsCard } from "./cash-flows-card";
import { ComplianceCard } from "./compliance-card";
import { GoldPriceCard } from "./gold-price-card";
import { IssuanceCard } from "./issuance-card";
import { LifecycleCard } from "./lifecycle-card";
import { RiskCard } from "./risk-card";
import { RunbookPanel } from "./runbook-panel";
import { TreasuryCard } from "./treasury-card";
import { useAdminChain } from "./use-admin-chain";

/** /admin: role-gated operator / risk / issuer console. */
export function AdminConsole() {
  return (
    <PageShell>
      <PageHeader
        title="Admin"
        description="Operator, risk and issuer controls for the live demo. Each card names the role it needs."
      />
      <ConnectGate message="Connect a role-holding wallet to use the admin console.">
        <RoleGate />
      </ConnectGate>
    </PageShell>
  );
}

function RoleGate() {
  const { address } = useAccount();
  const roles = useRoles();
  const chain = useAdminChain();

  if (roles.isLoading || chain.isLoading) return <Skeleton className="h-64 w-full" />;
  if (!roles.isAnyAdmin && !chain.isUsdcOwner) return <AccessDenied address={address} />;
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
    <div className="flex flex-col gap-12">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
          <Tabs value={key} onValueChange={(v) => setKey(v as AssetKey)}>
            <TabsList aria-label="Asset">
              {ASSET_KEYS.map((k) => {
                const a = byKey[k];
                return (
                  <TabsTrigger key={k} value={k}>
                    {ASSET_LABELS[k]}
                    {a && <AssetStatusBadge status={a.status} />}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>
          <p className="type-helper max-w-[62ch] lg:text-right">
            Asset-scoped cards below follow this selector; the gold feed always targets GOLD-1G.
          </p>
        </div>

        {error && <Notice tone="danger">Could not read assets: {error.message.split("\n")[0]}</Notice>}

        {!asset ? <Skeleton className="h-40 w-full" aria-busy={isLoading} /> : <AssetOverview asset={asset} now={chain.now} />}
      </div>

      {asset && (
        <>
          <RunbookPanel inv={byKey.INV_ACME} chain={chain} />
          <Section
            title="Controls"
            description="Each card needs the role in its top-right chip. Locked cards say why."
          >
            <div className="grid items-start gap-6 lg:grid-cols-2">
              <div className="flex flex-col gap-6">
                <CashFlowsCard key={asset.key} asset={asset} roles={roles} chain={chain} />
                <RiskCard key={asset.key} asset={asset} roles={roles} chain={chain} />
                <GoldPriceCard gold={gold} roles={roles} chain={chain} />
              </div>
              <div className="flex flex-col gap-6">
                <LifecycleCard key={asset.key} asset={asset} roles={roles} chain={chain} />
                <IssuanceCard key={asset.key} asset={asset} roles={roles} chain={chain} />
                <ComplianceCard roles={roles} chain={chain} />
                <TreasuryCard chain={chain} />
              </div>
            </div>
          </Section>
        </>
      )}
    </div>
  );
}
