"use client";

import type { ReactNode } from "react";
import Link from "next/link";

import { useIssuers } from "@/hooks/use-onboarding";
import { OPEN_STATES, isExpirable } from "@/lib/onboarding";
import { cn } from "@/lib/utils";

import { useOnboardingData } from "./onboarding/onboarding-admin";

type Tone = "default" | "caution" | "positive";
const TONE: Record<Tone, string> = { default: "text-foreground", caution: "text-caution", positive: "text-positive" };

function Cell({ href, label, value, sub, tone = "default" }: { href: string; label: string; value: ReactNode; sub: ReactNode; tone?: Tone }) {
  return (
    <Link
      href={href}
      className="block min-w-0 space-y-1 bg-card px-4 py-3.5 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none focus-visible:ring-inset sm:px-5"
    >
      <span className="block text-xs leading-4 font-medium text-muted-foreground">{label}</span>
      <span className={cn("block truncate text-2xl leading-8 font-semibold tabular-nums", TONE[tone])}>{value}</span>
      <span className="block text-[13px] leading-[18px] text-muted-foreground">{sub}</span>
    </Link>
  );
}

/** What the status strip and the Onboarding tab count show; derived from the onboarding data the cards load. null when onboarding is not deployed. */
export function useOnboardingSummary(now: bigint) {
  const data = useOnboardingData();
  const pending = useIssuers({ status: "Pending" });
  if (!data) return null;

  const { config, applications, ctxById } = data;
  const open = applications.filter((a) => OPEN_STATES.includes(a.state));
  const toTokenize = open.filter((a) => a.state === "Approved").length;
  const pastDue = open.filter((a) => isExpirable(a, now)).length;
  const stuckClaims = applications.filter((a) => a.state === "InReview" && ctxById.get(a.id)?.claimerIsValidator === false).length;
  const pendingIssuers = pending.isLoading ? undefined : pending.total;
  const needsAction = (pendingIssuers ?? 0) + toTokenize + pastDue + stuckClaims;
  const parts = [
    pendingIssuers ? `${pendingIssuers} to approve` : undefined,
    toTokenize ? `${toTokenize} to tokenize` : undefined,
    pastDue ? `${pastDue} past due` : undefined,
    stuckClaims ? `${stuckClaims} stuck claim${stuckClaims === 1 ? "" : "s"}` : undefined,
  ].filter(Boolean);
  return { config, openCount: open.length, pendingIssuers, needsAction, parts };
}

/**
 * Four-cell status strip at the top of the console: onboarding paused?, pending issuers, open applications and the
 * number of items waiting for an admin. Each cell links to its card on the Onboarding tab (`?tab=onboarding`).
 */
export function StatusStrip({ now }: { now: bigint }) {
  const summary = useOnboardingSummary(now);

  if (!summary) {
    return (
      <div className="rounded-xl border bg-card px-5 py-3.5 text-sm text-muted-foreground shadow-xs">
        Asset onboarding is not deployed on this network, so issuer and application status is unavailable.
      </div>
    );
  }

  const { config, openCount, pendingIssuers, needsAction, parts } = summary;

  return (
    <div
      className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border shadow-xs lg:grid-cols-4"
      role="group"
      aria-label="Platform status"
    >
      <Cell
        href="/admin?tab=onboarding#onboarding-settings"
        label="Onboarding"
        value={config ? (config.paused ? "Paused" : "Running") : "…"}
        tone={config?.paused ? "caution" : config ? "positive" : "default"}
        sub={config?.paused ? "Unpause in onboarding settings" : "Emergency pause is off"}
      />
      <Cell
        href="/admin?tab=onboarding#onboarding-issuers"
        label="Pending issuers"
        value={pendingIssuers ?? "…"}
        tone={pendingIssuers ? "caution" : "default"}
        sub="Awaiting approval"
      />
      <Cell href="/admin?tab=onboarding#onboarding-open" label="Open applications" value={openCount} sub="Before tokenization" />
      <Cell
        href="/admin?tab=onboarding#onboarding"
        label="Needs action"
        value={needsAction}
        tone={needsAction > 0 ? "caution" : "default"}
        sub={parts.length > 0 ? parts.join(" · ") : "Nothing waiting"}
      />
    </div>
  );
}
