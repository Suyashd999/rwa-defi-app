import { ConnectButton } from "@rainbow-me/rainbowkit";

import { MobileNavSheet } from "@/components/app/mobile-nav-sheet";
import { KycBadge } from "@/components/kyc-badge";
import { Nav } from "@/components/nav";

/**
 * Fixed, opaque, 1px hairline from first paint, identical at every scroll depth (no blur, no transparency).
 * Inner box is the page container, so header, page and footer end on the same two lines.
 * From 1024 everything is inline; below, wordmark + compact wallet button + menu button (sheet).
 */
export function SiteHeader() {
  return (
    <header className="fixed inset-x-0 top-0 z-40 h-(--app-nav) border-b border-border bg-background">
      <a className="skip-link" href="#top">
        Skip to content
      </a>
      <div className="app-container flex h-full items-center gap-8">
        {/* plain <a>: "/" is the landing page, a separate root layout, so this must be a hard navigation */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          href="/"
          className="inline-flex min-h-11 items-center font-heading text-xl font-medium tracking-[-0.02em] text-foreground"
        >
          RWA Vault
        </a>
        <Nav />
        <div className="ml-auto flex items-center gap-3">
          <div className="hidden empty:hidden lg:block">
            <KycBadge />
          </div>
          {/* .app-wallet lifts RainbowKit's chain / account / connect buttons to the 44px tap target */}
          <div className="app-wallet">
            <ConnectButton
              chainStatus="icon"
              showBalance={false}
              accountStatus={{ smallScreen: "avatar", largeScreen: "address" }}
            />
          </div>
          <MobileNavSheet />
        </div>
      </div>
    </header>
  );
}
