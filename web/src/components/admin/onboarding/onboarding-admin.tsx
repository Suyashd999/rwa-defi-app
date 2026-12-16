"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";

import { NotDeployedNotice } from "@/components/onboarding-shared";
import { useApplications, useBaseGuardCtx, useGuardCtxMap, useOnboardingAddresses, useOnboardingConfig } from "@/hooks/use-onboarding";
import type { Application, OnboardingConfig } from "@/lib/onboarding";
import type { BaseGuardCtx, GuardCtx } from "@/lib/onboarding-guards";

import { Warn } from "../admin-ui";
import { AdminGroup } from "../admin-layout";
import { IssuersCard } from "./issuers-card";
import { OpenApplicationsCard } from "./open-applications-card";
import { RolesCard } from "./roles-card";
import { ServicingCard } from "./servicing-card";
import { SettingsCard } from "./settings-card";

/** Everything the onboarding cards, the servicing card and the status strip read, loaded once per console. */
export type OnboardingData = {
  base: BaseGuardCtx;
  config: OnboardingConfig | undefined;
  applications: Application[];
  applicationsError: Error | null;
  ctxById: Map<bigint, GuardCtx>;
};

/** undefined = no provider; null = AssetOnboarding is not part of the active deployment. */
const OnboardingDataContext = createContext<OnboardingData | null | undefined>(undefined);

/** Loads onboarding state once (only when AssetOnboarding is deployed) and shares it with every group below. */
export function OnboardingDataProvider({ children }: { children: ReactNode }) {
  const { isDeployed } = useOnboardingAddresses();
  if (!isDeployed) return <OnboardingDataContext.Provider value={null}>{children}</OnboardingDataContext.Provider>;
  return <LoadedProvider>{children}</LoadedProvider>;
}

function LoadedProvider({ children }: { children: ReactNode }) {
  const base = useBaseGuardCtx();
  const { config } = useOnboardingConfig();
  const { applications, error } = useApplications();
  const ctxById = useGuardCtxMap(applications);
  return (
    <OnboardingDataContext.Provider value={{ base, config, applications, applicationsError: error, ctxById }}>
      {children}
    </OnboardingDataContext.Provider>
  );
}

/** Onboarding state shared by the console; null when AssetOnboarding is not deployed on this network. */
export function useOnboardingData(): OnboardingData | null {
  const v = useContext(OnboardingDataContext);
  if (v === undefined) throw new Error("useOnboardingData must be used inside OnboardingDataProvider");
  return v;
}

/** Group 1: issuers, open applications, platform roles and onboarding settings (spec 6.7), anchored at #onboarding. */
export function OnboardingGroup() {
  const data = useOnboardingData();

  // /admin#onboarding deep links (Journey next actions): the section renders after the console loads.
  useEffect(() => {
    if (typeof window === "undefined" || window.location.hash !== "#onboarding") return;
    const id = window.setTimeout(() => document.getElementById("onboarding")?.scrollIntoView({ block: "start" }), 300);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <AdminGroup
      id="onboarding"
      title="Onboarding & issuers"
      description="Issuer approvals, open work orders, platform roles and limits. All dates are chain time."
    >
      {data ? (
        <>
          {data.applicationsError && <Warn tone="bad">Could not read applications: {data.applicationsError.message.split("\n")[0]}</Warn>}
          <IssuersCard base={data.base} />
          <OpenApplicationsCard base={data.base} applications={data.applications} ctxById={data.ctxById} />
          <RolesCard applications={data.applications} ctxById={data.ctxById} />
          <SettingsCard base={data.base} config={data.config} />
        </>
      ) : (
        <NotDeployedNotice />
      )}
    </AdminGroup>
  );
}

/** Servicing of tokenized work orders; rendered inside the "Assets & servicing" group. Nothing when not deployed. */
export function OnboardedServicing() {
  const data = useOnboardingData();
  if (!data) return null;
  return <ServicingCard base={data.base} applications={data.applications} ctxById={data.ctxById} />;
}
