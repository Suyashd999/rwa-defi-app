import { Progress } from "@/components/ui/progress";
import { formatHf, hfToNumber } from "@/lib/format";
import { hfLevel, type HfLevel } from "@/lib/risk";
import { cn } from "@/lib/utils";

const COLORS: Record<HfLevel, { text: string; bar: string; label: string }> = {
  none: { text: "text-emerald-400", bar: "[&_[data-slot=progress-indicator]]:bg-emerald-500", label: "No debt" },
  safe: { text: "text-emerald-400", bar: "[&_[data-slot=progress-indicator]]:bg-emerald-500", label: "Healthy" },
  caution: { text: "text-amber-400", bar: "[&_[data-slot=progress-indicator]]:bg-amber-500", label: "At risk" },
  danger: { text: "text-red-400", bar: "[&_[data-slot=progress-indicator]]:bg-red-500", label: "Liquidatable soon" },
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

/** Health-factor readout: green > 1.5, amber 1.1–1.5, red < 1.1, with a Progress bar. */
export function HfGauge({ hf, className, compact }: HfGaugeProps) {
  if (hf === undefined) {
    return (
      <div className={cn("space-y-1", className)}>
        <div className="flex items-baseline justify-between text-sm">
          <span className="font-semibold tabular-nums text-muted-foreground">—</span>
          {!compact && <span className="text-xs text-muted-foreground">Price unavailable</span>}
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
    <div className={cn("space-y-1", className)} data-level={level}>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className={cn("font-semibold tabular-nums", c.text)}>{formatHf(hf)}</span>
        {!compact && <span className={cn("text-xs", c.text)}>{c.label}</span>}
      </div>
      <Progress value={pct} className={c.bar} aria-label="Health factor" />
    </div>
  );
}
