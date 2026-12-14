"use client";

import { useAccount } from "wagmi";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
    <Card data-testid="demo-wallets">
      <CardHeader>
        <CardTitle>Demo wallet directory</CardTitle>
        <CardDescription>
          Local anvil accounts 0-5. To act as another participant, switch MetaMask to that account; the Acting-as panel and
          next actions follow the connected wallet.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Acct</TableHead>
              <TableHead>Persona</TableHead>
              <TableHead>Address</TableHead>
              <TableHead>How to act</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {DEMO_WALLETS.map((w) => {
              const you = !!address && address.toLowerCase() === w.address.toLowerCase();
              return (
                <TableRow key={w.address} data-state={you ? "selected" : undefined}>
                  <TableCell className="tabular-nums">{w.index}</TableCell>
                  <TableCell className="whitespace-normal">
                    {w.persona}
                    {you && <Badge className="ml-2 bg-emerald-500/15 text-emerald-400">You</Badge>}
                  </TableCell>
                  <TableCell>
                    <AddressLabel address={w.address} showPersona={false} />
                  </TableCell>
                  <TableCell className="text-xs whitespace-normal text-muted-foreground">
                    {you ? "Connected now." : `Switch MetaMask to this account to act as ${w.persona}.`}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
