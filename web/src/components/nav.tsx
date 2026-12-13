"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

import { useRoles } from "@/hooks/use-roles";
import { cn } from "@/lib/utils";

export const NAV_ITEMS = [
  { href: "/portfolio", label: "Portfolio" },
  { href: "/onboarding", label: "Onboarding" },
  { href: "/market", label: "Market" },
  { href: "/vault", label: "Vault" },
  { href: "/admin", label: "Admin" },
] as const;

const noopSubscribe = () => () => {};

/** false during SSR/hydration, true afterwards (avoids a hydration mismatch for wallet-dependent UI). */
function useMounted(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

export function Nav() {
  const pathname = usePathname();
  const mounted = useMounted();
  const { isAnyAdmin } = useRoles();
  const items = NAV_ITEMS.filter((i) => i.href !== "/admin" || (mounted && isAnyAdmin));
  return (
    <nav aria-label="Primary" className="flex items-center gap-1 overflow-x-auto">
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
