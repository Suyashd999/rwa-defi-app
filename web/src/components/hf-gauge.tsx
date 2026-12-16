import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { formatHf, hfToNumber } from "@/lib/format";
import { hfLevel, type HfLevel } from "@/lib/risk";
import { cn } from "@/lib/utils";

const COLORS: Record<HfLevel, { text: string; bar: string; badge: "positive" | "caution" | "negative"; label: string }> = {
  none: { text: "text-positive", bar: "[&_[data-slot=progress-indicator]]:bg-positive", badge: "positive", label: "No debt" },
  safe: { text: "text-positive", bar: "[&_[data-slot=progress-indicator]]:bg-positive", badge: "positive", label: "Healthy" },
  caution: { text: "text-caution", bar: "[&_[data-slot=progress-indicator]]:bg-caution", badge: "caution", label: "At risk" },
  danger: { text: "text-negative", bar: "[&_[data-slot=progress-indicator]]:bg-negative", badge: "negative", label: "Liquidatable soon" },
};

/** Bar full-scale: HF 2.0 and above shows 100%. */
const FULL_SCALE = 2;

export type HfGaugeProps = {
  /** health factor, 1e18 fixed point; MAX_UINT256 = no debt; undefined = unavailable (stale price) */
  hf: bigint | undefined;
  className?: string;
  /** hide the textual "Healthy / At risk" caption */
  compact?: boolean;
};

/** Health-factor readout: positive > 1.5, caution 1.1–1.5, negative < 1.1, with a Progress bar. */
export function HfGauge({ hf, className, compact }: HfGaugeProps) {
  if (hf === undefined) {
    return (
      <div className={cn("space-y-2", className)}>
        <div className="flex items-baseline justify-between text-sm">
          <span className="font-semibold tabular-nums text-muted-foreground">—</span>
          {!compact && <span className="text-[13px] text-muted-foreground">Price unavailable</span>}
        </div>
        <Progress value={0} />
      </div>
    );
  }
  const level = hfLevel(hf);
  const n = hfToNumber(hf);
  const pct = Number.isFinite(n) ? Math.max(2, Math.min(100, (n / FULL_SCALE) * 100)) : 100;
  const c = COLORS[level];
  return (
    <div className={cn("space-y-2", className)} data-level={level}>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className={cn("text-base font-semibold tabular-nums", c.text)}>{formatHf(hf)}</span>
        {!compact && <Badge variant={c.badge}>{c.label}</Badge>}
      </div>
      <Progress value={pct} className={c.bar} aria-label="Health factor" />
    </div>
  );
}
