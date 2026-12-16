"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAccount } from "wagmi";

import { ConnectGate } from "@/components/connect-gate";
import { PageHeader } from "@/components/page-header";
import { AssetStatusBadge } from "@/components/asset-status-badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAssets } from "@/hooks/use-assets";
import { useOnboardingRoles } from "@/hooks/use-onboarding";
import { useRoles } from "@/hooks/use-roles";
import { ASSET_KEYS, ASSET_LABELS, type AssetKey } from "@/lib/assets";
import { cn } from "@/lib/utils";

import { AccessDenied } from "./access-denied";
import { ADMIN_TABS, AdminGroup, parseAdminTab, type AdminTab } from "./admin-layout";
import { AssetOverview } from "./asset-overview";
import { CashFlowsCard } from "./cash-flows-card";
import { ComplianceCard } from "./compliance-card";
import { GoldPriceCard } from "./gold-price-card";
import { IssuanceCard } from "./issuance-card";
import { LifecycleCard } from "./lifecycle-card";
import { OnboardedServicing, OnboardingDataProvider, OnboardingGroup } from "./onboarding/onboarding-admin";
import { RiskCard } from "./risk-card";
import { RunbookPanel } from "./runbook-panel";
import { StatusStrip, useOnboardingSummary } from "./status-strip";
import { TreasuryCard } from "./treasury-card";
import { useAdminChain } from "./use-admin-chain";

/** /admin: role-gated operator / risk / issuer console. */
export function AdminConsole() {
  return (
    <section className="space-y-6">
      <PageHeader
        title="Admin"
        description="Operator, risk and issuer console used to drive the live demo. Every control shows the role it needs."
        actions={
          <Link href="/admin?tab=onboarding" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Needs action
          </Link>
        }
      />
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
  // useSearchParams (the ?tab= URL sync) needs a Suspense boundary because app/admin/page.tsx is static.
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <Console />
    </Suspense>
  );
}

/** Items waiting for an admin, shown after the Onboarding tab label (same number as the "Needs action" status cell). */
function OnboardingTabCount({ now }: { now: bigint }) {
  const summary = useOnboardingSummary(now);
  if (!summary || summary.needsAction === 0) return null;
  return (
    <>
      <span className="rounded-md bg-caution-soft px-1.5 text-xs tabular-nums text-caution">{summary.needsAction}</span>
      <span className="sr-only">need action</span>
    </>
  );
}

function Console() {
  const roles = useRoles();
  const chain = useAdminChain();
  const { byKey, isLoading, error } = useAssets();
  const [key, setKey] = useState<AssetKey>("INV_ACME");

  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlTab = parseAdminTab(searchParams.get("tab"));
  const [tab, setTab] = useState<AdminTab>(urlTab);

  // Follow the URL when it changes from outside (status strip links, runbook links, back/forward).
  useEffect(() => {
    setTab(urlTab);
  }, [urlTab]);

  // Deep links with a card anchor (/admin?tab=assets#lifecycle): the card mounts after the tab switches.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;
    const timer = window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "start" }), 200);
    return () => window.clearTimeout(timer);
  }, [urlTab]);

  const select = (next: AdminTab) => {
    setTab(next);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", next);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const asset = byKey[key];
  const gold = byKey.GOLD_1G;

  return (
    <OnboardingDataProvider>
      <div className="space-y-6">
        <StatusStrip now={chain.now} />

        <Tabs value={tab} onValueChange={(v) => select(parseAdminTab(String(v)))}>
          <TabsList
            variant="line"
            aria-label="Admin sections"
            className="overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {ADMIN_TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value} className="group-data-horizontal/tabs:after:bottom-0">
                {t.label}
                {t.value === "onboarding" && <OnboardingTabCount now={chain.now} />}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="onboarding" className="pt-6">
            <OnboardingGroup />
          </TabsContent>

          <TabsContent value="assets" className="pt-6">
            <AdminGroup
              id="assets"
              title="Assets & servicing"
              description="Pick an asset, then distribute cash flows, move it through grace, default and settlement, mint, and service onboarded work-order tokens."
            >
              <div className="space-y-2">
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
                          "flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:outline-none",
                          active
                            ? "border-primary/30 bg-primary/10 text-primary"
                            : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                      >
                        {ASSET_LABELS[k]}
                        {a && <AssetStatusBadge status={a.status} />}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[13px] leading-[18px] text-muted-foreground">
                  Asset-scoped cards below follow this selector; the gold feed always targets GOLD-1G.
                </p>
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
                  <CashFlowsCard key={asset.key} asset={asset} roles={roles} chain={chain} />
                  <LifecycleCard key={asset.key} asset={asset} roles={roles} chain={chain} />
                  <IssuanceCard key={asset.key} asset={asset} roles={roles} chain={chain} />
                </>
              )}
              <OnboardedServicing />
            </AdminGroup>
          </TabsContent>

          <TabsContent value="risk" className="pt-6">
            {asset ? (
              <AdminGroup
                id="risk-pricing"
                title="Risk & pricing"
                description="Change RiskEngine parameters for the selected asset and push the GOLD-1G spot price."
              >
                <RiskCard key={asset.key} asset={asset} roles={roles} chain={chain} />
                <GoldPriceCard gold={gold} roles={roles} chain={chain} />
              </AdminGroup>
            ) : (
              <Skeleton className="h-40 w-full" aria-busy={isLoading} />
            )}
          </TabsContent>

          <TabsContent value="treasury" className="pt-6">
            {asset ? (
              <AdminGroup
                id="treasury-compliance"
                title="Treasury & compliance"
                description="Verify or revoke KYC, flag system addresses, mint test USDC and seed the vault reserve."
              >
                <ComplianceCard roles={roles} chain={chain} />
                <TreasuryCard chain={chain} />
              </AdminGroup>
            ) : (
              <Skeleton className="h-40 w-full" aria-busy={isLoading} />
            )}
          </TabsContent>

          <TabsContent value="runbook" className="pt-6">
            {asset ? (
              <AdminGroup id="runbook-group" title="Runbook" description="The demo script, with live chain ticks per step.">
                <RunbookPanel inv={byKey.INV_ACME} chain={chain} />
              </AdminGroup>
            ) : (
              <Skeleton className="h-40 w-full" aria-busy={isLoading} />
            )}
          </TabsContent>
        </Tabs>
      </div>
    </OnboardingDataProvider>
  );
}
