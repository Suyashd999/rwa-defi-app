"use client";

import { useAccount } from "wagmi";

/** One quiet row on the page ground: wordmark, connected network, link to the overview. No columns, no dark band. */
export function AppFooter() {
  const { chain, isConnected } = useAccount();
  return (
    <footer className="border-t border-border">
      <div className="app-container grid gap-x-6 gap-y-2 py-6 text-sm text-foreground-soft md:grid-cols-[1fr_1fr_1fr] md:items-center">
        <span className="font-heading text-base font-medium text-foreground">RWA Vault</span>
        <span className="md:text-center">
          {isConnected && chain
            ? `Network: ${chain.name}${chain.id === 31337 ? " (local)" : ""}`
            : "Wallet: not connected"}
        </span>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 md:justify-end">
          <span className="text-xs text-muted-foreground">Testnet software. Not audited.</span>
          {/* hard navigation: "/" is the landing page, a separate root layout */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" className="inline-flex min-h-11 w-fit items-center">
            <span className="link">Overview</span>
          </a>
        </div>
      </div>
    </footer>
  );
}
