"use client";

import { ShieldAlertIcon, ShieldCheckIcon, ShieldIcon } from "lucide-react";
import { useAccount } from "wagmi";

import { Badge } from "@/components/ui/badge";
import { useDeployment } from "@/hooks/use-deployment";
import { useKyc } from "@/hooks/use-account-data";
import { formatDate } from "@/lib/format";

/**
 * Header chip: positive "KYC verified" / info "System" / negative "Not verified" or "KYC expired". The expiry date
 * ("· expires <date>") is not drawn in the bar (the 1280px container cannot fit it next to the 7-tab admin nav); it
 * stays in the tooltip and as sr-only text. Hidden when disconnected. Below xl the label collapses to the status icon
 * (full text stays as sr-only + title) so the bar never overflows; the icon shape differs per state, never colour-only.
 */
export function KycBadge() {
  const { isConnected } = useAccount();
  const { isSupported } = useDeployment();
  const { kyc } = useKyc();

  if (!isConnected || !isSupported || !kyc) return null;

  if (kyc.isSystem) {
    return <KycChip variant="info" text="System" icon={<ShieldIcon aria-hidden />} />;
  }
  if (kyc.isVerified) {
    return (
      <KycChip
        variant="positive"
        text="KYC verified"
        detail={` · expires ${formatDate(kyc.expiresAt)}`}
        icon={<ShieldCheckIcon aria-hidden />}
      />
    );
  }
  return (
    <KycChip
      variant="negative"
      text={kyc.isExpired ? "KYC expired" : "Not verified"}
      icon={<ShieldAlertIcon aria-hidden />}
    />
  );
}

function KycChip({
  variant,
  text,
  detail = "",
  icon,
}: {
  variant: "info" | "positive" | "negative";
  text: string;
  detail?: string;
  icon: React.ReactNode;
}) {
  return (
    <Badge variant={variant} title={`${text}${detail}`} className="shrink-0 max-xl:px-1.5 max-xl:[&>svg]:size-3.5!">
      {icon}
      <span className="max-xl:sr-only">{text}</span>
      {detail ? <span className="sr-only">{detail}</span> : null}
    </Badge>
  );
}
