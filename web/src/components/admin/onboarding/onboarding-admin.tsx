"use client";

import { useEffect } from "react";

import { NotDeployedNotice } from "@/components/onboarding-shared";
import { useApplications, useBaseGuardCtx, useGuardCtxMap, useOnboardingAddresses, useOnboardingConfig } from "@/hooks/use-onboarding";

import { Warn } from "../admin-ui";
import { IssuersCard } from "./issuers-card";
import { OpenApplicationsCard } from "./open-applications-card";
import { RolesCard } from "./roles-card";
import { ServicingCard } from "./servicing-card";
import { SettingsCard } from "./settings-card";

/** Admin console additions for asset onboarding (spec 6.7), appended below the existing cards at #onboarding. */
export function OnboardingAdmin() {
  const { isDeployed } = useOnboardingAddresses();

  // /admin#onboarding deep links (Journey next actions): the section renders after the console loads.
  useEffect(() => {
    if (typeof window === "undefined" || window.location.hash !== "#onboarding") return;
    const id = window.setTimeout(() => document.getElementById("onboarding")?.scrollIntoView({ block: "start" }), 300);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <section id="onboarding" aria-labelledby="onboarding-heading" className="scroll-mt-24 space-y-4">
      <div className="space-y-1">
        <h2 id="onboarding-heading" className="text-xl font-semibold tracking-tight">Asset onboarding</h2>
        <p className="text-sm text-muted-foreground">
          Issuers, platform roles, limits, open work orders and servicing of tokenized work orders. All dates are chain time.
        </p>
      </div>
      {isDeployed ? <Cards /> : <NotDeployedNotice />}
    </section>
  );
}

function Cards() {
  const base = useBaseGuardCtx();
  const { config } = useOnboardingConfig();
  const { applications, error } = useApplications();
  const ctxById = useGuardCtxMap(applications);
  return (
    <div className="space-y-4">
      {error && <Warn tone="bad">Could not read applications: {error.message.split("\n")[0]}</Warn>}
      <RolesCard applications={applications} ctxById={ctxById} />
      <IssuersCard base={base} />
      <OpenApplicationsCard base={base} applications={applications} ctxById={ctxById} />
      <SettingsCard base={base} config={config} />
      <ServicingCard base={base} applications={applications} ctxById={ctxById} />
    </div>
  );
}
