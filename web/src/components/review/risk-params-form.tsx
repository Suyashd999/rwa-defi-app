"use client";

import { useId, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatBps, formatDuration, formatUsdc } from "@/lib/format";
import { DEFAULT_RISK_PARAMS, type RiskParams } from "@/lib/onboarding";
import { cn } from "@/lib/utils";

import { RISK_FIELDS, RISK_FIELD_META, inputsFromParams, riskPreview, type ParsedRisk, type RiskField, type RiskInputs } from "./risk-form-math";

/** 4dp USDC per token ("$0.9797"). */
const perToken = (v: bigint) => `$${(Number(v) / 1e6).toFixed(4)}`;

export function RiskParamsForm({
  inputs, onChange, parsed, faceAmount, dueDate, now, disabled,
}: {
  inputs: RiskInputs;
  onChange: (next: RiskInputs) => void;
  parsed: ParsedRisk;
  faceAmount: bigint;
  dueDate: bigint;
  /** chain time (latest block); undefined while loading */
  now: bigint | undefined;
  disabled?: boolean;
}) {
  const baseId = useId();
  const set = (f: RiskField, v: string) => onChange({ ...inputs, [f]: v });

  return (
    <Card data-testid="risk-form">
      <CardHeader>
        <CardTitle>Risk parameters</CardTitle>
        <CardDescription>
          Percent values, stored on chain in basis points. Bounds are the AssetOnboarding policy (stricter than RiskEngine).
        </CardDescription>
        <CardAction>
          <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={() => onChange(inputsFromParams(DEFAULT_RISK_PARAMS))}>
            Reset to defaults
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid gap-3 sm:grid-cols-2">
          {RISK_FIELDS.map((f) => {
            const id = `${baseId}-${f}`;
            const err = parsed.errors[f];
            const meta = RISK_FIELD_META[f];
            return (
              <div key={f} className="grid gap-1">
                <Label htmlFor={id}>{meta.label}</Label>
                <div className="relative">
                  <Input
                    id={id}
                    inputMode="decimal"
                    value={inputs[f]}
                    onChange={(e) => set(f, e.target.value)}
                    disabled={disabled}
                    aria-label={`${meta.label} in percent`}
                    aria-invalid={err ? true : undefined}
                    aria-describedby={`${id}-hint`}
                    className="pr-7 tabular-nums"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-sm text-muted-foreground">%</span>
                </div>
                <p id={`${id}-hint`} className={cn("text-xs", err ? "text-red-400" : "text-muted-foreground")} role={err ? "alert" : undefined}>
                  {err ?? meta.hint}
                </p>
              </div>
            );
          })}
        </div>
        <RiskPreviewPanel params={parsed.firstError ? undefined : parsed.params} reason={parsed.firstError} faceAmount={faceAmount} dueDate={dueDate} now={now} />
      </CardContent>
    </Card>
  );
}

function RiskPreviewPanel({
  params, reason, faceAmount, dueDate, now,
}: { params: RiskParams | undefined; reason?: string; faceAmount: bigint; dueDate: bigint; now: bigint | undefined }) {
  if (now === undefined) {
    return <PreviewShell><p className="text-sm text-muted-foreground">Loading chain time</p></PreviewShell>;
  }
  if (!params) {
    return (
      <PreviewShell>
        <p className="text-sm text-muted-foreground">Fix the highlighted fields to see the preview{reason ? `: ${reason}` : "."}</p>
      </PreviewShell>
    );
  }
  const p = riskPreview(params, faceAmount, dueDate, now);
  const rows: [string, string, string?][] = [
    ["Fair value per token", perToken(p.fairValuePerToken), "preview-fair-value"],
    ["Discount to face ($1.00)", formatBps(p.discountToFaceBps)],
    ["Value of the whole order", `$${formatUsdc(p.orderValue)}`],
    ["Expected at maturity, no time discount", perToken(p.expectedAtMaturity)],
    ["Max borrow per 1,000 tokens", `$${formatUsdc(p.maxBorrowPer1000)}`],
  ];
  return (
    <PreviewShell>
      <dl className="grid gap-2 text-sm">
        {rows.map(([k, v, testId]) => (
          <div key={k} className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="font-medium tabular-nums" data-testid={testId}>{v}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">Liquidation check: threshold x (1 + bonus) &lt; 100%</dt>
          <dd className={cn("font-medium tabular-nums", p.liqCoverOk ? "text-emerald-400" : "text-red-400")}>
            {formatBps(p.liqCoverBps)} {p.liqCoverOk ? "OK" : "unpayable"}
          </dd>
        </div>
      </dl>
      <p className="text-xs text-muted-foreground">
        FairValue = Face x (1 - PD x LGD) / (1 + r x t / 365), at chain time now with t ={" "}
        {p.secondsToMaturity === 0n ? "0 (due date passed)" : formatDuration(p.secondsToMaturity)} to the due date.
      </p>
    </PreviewShell>
  );
}

function PreviewShell({ children }: { children: ReactNode }) {
  return (
    <section aria-label="Live fair-value preview" className="grid content-start gap-3 rounded-lg border bg-muted/30 p-4">
      <h3 className="text-sm font-medium">Live preview</h3>
      {children}
    </section>
  );
}
