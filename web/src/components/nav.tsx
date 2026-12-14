"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { useAccount } from "wagmi";

import { useOnboardingRoles } from "@/hooks/use-onboarding";
import { useRoles } from "@/hooks/use-roles";
import { cn } from "@/lib/utils";

/** All primary tabs in display order (spec 6.2). Visibility is decided per wallet in `Nav`. */
export const NAV_ITEMS = [
  { href: "/portfolio", label: "Portfolio" },
  { href: "/onboarding", label: "Onboarding" },
  { href: "/market", label: "Market" },
  { href: "/vault", label: "Vault" },
  { href: "/issuer", label: "Issuer" },
  { href: "/review", label: "Review" },
  { href: "/debtor", label: "Debtor" },
  { href: "/journey", label: "Journey" },
  { href: "/admin", label: "Admin" },
] as const;

type Href = (typeof NAV_ITEMS)[number]["href"];

const PUBLIC: readonly Href[] = ["/portfolio", "/onboarding", "/market", "/vault"];

const noopSubscribe = () => () => {};

/** false during SSR/hydration, true afterwards (avoids a hydration mismatch for wallet-dependent UI). */
function useMounted(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

export type NavVisibility = {
  mounted: boolean; isConnected: boolean; isAnyAdmin: boolean; onboardingDeployed: boolean;
  isOnboardingAdmin: boolean; isValidator: boolean; issuerStatus: string; debtorApplicationCount: number;
};

/** Pure visibility rule (spec 6.2): disconnected wallets see only the original public four tabs. */
export function isNavItemVisible(href: Href, v: NavVisibility): boolean {
  if (PUBLIC.includes(href)) return true;
  if (!v.mounted || !v.isConnected) return false;
  switch (href) {
    case "/issuer": return v.onboardingDeployed && v.issuerStatus !== "None";
    case "/review": return v.onboardingDeployed && (v.isValidator || v.isOnboardingAdmin);
    case "/debtor": return v.onboardingDeployed && v.debtorApplicationCount > 0;
    case "/journey": return true;
    case "/admin": return v.isAnyAdmin || v.isOnboardingAdmin;
    default: return false;
  }
}

export function Nav() {
  const pathname = usePathname();
  const mounted = useMounted();
  const { isConnected } = useAccount();
  const { isAnyAdmin } = useRoles();
  const ob = useOnboardingRoles();
  const v: NavVisibility = {
    mounted, isConnected, isAnyAdmin, onboardingDeployed: ob.isDeployed, isOnboardingAdmin: ob.isOnboardingAdmin,
    isValidator: ob.isValidator, issuerStatus: ob.issuerStatus, debtorApplicationCount: ob.debtorApplicationCount,
  };
  const items = NAV_ITEMS.filter((i) => isNavItemVisible(i.href, v));
  return (
    <nav aria-label="Primary" className="flex min-w-0 max-w-full items-center gap-1 overflow-x-auto">
      {items.map(({ href, label }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors",
              active
                ? "bg-emerald-500/10 text-emerald-400"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
