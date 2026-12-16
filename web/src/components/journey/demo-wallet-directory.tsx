"use client";

import { useAccount } from "wagmi";

import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AddressLabel } from "@/components/onboarding-shared";
import { useDeployment } from "@/hooks/use-deployment";
import { DEMO_WALLETS } from "@/lib/demo-wallets";

/** Local demo personas (31337 only): which MetaMask account plays which role. Public anvil test addresses. */
export function DemoWalletDirectory() {
  const { chainId } = useDeployment();
  const { address } = useAccount();
  if (chainId !== 31337) return null;
  return (
    <section data-testid="demo-wallets" aria-labelledby="demo-wallets-title" className="space-y-3">
      <h2 id="demo-wallets-title" className="sr-only">Demo wallets</h2>
      <p className="max-w-[70ch] text-[13px] leading-[18px] text-muted-foreground">
        Local anvil accounts 0-5. Switch MetaMask to an account to act as that participant.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-16 text-right">Acct</TableHead>
            <TableHead>Persona</TableHead>
            <TableHead>Address</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {DEMO_WALLETS.map((w) => {
            const you = !!address && address.toLowerCase() === w.address.toLowerCase();
            return (
              <TableRow key={w.address} data-state={you ? "selected" : undefined}>
                <TableCell className="text-right tabular-nums">{w.index}</TableCell>
                <TableCell className="font-medium whitespace-normal">
                  {w.persona}
                  {you && <Badge variant="positive" className="ml-2">You</Badge>}
                </TableCell>
                <TableCell>
                  <AddressLabel address={w.address} showPersona={false} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </section>
  );
}
