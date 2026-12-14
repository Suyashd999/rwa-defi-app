import Link from "next/link";

import { ConnectButton } from "@rainbow-me/rainbowkit";

import { KycBadge } from "@/components/kyc-badge";
import { Nav } from "@/components/nav";
import { NotificationsBell } from "@/components/onboarding-shared/notifications-bell";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href="/portfolio" className="flex items-center gap-2 font-semibold tracking-tight">
          <span className="inline-block size-2.5 rounded-full bg-emerald-400" aria-hidden />
          RWA Vault
        </Link>
        <Nav />
        <div className="ml-auto flex items-center gap-3">
          <NotificationsBell />
          <KycBadge />
          <ConnectButton chainStatus="icon" showBalance={false} accountStatus="address" />
        </div>
      </div>
    </header>
  );
}
