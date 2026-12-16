"use client";

import { useState, useSyncExternalStore } from "react";
import { Menu } from "@base-ui/react/menu";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { CheckIcon, ChevronDownIcon, CopyIcon, LogOutIcon, PlusIcon, WalletIcon } from "lucide-react";
import { toast } from "sonner";
import { useAccount, useDisconnect } from "wagmi";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  getPermittedAccounts,
  refreshPermittedAccounts,
  requestMoreAccounts,
  selectAccount,
  subscribePermittedAccounts,
} from "@/config/active-account";
import { useDeployment } from "@/hooks/use-deployment";
import { sortAccountsStable } from "@/lib/account-order";
import { DEMO_WALLETS, personaOf } from "@/lib/demo-wallets";
import { cn } from "@/lib/utils";

const USER_REJECTED = 4001;

/** "0xD4…A471": two hex characters after the prefix, last four. Matches what the wallet button has always shown. */
const shortAccount = (addr: string): string => `${addr.slice(0, 4)}…${addr.slice(-4)}`;

const itemClass =
  "flex w-full cursor-default items-center gap-3 rounded-md px-2 py-2 text-sm outline-none select-none data-highlighted:bg-muted focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset data-disabled:pointer-events-none data-disabled:text-muted-foreground";

/**
 * The header's single wallet control (RainbowKit's `ConnectButton.Custom`, so its connect and network dialogs stay).
 * Disconnected: "Connect Wallet". Wrong network: "Wrong network". Connected: a chain icon (lg+) and ONE account
 * button, "<wallet name> 0xD4…A471", that expands our account menu: switch between the accounts the wallet has already
 * permitted to this site, add accounts, copy the address, disconnect. Every transaction is still confirmed in the
 * wallet. The name shows at xl+ (truncated, full text in the tooltip); the short address shows from sm up and is the
 * only text at lg, so a 390px bar never overflows (an icon with sr-only text below sm).
 */
export function AccountMenu() {
  return (
    <ConnectButton.Custom>
      {({ account, chain, openConnectModal, openChainModal, mounted, authenticationStatus }) => {
        const ready = mounted && authenticationStatus !== "loading";
        const connected = ready && !!account && !!chain && (!authenticationStatus || authenticationStatus === "authenticated");
        return (
          <div
            className="flex min-w-0 items-center gap-2 max-sm:gap-1.5"
            {...(!ready && { "aria-hidden": true, className: "pointer-events-none flex select-none items-center opacity-0" })}
          >
            {!connected ? (
              <Button data-testid="rk-connect-button" onClick={openConnectModal}>
                Connect Wallet
              </Button>
            ) : chain.unsupported ? (
              <Button data-testid="rk-wrong-network-button" variant="destructive" onClick={openChainModal}>
                Wrong network
              </Button>
            ) : (
              <>
                <button
                  type="button"
                  data-testid="rk-chain-button"
                  onClick={openChainModal}
                  aria-label={`Network: ${chain.name ?? "unknown"}. Switch network`}
                  title={chain.name}
                  className={cn(buttonVariants({ variant: "outline", size: "icon" }), "max-lg:hidden")}
                >
                  {chain.hasIcon && chain.iconUrl ? (
                    <span
                      aria-hidden
                      className="size-5 rounded-full bg-cover bg-center"
                      style={{ backgroundColor: chain.iconBackground, backgroundImage: `url(${chain.iconUrl})` }}
                    />
                  ) : (
                    <span aria-hidden className="size-2 rounded-full bg-muted-foreground" />
                  )}
                </button>
                <AccountMenuButton />
              </>
            )}
          </div>
        );
      }}
    </ConnectButton.Custom>
  );
}

