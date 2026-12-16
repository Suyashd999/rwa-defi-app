"use client";

import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type StepState = "done" | "current" | "todo";

/** Ordered setup flow: 1 get test USDC, 2 verify identity, 3 go to the Market. The first unfinished step is "current". */
export function stepStates({ hasUsdc, verified }: { hasUsdc: boolean; verified: boolean }): {
  usdc: StepState;
  kyc: StepState;
  market: StepState;
} {
  return {
    usdc: hasUsdc ? "done" : "current",
    kyc: verified ? "done" : hasUsdc ? "current" : "todo",
    market: hasUsdc && verified ? "current" : "todo",
  };
}

const STATE_LABEL: Record<StepState, string> = { done: "Done", current: "Current step", todo: "To do" };

const MARKER: Record<StepState, string> = {
  done: "border-positive-border bg-positive-soft text-positive",
  current: "border-primary bg-primary text-primary-foreground",
  todo: "border-border bg-muted text-muted-foreground",
};

export type FlowStep = { id: string; title: string; state: StepState; children: ReactNode };

/** Vertical stepper: a numbered marker per step (check when done), a hairline between them, the step panel beside it. */
export function Checklist({ steps }: { steps: FlowStep[] }) {
  return (
    <ol className="space-y-0">
      {steps.map((s, i) => (
        <li
          key={s.id}
          className="flex gap-4"
          aria-label={`Step ${i + 1}: ${s.title}`}
          aria-current={s.state === "current" ? "step" : undefined}
          data-state={s.state}
        >
          <div className="flex flex-col items-center">
            <span
              className={cn(
                "grid size-8 shrink-0 place-items-center rounded-full border text-sm font-semibold tabular-nums",
                MARKER[s.state],
              )}
            >
              {s.state === "done" ? <Check className="size-4" aria-hidden /> : i + 1}
              <span className="sr-only">{STATE_LABEL[s.state]}</span>
            </span>
            {i < steps.length - 1 && <span className="my-1 w-px flex-1 bg-border" aria-hidden />}
          </div>
          <div className={cn("min-w-0 flex-1", i < steps.length - 1 && "pb-6")}>{s.children}</div>
        </li>
      ))}
    </ol>
  );
}

/** Step 3: head to the Market. Primary only once steps 1 and 2 are done; browsing is never blocked. */
export function MarketStep({ state }: { state: StepState }) {
  const ready = state === "current";
  return (
    <Card>
      <CardHeader>
        <CardTitle>Start trading</CardTitle>
        <CardDescription className="max-w-[70ch]">
          {ready
            ? "Your wallet is verified and funded. Pick a listing and buy your first asset token."
            : "Finish steps 1 and 2 to buy asset tokens. You can browse the listings in the meantime."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button
          nativeButton={false}
          render={<Link href="/market" />}
          variant={ready ? "default" : "outline"}
          className="w-full sm:w-auto"
        >
          {ready ? "You are ready: go to Market" : "Browse the Market"} <ArrowRight />
        </Button>
      </CardContent>
    </Card>
  );
}
