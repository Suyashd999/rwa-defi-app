"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

import { useRoles } from "@/hooks/use-roles";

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

/** Routes the current wallet may see: Admin only for role holders. Shared by the inline bar and the mobile sheet. */
export function useNavItems() {
  const mounted = useMounted();
  const { isAnyAdmin } = useRoles();
  return NAV_ITEMS.filter((i) => i.href !== "/admin" || (mounted && isAnyAdmin));
}

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Inline primary nav, from 1024. Below that it is display:none and the sheet's nav holds the "Primary" name. */
export function Nav() {
  const pathname = usePathname();
  const items = useNavItems();
  return (
    <nav aria-label="Primary" className="hidden items-center gap-6 lg:flex">
      {items.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={isActivePath(pathname, href) ? "page" : undefined}
          className="nav-word"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