function AccountMenuButton() {
  const { address, isConnected, connector } = useAccount();
  const { disconnect } = useDisconnect();
  const { chainId } = useDeployment();
  const permitted = useSyncExternalStore(
    subscribePermittedAccounts,
    () => getPermittedAccounts(connector?.uid),
    () => getPermittedAccounts(undefined),
  );
  const [adding, setAdding] = useState(false);

  if (!isConnected || !address) return null;

  // The active account is always listed, even before the wallet's permitted list has been read.
  const known = permitted.some((a) => a.toLowerCase() === address.toLowerCase()) ? [...permitted] : [address, ...permitted];
  const rankOf = (a: string) => (chainId === 31337 ? DEMO_WALLETS.find((w) => w.address.toLowerCase() === a.toLowerCase())?.index : undefined);
  const rows = sortAccountsStable(known, rankOf).map((value, index) => ({
    address: value,
    name: personaOf(value, chainId) ?? `Account ${index + 1}`,
  }));
  const active = rows.find((r) => r.address.toLowerCase() === address.toLowerCase()) ?? rows[0]!;
  const activeShort = shortAccount(active.address);

  async function pick(next: string) {
    if (next.toLowerCase() === address?.toLowerCase()) return;
    try {
      await selectAccount(next);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not switch account");
    }
  }

  async function addAccounts() {
    setAdding(true);
    try {
      await requestMoreAccounts();
    } catch (error) {
      if ((error as { code?: number }).code === USER_REJECTED) return; // user closed the wallet prompt
      toast.error("Could not open your wallet's account selector. Check the wallet and try again.");
    } finally {
      setAdding(false);
    }
  }

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(active.address);
      toast.success("Address copied");
    } catch {
      toast.error("Could not copy the address. Copy it from your wallet instead.");
    }
  }

  return (
    <Menu.Root
      onOpenChange={(open) => {
        if (!open) return;
        refreshPermittedAccounts().catch(() => {
          // The list stays as last read; the menu still works with it.
          toast.error("Could not refresh accounts from your wallet");
        });
      }}
    >
      <Menu.Trigger
        data-testid="rk-account-button"
        aria-label={`Account menu. Acting as ${active.name}, ${activeShort}`}
        className={cn(
          buttonVariants({ variant: "outline" }),
          "min-w-0 shrink gap-2 px-2.5 max-sm:size-9 max-sm:justify-center max-sm:px-0",
        )}
      >
        <WalletIcon className="size-4 text-muted-foreground" aria-hidden />
        <span
          title={active.name}
          className="hidden min-w-0 max-w-[10rem] truncate whitespace-nowrap xl:inline xl:max-w-[12rem]"
        >
          {active.name}
        </span>
        <span title={active.address} className="font-mono text-[13px] whitespace-nowrap max-sm:sr-only xl:text-muted-foreground">
          {activeShort}
        </span>
        <ChevronDownIcon className="size-4 text-muted-foreground max-sm:hidden" aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="bottom" align="end" sideOffset={6} className="isolate z-50">
          <Menu.Popup className="max-h-(--available-height) w-80 max-w-[calc(100vw-2rem)] origin-(--transform-origin) overflow-y-auto rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-lg outline-none">
            <div className="flex items-center gap-3 px-2 py-2">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium" title={active.name}>
                  {active.name}
                </span>
                <span className="font-mono text-xs text-muted-foreground" title={active.address}>
                  {activeShort}
                </span>
              </span>
              <Menu.Item
                aria-label="Copy address"
                title="Copy address"
                className={cn(buttonVariants({ variant: "outline", size: "sm" }), "data-highlighted:bg-muted")}
                onClick={() => void copyAddress()}
              >
                <CopyIcon aria-hidden />
                Copy
              </Menu.Item>
            </div>
            <Menu.Separator className="my-1 h-px bg-border" />
            <Menu.Group>
              <Menu.GroupLabel className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                Accounts in your wallet
              </Menu.GroupLabel>
              <Menu.RadioGroup value={active.address} onValueChange={(next: string) => void pick(next)}>
                {rows.map((row) => (
                  <Menu.RadioItem key={row.address} value={row.address} label={row.name} closeOnClick className={itemClass}>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">{row.name}</span>
                      <span className="font-mono text-xs text-muted-foreground" title={row.address}>
                        {shortAccount(row.address)}
                      </span>
                    </span>
                    <Menu.RadioItemIndicator className="flex size-4 shrink-0 items-center justify-center text-primary">
                      <CheckIcon className="size-4" aria-hidden />
                    </Menu.RadioItemIndicator>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Group>
            <Menu.Item className={itemClass} disabled={adding} onClick={() => void addAccounts()}>
              <PlusIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              Add accounts…
            </Menu.Item>
            <Menu.Separator className="my-1 h-px bg-border" />
            <Menu.Item className={itemClass} onClick={() => disconnect()}>
              <LogOutIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              Disconnect
            </Menu.Item>
            <p className="px-2 pt-1 pb-2 text-[13px] leading-[18px] text-muted-foreground">
              The app acts as the account you pick here. Switching inside MetaMask also switches the app. MetaMask still asks you to confirm each transaction.
            </p>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
      <span role="status" aria-live="polite" className="sr-only">{`Acting as ${active.name}`}</span>
    </Menu.Root>
  );
}
