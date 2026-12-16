import Link from "next/link";

import { ConnectGate } from "@/components/connect-gate";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PortfolioView } from "@/components/portfolio/portfolio-view";

export const metadata = { title: "Portfolio · RWA Vault" };

export default function PortfolioPage() {
  return (
    <section className="space-y-8">
      <PageHeader
        title="Portfolio"
        description="Your holdings, loans, dividends and lending position in one place."
        actions={
          <Link href="/market" className={cn(buttonVariants({ variant: "outline" }))}>
            Browse market
          </Link>
        }
      />
      <ConnectGate message="Connect your wallet to see your holdings, loans and dividends.">
        <PortfolioView />
      </ConnectGate>
    </section>
  );
}
