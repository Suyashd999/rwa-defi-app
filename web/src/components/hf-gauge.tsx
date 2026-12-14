import { formatHf, hfToNumber } from "@/lib/format";
import { hfLevel, type HfLevel } from "@/lib/risk";
import { cn } from "@/lib/utils";

/** State tokens: text keeps `--warning` for amber, the fill uses `--warning-fill` (the recognisable amber, never text). */
const LEVELS: Record<HfLevel, { text: string; fill: string; label: string }> = {
  none: { text: "text-success", fill: "bg-success", label: "No debt" },
  safe: { text: "text-success", fill: "bg-success", label: "Healthy" },
  caution: { text: "text-warning", fill: "bg-warning-fill", label: "At risk" },
  danger: { text: "text-danger", fill: "bg-danger", label: "Liquidatable soon" },
};

/** Track full-scale: HF 2.0 and above shows 100%. Tick marks sit at HF 1.0 and 1.5. */
const FULL_SCALE = 2;
const TICKS = [1, 1.5] as const;

export type HfGaugeProps = {
  /** health factor, 1e18 fixed point; MAX_UINT256 = no debt; undefined = unavailable (stale price) */
  hf: bigint | undefined;
  className?: string;
  /** hide the text label beside the readout (still shows the readout and the track) */
  compact?: boolean;
};

function Track({ pct, fillClass }: { pct: number; fillClass?: string }) {
  return (
    <div className="relative h-1.5 w-full overflow-hidden rounded-sm bg-[color-mix(in_oklab,var(--foreground)_10%,transparent)]">
      <div
        data-slot="hf-fill"
        className={cn("h-full w-full", fillClass)}
        style={{ transform: `scaleX(${pct / 100})` }}
      />
      {TICKS.map((t) => (
        <span
          key={t}
          aria-hidden
          className="absolute inset-y-0 w-px bg-line-strong"
          style={{ left: `${(t / FULL_SCALE) * 100}%` }}
        />
      ))}
    </div>
  );
}

/**
 * Health-factor readout: green > 1.5, amber 1.1 to 1.5, red < 1.1. The label beside the readout means state is never
 * colour alone. Keeps `data-level` and the "Health factor" accessible name. The fill moves by scaleX only.
 */
export function HfGauge({ hf, className, compact }: HfGaugeProps) {
  const readout = cn("font-medium tabular-nums", compact ? "text-xl leading-7" : "type-stat");
  if (hf === undefined) {
    return (
      <div className={cn("flex flex-col gap-2", className)}>
        <div className="flex items-baseline justify-between gap-3">
          <span className={cn(readout, "text-muted-foreground")}>—</span>
          {!compact && <span className="text-sm font-medium text-muted-foreground">Price unavailable</span>}
        </div>
        <div role="progressbar" aria-label="Health factor" aria-valuemin={0} aria-valuemax={FULL_SCALE} aria-valuetext="Unavailable">
          <Track pct={0} />
        </div>
      </div>
    );
  }
  const level = hfLevel(hf);
  const n = hfToNumber(hf);
  const pct = Number.isFinite(n) ? Math.max(2, Math.min(100, (n / FULL_SCALE) * 100)) : 100;
  const c = LEVELS[level];
  return (
    <div className={cn("flex flex-col gap-2", className)} data-level={level}>
      <div className="flex items-baseline justify-between gap-3">
        <span className={cn(readout, c.text)}>{formatHf(hf)}</span>
        {!compact && <span className={cn("text-sm font-medium", c.text)}>{c.label}</span>}
      </div>
      <div
        role="progressbar"
        aria-label="Health factor"
        aria-valuemin={0}
        aria-valuemax={FULL_SCALE}
        aria-valuenow={Number.isFinite(n) ? Math.min(n, FULL_SCALE) : FULL_SCALE}
        aria-valuetext={`${formatHf(hf)}, ${c.label}`}
      >
        <Track pct={pct} fillClass={c.fill} />
      </div>
    </div>
  );
}
