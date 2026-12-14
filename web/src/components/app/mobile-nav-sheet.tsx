"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { KycBadge } from "@/components/kyc-badge";
import { isActivePath, useNavItems } from "@/components/nav";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Below 1024 the header shows the wordmark, the compact wallet button and this 44x44 menu button (`aria-expanded`,
 * tonal secondary). It opens a full-screen sheet: KYC badge on top, 56px rows at 20px, closes on any tap and on Esc,
 * focus trapped. The sheet is unmounted when closed, so `<nav aria-label="Primary">` is unique in the a11y tree.
 */
export function MobileNavSheet() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const items = useNavItems();

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger
        render={<Button variant="secondary" size="icon" className="lg:hidden" aria-label="Menu" />}
      >
        <Menu aria-hidden />
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Popup
          data-slot="mobile-nav-sheet"
          aria-label="Menu"
          className="fixed inset-0 z-50 flex flex-col bg-background outline-none lg:hidden"
        >
          <div className="app-container flex h-(--app-nav) shrink-0 items-center justify-between border-b border-border">
            <DialogPrimitive.Title className="type-h3">RWA Vault</DialogPrimitive.Title>
            <DialogPrimitive.Close render={<Button variant="secondary" size="icon" aria-label="Close menu" />}>
              <X aria-hidden />
            </DialogPrimitive.Close>
          </div>
          <div className="app-container flex flex-1 flex-col gap-4 overflow-y-auto py-4">
            <div className="empty:hidden">
              <KycBadge />
            </div>
            <nav aria-label="Primary" className="flex flex-col" onClick={() => setOpen(false)}>
              {items.map(({ href, label }) => {
                const active = isActivePath(pathname, href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex h-14 items-center justify-between border-b border-border text-xl font-medium",
                      active ? "text-foreground" : "text-foreground-soft",
                    )}
                  >
                    {label}
                    {active && <span aria-hidden className="h-0.5 w-6 bg-foreground" />}
                  </Link>
                );
              })}
            </nav>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
