"use client";

import { Checklist, MarketStep, stepStates } from "@/components/onboarding/checklist";
import { FaucetCard } from "@/components/onboarding/faucet-card";
import { KycStatusCard } from "@/components/onboarding/kyc-status-card";
import { ConnectGate } from "@/components/connect-gate";
import { PageHeader } from "@/components/page-header";
import { useAccountData } from "@/hooks/use-account-data";

export function OnboardingView() {
  const account = useAccountData();
  const { address, kyc, usdc, isLoading } = account;
  const states = stepStates({ hasUsdc: usdc.balance > 0n, verified: kyc?.isVerified === true });

  return (
    <div className="space-y-8">
      <PageHeader
        title="Onboarding"
        description="Verify your wallet and get test USDC to trade tokenized real-world assets."
      />

      <div className="max-w-3xl">
        <ConnectGate message="Connect your wallet to verify your identity and get test USDC.">
          <Checklist
            steps={[
              {
                id: "usdc",
                title: "Get test USDC",
                state: states.usdc,
                children: <FaucetCard balance={usdc.balance} isLoading={isLoading} state={states.usdc} />,
              },
              {
                id: "kyc",
                title: "Verify identity",
                state: states.kyc,
                children: address ? (
                  <KycStatusCard address={address} kyc={kyc} isLoading={isLoading} state={states.kyc} />
                ) : null,
              },
              { id: "market", title: "Go to the Market", state: states.market, children: <MarketStep state={states.market} /> },
            ]}
          />
        </ConnectGate>
      </div>
    </div>
  );
}
