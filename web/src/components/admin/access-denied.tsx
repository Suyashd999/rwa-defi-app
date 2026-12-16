import { ShieldAlert } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";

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
        <div className="flex items-center gap-2">
          <ShieldAlert className="size-5 text-caution" aria-hidden />
          <h2 className="text-base leading-6 font-semibold">Access denied</h2>
        </div>
        <CardDescription className="max-w-[70ch]">
          The admin console is for operators, risk admins, issuers and compliance officers.
          {address ? (
            <>
              {" "}The connected wallet (<span className="font-mono break-all">{address}</span>) holds none of these roles.
            </>
          ) : (
            ""
          )}{" "}
          Connect a role-holding wallet
          (in the local demo, the deployer account holds all of them).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border text-sm">
          {ROLES.map((r) => (
            <li key={r.role} className="grid gap-1 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[13rem_1fr]">
              <div>
                <p className="font-medium">{r.role}</p>
                <p className="text-[13px] leading-[18px] text-muted-foreground">{r.where}</p>
              </div>
              <p className="text-muted-foreground">{r.unlocks}</p>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
