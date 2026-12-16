import Link from "next/link";

import { VaultIcon } from "lucide-react";

import { AccountMenu } from "@/components/account-menu";
import { KycBadge } from "@/components/kyc-badge";
import { Nav } from "@/components/nav";
import { NotificationsBell } from "@/components/onboarding-shared/notifications-bell";

/** Sticky 56px white bar: wordmark, primary tabs (a menu button below md), bell, KYC chip, one account control (connect / chain / "<name> 0xD4…A471" menu).
 * The tabs never shrink at xl+ (min-w-max); the right-hand group is what yields (the account name truncates). */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-card">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4 sm:px-6 md:gap-5 lg:px-8">
        <Link
          href="/portfolio"
          className="flex shrink-0 items-center gap-2 rounded-md text-[15px] font-semibold tracking-tight text-foreground"
        >
          <span
            className="grid size-6 place-items-center rounded-md bg-primary text-primary-foreground"
            aria-hidden
          >
            <VaultIcon className="size-3.5" />
          </span>
          RWA Vault
        </Link>
        <Nav />
        <div className="ml-auto flex min-w-0 items-center gap-2 max-sm:gap-1.5">
          <NotificationsBell />
          <KycBadge />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}
