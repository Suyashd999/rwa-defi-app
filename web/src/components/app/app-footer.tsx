"use client";

import { useAccount } from "wagmi";

/** One quiet row on the page ground: wordmark, connected network, link to the overview. No columns, no dark band. */
export function AppFooter() {
  const { chain, isConnected } = useAccount();
  return (
    <footer className="border-t border-border">
      <div className="app-container flex flex-col gap-3 py-6 text-sm text-foreground-soft md:flex-row md:items-center md:justify-between">
        <span className="font-heading text-base font-medium text-foreground">RWA Vault</span>
        <span className="md:text-center">
          {isConnected && chain
            ? `Network: ${chain.name}${chain.id === 31337 ? " (local)" : ""}`
            : "Wallet: not connected"}
        </span>
        <div className="flex flex-col gap-2 md:items-end">
          {/* hard navigation: "/" is the landing page, a separate root layout */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" className="inline-flex min-h-11 w-fit items-center">
            <span className="link">Overview</span>
          </a>
          <span className="text-xs text-muted-foreground">Testnet software. Not audited.</span>
        </div>
      </div>
    </footer>
  );
}
