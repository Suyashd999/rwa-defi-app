"use client";

import type { Address } from "viem";

import { Badge } from "@/components/ui/badge";
import { useKycSource } from "@/hooks/use-onboarding";
import { shortAddr } from "@/lib/format";

/** Who set the latest KYC status of `address` (spec 2.2 control 2): self-attested (amber) vs KYC admin. */
export function KycSourceBadge({ address }: { address: Address | null | undefined }) {
  const { source, setBy, isLoading } = useKycSource(address ?? undefined);
  if (!address) return null;
  if (isLoading || !source) return <Badge variant="outline" className="font-normal">Checking KYC source…</Badge>;
  switch (source) {
    case "self":
      return <Badge data-testid="kyc-source" className="bg-amber-500/15 text-amber-400">Self-attested (testnet): identity not independently verified</Badge>;
    case "admin":
      return <Badge data-testid="kyc-source" className="bg-emerald-500/15 text-emerald-400">Set by KYC admin {shortAddr(setBy)}</Badge>;
    case "system":
      return <Badge data-testid="kyc-source" className="bg-sky-500/15 text-sky-300">System address</Badge>;
    default:
      return <Badge data-testid="kyc-source" variant="destructive">No KYC record</Badge>;
  }
}
