import { ConnectGate } from "@/components/connect-gate";
import { PortfolioView } from "@/components/portfolio/portfolio-view";

export const metadata = { title: "Portfolio · RWA Vault" };

export default function PortfolioPage() {
  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Portfolio</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Your holdings, loans, dividends and lending position in one place.
        </p>
      </div>
      <ConnectGate message="Connect your wallet to see your holdings, loans and dividends.">
        <PortfolioView />
      </ConnectGate>
    </section>
  );
}
