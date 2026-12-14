"use client";

import { useAccount } from "wagmi";

import { Badge } from "@/components/ui/badge";
import { useDeployment } from "@/hooks/use-deployment";
import { useKyc } from "@/hooks/use-account-data";
import { formatDate } from "@/lib/format";

/** Header badge: "KYC verified · expires <date>" (success) / "System" (info) / "Not verified" or "KYC expired" (danger). Hidden when disconnected. */
export function KycBadge() {
  const { isConnected } = useAccount();
  const { isSupported } = useDeployment();
  const { kyc } = useKyc();

  if (!isConnected || !isSupported || !kyc) return null;

  if (kyc.isSystem) {
    return <Badge variant="info">System</Badge>;
  }
  if (kyc.isVerified) {
    return <Badge variant="success">KYC verified · expires {formatDate(kyc.expiresAt)}</Badge>;
  }
  return <Badge variant="danger">{kyc.isExpired ? "KYC expired" : "Not verified"}</Badge>;
}
