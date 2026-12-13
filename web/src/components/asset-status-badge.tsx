import { Badge } from "@/components/ui/badge";
import { STATUS_LABELS } from "@/lib/assets";
import { cn } from "@/lib/utils";

const STYLES = [
  "bg-emerald-500/15 text-emerald-400", // Active
  "bg-amber-500/15 text-amber-400", // Grace
  "bg-red-500/15 text-red-400", // Defaulted
  "bg-sky-500/15 text-sky-300", // Settled
] as const;

/** RWAAssetToken.Status -> coloured badge (Active / Grace / Defaulted / Settled). */
export function AssetStatusBadge({ status, className }: { status: number; className?: string }) {
  const i = status >= 0 && status <= 3 ? status : 0;
  return <Badge className={cn(STYLES[i], className)}>{STATUS_LABELS[i]}</Badge>;
}
