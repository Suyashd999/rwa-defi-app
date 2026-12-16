"use client";

import Link from "next/link";
import type { Address } from "viem";
import { ArrowRight, Check, Info } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AddressLabel, GuardedButton } from "@/components/onboarding-shared";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { useRoleHolders } from "@/hooks/use-onboarding-events";
import { APP_STATE_LABELS, tokenSymbolOf, type Application } from "@/lib/onboarding";
import { allTransitions, recoveryHint, type GuardCtx, type Transition } from "@/lib/onboarding-guards";

import { ACTOR_LABELS } from "./journey-logic";

/** What a terminal state means for the participants (no on-chain transitions remain). */
export const TERMINAL_NOTES: Partial<Record<Application["state"], string>> = {
  Rejected: "Rejected by the validator. The document and reference are free again; a new application shows this one in its history.",
  Withdrawn: "Withdrawn by the issuer. The document and reference are free again.",
  Cancelled: "Cancelled by the platform admin. Exposure and locks were released.",
  Expired: "Expired after its due date passed before tokenization. Exposure and locks were released.",
  WrittenOff: "Written off after default. Token holders keep defaulted tokens valued at face x (1 - LGD).",
};

/**
 * Every transition possible from the current state (spec 6.6): action, who may perform it, whether the connected
 * wallet can (guard + reason) and a deep link. "Anyone" actions on this page (expire, reconcile) run here.
 */
export function BranchMap({ app, ctx }: { app: Application; ctx: GuardCtx }) {
  const { holders } = useRoleHolders();
  const actions = useOnboardingActions();
  const transitions = allTransitions(app, ctx);
  const hint = recoveryHint(app);

  const holdersOf = (t: Transition): Address[] => {
    if (t.actorAddress) return [t.actorAddress];
    const find = (pred: (h: (typeof holders)[number]) => boolean) => holders.find(pred)?.accounts ?? [];
    switch (t.actor) {
      case "validator":
        return find((h) => h.target.contract === "AssetOnboarding" && h.target.role === "VALIDATOR_ROLE");
      case "admin":
        return find((h) => h.target.contract === "AssetOnboarding" && h.target.role === "DEFAULT_ADMIN_ROLE");
      case "riskAdmin":
        return find((h) => h.target.contract === "RiskEngine" && h.target.role === "RISK_ADMIN");
      case "operator":
        return app.token
          ? find((h) => h.target.contract === "Token" && h.target.token.toLowerCase() === app.token?.toLowerCase() && h.target.role === "OPERATOR_ROLE")
          : [];
      default:
        return [];
    }
  };

  const runHere = (t: Transition): (() => void) | undefined => {
    if (t.action === "expire") return () => void actions.expire(app.id);
    if (t.action === "reconcile") return () => void actions.reconcileSettled(app.id);
    return undefined;
  };

  return (
    <Card id="branch-map" data-testid="branch-map" className="scroll-mt-24">
      <CardHeader>
        <CardTitle>Branch map</CardTitle>
        <CardDescription>
          Everything that can happen next from <strong>{APP_STATE_LABELS[app.state]}</strong>, who can do it and whether the
          connected wallet can. Open the linked page with the right wallet to steer the journey.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {hint && (
          <p className="flex items-start gap-2 rounded-lg border border-caution-border bg-caution-soft px-3 py-2 text-[13px] leading-[18px] text-caution">
            <Info className="mt-px size-3.5 shrink-0" aria-hidden /> {hint}
          </p>
        )}
        {transitions.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Final state: no further transitions. {TERMINAL_NOTES[app.state] ?? ""}
          </p>
        ) : (
          <ul className="divide-y border-y">
            {transitions.map((t) => {
              const who = holdersOf(t);
              const run = runHere(t);
              return (
                <li key={`${t.actor}-${t.action}`} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-4" data-testid={`branch-${t.action}`}>
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium">{t.label}</p>
                    <div className="flex flex-wrap items-center gap-1.5 text-[13px] leading-[18px] text-muted-foreground">
                      <span>{ACTOR_LABELS[t.actor]}</span>
                      {t.actor === "operator" && app.token && <span>on {tokenSymbolOf(app.id)}</span>}
                      {who.map((a) => (
                        <AddressLabel key={a} address={a} />
                      ))}
                      {t.actor === "validator" && !t.actorAddress && who.length === 0 && <span>(any validator)</span>}
                    </div>
                    {t.guard.ok ? (
                      <p className="flex items-center gap-1 text-[13px] leading-[18px] text-positive">
                        <Check className="size-3.5" aria-hidden /> You can do this now
                      </p>
                    ) : (
                      <p className="text-[13px] leading-[18px] text-muted-foreground">You cannot: {t.guard.reason}</p>
                    )}
                  </div>
                  <div className="flex items-start sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
                    {run ? (
                      <GuardedButton guard={t.guard} isPending={actions.isPending} size="sm" onClick={run} showReason={false}>
                        {t.label}
                      </GuardedButton>
                    ) : (
                      <Button size="sm" variant={t.guard.ok ? "default" : "outline"} nativeButton={false} aria-label={`Open: ${t.label}`} render={<Link href={t.href} />}>
                        Open <ArrowRight aria-hidden />
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
