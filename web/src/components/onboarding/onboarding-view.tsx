"use client";

import { Checklist } from "@/components/onboarding/checklist";
import { FaucetCard } from "@/components/onboarding/faucet-card";
import { KycStatusCard } from "@/components/onboarding/kyc-status-card";
import { ConnectGate } from "@/components/connect-gate";
import { useAccountData } from "@/hooks/use-account-data";

export function OnboardingView() {
  const account = useAccountData();
  const { address, isConnected, kyc, usdc, isLoading } = account;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Onboarding</h1>
        <p className="text-sm text-muted-foreground">
          Verify your wallet and get test USDC to trade tokenized real-world assets.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Checklist connected={isConnected} verified={kyc?.isVerified === true} hasUsdc={usdc.balance > 0n} />
        <div className="space-y-6">
          <ConnectGate message="Connect your wallet to verify your identity and get test USDC.">
            {address && <KycStatusCard address={address} kyc={kyc} isLoading={isLoading} />}
            <FaucetCard balance={usdc.balance} isLoading={isLoading} />
          </ConnectGate>
        </div>
      </div>
    </div>
  );
}
