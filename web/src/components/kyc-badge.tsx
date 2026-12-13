"use client";

import { useAccount } from "wagmi";

import { Badge } from "@/components/ui/badge";
import { useDeployment } from "@/hooks/use-deployment";
import { useKyc } from "@/hooks/use-account-data";
import { formatDate } from "@/lib/format";

/** Header badge: green "KYC verified · expires <date>" / "System" / red "Not verified". Hidden when disconnected. */
export function KycBadge() {
  const { isConnected } = useAccount();
  const { isSupported } = useDeployment();
  const { kyc } = useKyc();

  if (!isConnected || !isSupported || !kyc) return null;

  if (kyc.isSystem) {
    return <Badge className="bg-sky-500/15 text-sky-300">System</Badge>;
  }
  if (kyc.isVerified) {
    return (
      <Badge className="bg-emerald-500/15 text-emerald-400">
        KYC verified · expires {formatDate(kyc.expiresAt)}
      </Badge>
    );
  }
  return (
    <Badge variant="destructive">{kyc.isExpired ? "KYC expired" : "Not verified"}</Badge>
  );
}
