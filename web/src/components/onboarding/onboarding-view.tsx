"use client";

import { Checklist } from "@/components/onboarding/checklist";
import { FaucetCard } from "@/components/onboarding/faucet-card";
import { KycStatusCard } from "@/components/onboarding/kyc-status-card";
import { PageHeader, PageShell } from "@/components/app/page-header";
import { ConnectGate } from "@/components/connect-gate";
import { useAccountData } from "@/hooks/use-account-data";

export function OnboardingView() {
  const account = useAccountData();
  const { address, isConnected, kyc, usdc, isLoading } = account;

  return (
    <PageShell>
      <PageHeader
        title="Onboarding"
        description="Verify your wallet and take test USDC, then trade tokenized real-world assets."
      />

      {/* Checklist first in the DOM so the next step is on the first screen at every width. */}
      <div className="grid items-start gap-3 sm:gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <Checklist connected={isConnected} verified={kyc?.isVerified === true} hasUsdc={usdc.balance > 0n} />
        </div>
        <div className="flex min-w-0 flex-col gap-3 sm:gap-6 lg:col-span-7">
          <ConnectGate message="Connect your wallet to verify your identity and get test USDC.">
            {address && <KycStatusCard address={address} kyc={kyc} isLoading={isLoading} />}
            <FaucetCard balance={usdc.balance} isLoading={isLoading} />
          </ConnectGate>
        </div>
      </div>
    </PageShell>
  );
}
