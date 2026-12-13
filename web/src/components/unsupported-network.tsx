"use client";

import { TriangleAlert } from "lucide-react";
import { useAccount, useSwitchChain } from "wagmi";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getDeployment } from "@/config/contracts";
import { useDeployment } from "@/hooks/use-deployment";

/** Notice shown when the active chain has no deployment. Offers switch buttons for deployed chains. */
export function UnsupportedNetwork({ className }: { className?: string }) {
  const { chainId } = useDeployment();
  const { isConnected } = useAccount();
  const { chains, switchChain, isPending } = useSwitchChain();
  const options = chains.filter((c) => getDeployment(c.id) !== undefined);

  return (
    <Alert variant="destructive" className={className}>
      <TriangleAlert />
      <AlertTitle>Unsupported network</AlertTitle>
      <AlertDescription>
        <p>
          The contracts are not deployed on chain {chainId}.
          {options.length === 0 ? " No deployments are configured yet." : " Switch to a supported network:"}
        </p>
        {isConnected && options.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {options.map((c) => (
              <Button
                key={c.id}
                size="sm"
                variant="outline"
                disabled={isPending}
                onClick={() => switchChain({ chainId: c.id })}
              >
                {c.name}
              </Button>
            ))}
          </div>
        )}
      </AlertDescription>
    </Alert>
  );
}
