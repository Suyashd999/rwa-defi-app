import { Badge } from "@/components/ui/badge";
import { STATUS_LABELS } from "@/lib/assets";

const VARIANTS = [
  "success", // Active
  "warning", // Grace
  "danger", // Defaulted
  "info", // Settled
] as const;

/** RWAAssetToken.Status -> state badge (Active / Grace / Defaulted / Settled). */
export function AssetStatusBadge({ status, className }: { status: number; className?: string }) {
  const i = status >= 0 && status <= 3 ? status : 0;
  return (
    <Badge variant={VARIANTS[i]} className={className}>
      {STATUS_LABELS[i]}
    </Badge>
  );
}
