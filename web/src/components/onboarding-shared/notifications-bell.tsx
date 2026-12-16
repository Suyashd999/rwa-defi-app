"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Popover } from "@base-ui/react/popover";
import { Bell } from "lucide-react";
import { useAccount } from "wagmi";

import { Button } from "@/components/ui/button";
import { useOnboardingAddresses } from "@/hooks/use-onboarding";
import { useNotifications } from "@/hooks/use-onboarding-events";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const noopSubscribe = () => () => {};
const useMounted = () => useSyncExternalStore(noopSubscribe, () => true, () => false);

function BellInner() {
  const { items, unreadCount, markAllRead, isLoading } = useNotifications();
  const actions = items.filter((i) => i.actionNeeded && i.blockNumber === 0n);
  const events = items.filter((i) => !(i.actionNeeded && i.blockNumber === 0n));
  const label = unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications";

  return (
    <Popover.Root>
      <Popover.Trigger
        render={<Button variant="ghost" size="icon" aria-label={label} className="relative" />}
        data-testid="notifications-bell"
      >
        <Bell />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-xs leading-none font-semibold text-primary-foreground" data-testid="notifications-unread">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} className="z-50">
          <Popover.Popup className="w-80 max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-3 text-sm text-popover-foreground shadow-lg outline-none">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold">Notifications</span>
              <Button size="xs" variant="ghost" onClick={markAllRead} disabled={unreadCount === 0}>
                Mark all read
              </Button>
            </div>
            <div className="max-h-96 overflow-y-auto">
              {isLoading && <p className="py-4 text-center text-xs text-muted-foreground">Loading…</p>}
              {!isLoading && items.length === 0 && <p className="py-4 text-center text-xs text-muted-foreground">Nothing yet.</p>}
              {actions.length > 0 && (
                <>
                  <p className="mt-1 mb-1 text-xs font-medium text-caution">Action needed</p>
                  <ul className="grid gap-1">
                    {actions.map((n) => (
                      <li key={n.key}>
                        <Link href={n.href} className="block rounded-md px-2 py-1.5 hover:bg-muted">{n.label}</Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {events.length > 0 && (
                <ul className="mt-2 grid gap-1">
                  {events.map((n) => (
                    <li key={n.key}>
                      <Link href={n.href} className={cn("block rounded-md px-2 py-1.5 hover:bg-muted", n.unread && "bg-primary/5")}>
                        <span className="flex items-start gap-2">
                          {n.unread && <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-label="unread" />}
                          <span>
                            {n.label}
                            {n.timestamp !== undefined && (
                              <span className="block text-xs text-muted-foreground">{formatDate(n.timestamp, { time: true })} (chain time)</span>
                            )}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Header bell (connected wallets on a network with AssetOnboarding only). */
export function NotificationsBell() {
  const mounted = useMounted();
  const { isConnected } = useAccount();
  const { isDeployed } = useOnboardingAddresses();
  if (!mounted || !isConnected || !isDeployed) return null;
  return <BellInner />;
}
