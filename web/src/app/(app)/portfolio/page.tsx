import { PageHeader, PageShell } from "@/components/app/page-header";
import { ConnectGate } from "@/components/connect-gate";
import { PortfolioView } from "@/components/portfolio/portfolio-view";

export const metadata = { title: "Portfolio · RWA Vault" };

export default function PortfolioPage() {
  return (
    <PageShell>
      <PageHeader
        title="Portfolio"
        description="Holdings, loans, dividends and your lending position, valued at on-chain fair value."
      />
      <ConnectGate message="Connect your wallet to see your holdings, loans and dividends.">
        <PortfolioView />
      </ConnectGate>
    </PageShell>
  );
}
