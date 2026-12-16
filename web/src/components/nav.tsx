"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MenuIcon, XIcon } from "lucide-react";
import { useAccount } from "wagmi";

import { Button } from "@/components/ui/button";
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

  // Mobile menu: remember which pathname it was opened on, so navigating (link click, back button) closes it
  // without an effect.
  const [openPath, setOpenPath] = useState<string | null>(null);
  const open = openPath === pathname;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpenPath(null);
      buttonRef.current?.focus();
    };
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || buttonRef.current?.contains(t)) return;
      setOpenPath(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <>
      {/* Below md the tabs live behind this button; at md+ it is not rendered visually. order-last = far right of the bar. */}
      <Button
        ref={buttonRef}
        type="button"
        variant="ghost"
        size="icon"
        className="order-last md:hidden"
        aria-label="Menu"
        aria-expanded={open}
        aria-controls="primary-nav-panel"
        onClick={() => setOpenPath(open ? null : pathname)}
      >
        {open ? <XIcon /> : <MenuIcon />}
      </Button>
      {/* One <nav aria-label="Primary"> only: a horizontal tab row at md+, a dropdown panel under the bar below md. */}
      <div
        ref={panelRef}
        id="primary-nav-panel"
        className={cn(
          "absolute inset-x-0 top-full z-40 border-b border-border bg-card p-2 shadow-lg",
          "md:static md:z-auto md:block md:h-full md:min-w-0 xl:min-w-max xl:shrink-0 md:border-0 md:bg-transparent md:p-0 md:shadow-none",
          open ? "block" : "hidden",
        )}
      >
        <nav
          aria-label="Primary"
          className="flex flex-col gap-0.5 md:h-full md:flex-row md:items-stretch md:gap-0 md:overflow-x-auto md:[scrollbar-width:none]"
        >
          {items.map(({ href, label }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                onClick={() => setOpenPath(null)}
                className={cn(
                  "group/tab relative flex items-center rounded-lg text-sm font-medium whitespace-nowrap transition-colors duration-150 outline-none",
                  "focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset",
                  "h-10 px-3 md:h-full md:rounded-none md:px-1",
                  "md:after:absolute md:after:inset-x-1 md:after:bottom-0 md:after:h-0.5 md:after:rounded-full",
                  active
                    ? "bg-muted text-foreground md:bg-transparent md:after:bg-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground md:hover:bg-transparent",
                )}
              >
                <span
                  className={cn(
                    "md:rounded-md md:px-2.5 md:py-1.5 md:transition-colors md:duration-150",
                    !active && "md:group-hover/tab:bg-muted",
                  )}
                >
                  {label}
                </span>
              </Link>
            );
          })}
        </nav>
      </div>
    </>
  );
}
