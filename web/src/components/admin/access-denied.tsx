import Link from "next/link";
import { Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const ROLES: { role: string; where: string; unlocks: string }[] = [
  { role: "OPERATOR_ROLE", where: "RWAAssetToken", unlocks: "Distribute cash flows, enter grace / cure / default, fund settlement, mark settled" },
  { role: "RISK_ADMIN", where: "RiskEngine", unlocks: "Edit risk config (LTV, thresholds, PD, LGD); override the ±20% price guard" },
  { role: "PRICE_FEEDER", where: "RiskEngine", unlocks: "Push the GOLD-1G spot price" },
  { role: "ISSUER_ROLE", where: "RWAAssetToken", unlocks: "Mint new asset tokens up to the supply cap" },
  { role: "KYC_ADMIN", where: "ComplianceRegistry", unlocks: "Verify / revoke KYC for any address" },
  { role: "DEFAULT_ADMIN_ROLE", where: "Registry / Vault / Risk / Tokens", unlocks: "Set system addresses, seed the vault reserve, grant roles" },
  { role: "MockUSDC owner", where: "MockUSDC", unlocks: "Mint test USDC to any address" },
];

/** Shown to connected wallets that hold none of the admin roles. */
export function AccessDenied({ address }: { address?: string }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-3">
          <Lock className="size-5 text-muted-foreground" aria-hidden />
          <CardTitle>Access denied</CardTitle>
        </div>
        <CardDescription>
          The admin console is for operators, risk admins, issuers and compliance officers.
          {address ? (
            <>
              {" "}The connected wallet (<span className="type-mono break-all">{address}</span>) holds none of these roles.
            </>
          ) : (
            ""
          )}{" "}
          Connect a role-holding wallet (in the local demo, the deployer account holds all of them).
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <ul>
          {ROLES.map((r) => (
            <li key={r.role} className="grid gap-1 border-b border-border py-3 last:border-0 sm:grid-cols-3 sm:gap-4">
              <div className="min-w-0">
                <p className="type-mono text-foreground">{r.role}</p>
                <p className="type-label">{r.where}</p>
              </div>
              <p className="text-sm text-foreground-soft sm:col-span-2">{r.unlocks}</p>
            </li>
          ))}
        </ul>
        <div>
          <Button nativeButton={false} render={<Link href="/portfolio" />} variant="secondary">
            Back to Portfolio
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
