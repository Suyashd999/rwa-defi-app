"use client";

import { useAccount, useSwitchChain } from "wagmi";

import { Notice } from "@/components/app/notice";
import { Button } from "@/components/ui/button";
import { getDeployment } from "@/config/contracts";
import { useDeployment } from "@/hooks/use-deployment";

/** Warning notice shown when the active chain has no deployment. Offers switch buttons for deployed chains. */
export function UnsupportedNetwork({ className }: { className?: string }) {
  const { chainId } = useDeployment();
  const { isConnected } = useAccount();
  const { chains, switchChain, isPending } = useSwitchChain();
  const options = chains.filter((c) => getDeployment(c.id) !== undefined);

  return (
    <Notice
      tone="warning"
      title="Unsupported network"
      className={className}
      action={
        isConnected && options.length > 0
          ? options.map((c) => (
              <Button
                key={c.id}
                size="sm"
                variant="secondary"
                disabled={isPending}
                onClick={() => switchChain({ chainId: c.id })}
              >
                {c.name}
              </Button>
            ))
          : undefined
      }
    >
      The contracts are not deployed on chain {chainId}.
      {options.length === 0 ? " No deployments are configured yet." : " Switch to a supported network:"}
    </Notice>
  );
}
