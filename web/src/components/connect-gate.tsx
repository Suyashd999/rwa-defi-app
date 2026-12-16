"use client";

import type { ReactNode } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { WalletIcon } from "lucide-react";
import { useAccount } from "wagmi";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { UnsupportedNetwork } from "@/components/unsupported-network";
import { useDeployment } from "@/hooks/use-deployment";

export type ConnectGateProps = {
  children: ReactNode;
  /** shown above the connect button */
  message?: string;
  /** also block (with a notice) when the connected chain has no deployment. Default true. */
  requireSupportedNetwork?: boolean;
};

/** Renders children only for a connected wallet on a supported network; otherwise a connect / switch prompt. */
export function ConnectGate({
  children,
  message = "Connect your wallet to continue.",
  requireSupportedNetwork = true,
}: ConnectGateProps) {
  const { isConnected, isConnecting, isReconnecting } = useAccount();
  const { isSupported } = useDeployment();

  if (isConnecting || isReconnecting) return <Skeleton className="h-40 w-full" />;

  if (!isConnected) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-4 py-8 text-center">
          <span className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground" aria-hidden>
            <WalletIcon className="size-5" />
          </span>
          <p className="max-w-sm text-sm text-pretty text-foreground">{message}</p>
          <ConnectButton />
        </CardContent>
      </Card>
    );
  }

  if (requireSupportedNetwork && !isSupported) return <UnsupportedNetwork />;

  return <>{children}</>;
}
