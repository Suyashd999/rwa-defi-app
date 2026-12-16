"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { CircleAlert } from "lucide-react";
import type { Hex } from "viem";

import {
  DocumentLink,
  DocumentUploadField,
  GuardedButton,
} from "@/components/onboarding-shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { formatDate, formatUsdc } from "@/lib/format";
import { MAX_NAME_LENGTH, byteLength } from "@/lib/onboarding";
import { checkIssuerApplication, guards, type BaseGuardCtx, type GuardResult } from "@/lib/onboarding-guards";

import { useIssuerStatusReason } from "./use-issuer-status-reason";

/** Section A: issuer status, exposure and the apply / re-apply form (spec 6.3 A). */
export function IssuerProfileCard({ ctx }: { ctx: BaseGuardCtx }) {
  const me = ctx.me;
  const status = me?.status ?? "None";
  const { latest, error: reasonError } = useIssuerStatusReason(ctx.account);

  if (ctx.loading && !me) {
    return (
      <Card>
        <CardContent className="py-6">
          <Skeleton className="h-24 w-full" />
        </CardContent>
      </Card>
    );
  }

  const exposurePct =
    me && me.effectiveLimit > 0n ? Number((me.exposure * 10_000n) / me.effectiveLimit) / 100 : 0;
  const reason = latest && latest.status === status ? latest.reason : "";

  return (
    <Card data-testid="issuer-profile">
      <CardHeader>
        <CardTitle>{me?.companyName || "Your company"}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {me && status !== "None" && (
          <div className="space-y-2 border-b pb-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-xs leading-4 font-medium text-muted-foreground">Exposure used</span>
              <span className="text-sm font-semibold tabular-nums" data-testid="issuer-exposure">
                {formatUsdc(me.exposure)} / {formatUsdc(me.effectiveLimit)}
              </span>
            </div>
            <Progress value={Math.min(exposurePct, 100)} aria-label="Exposure used of limit" className="[&_[data-slot=progress-indicator]]:bg-foreground" />
            {me.writtenOff > 0n && (
              <p className="text-[13px] text-negative">Written off to date: {formatUsdc(me.writtenOff)}</p>
            )}
          </div>
        )}

        {me && /^0x(?!0{64})[0-9a-fA-F]{64}$/.test(me.profileHash) && (
          <dl className="text-sm">
            <div className="min-w-0">
              <dt className="text-xs leading-4 font-medium text-muted-foreground">Company profile</dt>
              <dd className="mt-0.5"><DocumentLink hash={me.profileHash} label="Company profile" /></dd>
            </div>
          </dl>
        )}

        {status === "Suspended" && (
          <div role="alert" className="rounded-lg border border-negative-border bg-negative-soft px-3 py-2 text-sm text-negative">
            <p className="flex items-center gap-2 font-medium">
              <CircleAlert className="size-4 shrink-0" aria-hidden /> Your issuer status is suspended.
            </p>
            <p className="mt-1">Reason: {reason || "not recorded"}</p>
          </div>
        )}

        {status === "Rejected" && (
          <div role="alert" className="rounded-lg border border-negative-border bg-negative-soft px-3 py-2 text-sm text-negative">
            <p className="font-medium">Your issuer application was rejected.</p>
            <p className="mt-1">Reason: {reason || "not recorded"}</p>
          </div>
        )}

        {status === "Approved" && reason === "" && latest && (
          <p className="text-[13px] text-muted-foreground">
            Approved by the platform admin on {latest.timestamp ? formatDate(latest.timestamp, { time: true }) : "—"} (chain time).
          </p>
        )}

        {reasonError && (
          <p className="text-[13px] text-caution" role="status">
            Could not load the latest status reason: {reasonError.message}
          </p>
        )}

        {(status === "None" || status === "Rejected") && <ApplyForm ctx={ctx} reapply={status === "Rejected"} />}
      </CardContent>
    </Card>
  );
}

function ApplyForm({ ctx, reapply }: { ctx: BaseGuardCtx; reapply: boolean }) {
  const nameId = useId();
  const actions = useOnboardingActions();
  const [name, setName] = useState(ctx.me?.companyName ?? "");
  const [profileHash, setProfileHash] = useState<Hex | undefined>();
  const nameBytes = byteLength(name);

  const roleGuard = guards.applyAsIssuer(undefined, ctx);
  const formGuard = checkIssuerApplication(name.trim() === "" ? "" : name, profileHash);
  const guard: GuardResult = !roleGuard.ok ? roleGuard : formGuard;

  async function apply() {
    if (!guard.ok || !profileHash) return;
    const res = await actions.applyAsIssuer(name, profileHash);
    if (res) setProfileHash(undefined);
  }

  return (
    <div className="space-y-4 rounded-lg bg-muted p-4" data-testid="apply-as-issuer">
      <div>
        <h3 className="text-sm font-semibold">{reapply ? "Re-apply as issuer" : "Apply as issuer"}</h3>
        <p className="text-[13px] text-muted-foreground">
          The platform admin reviews your company profile. Your wallet must be KYC-verified (see{" "}
          <Link href="/onboarding" className="underline underline-offset-2">
            Onboarding
          </Link>
          ).
        </p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={nameId}>Company name</Label>
        <Input
          id={nameId}
          value={name}
          maxLength={MAX_NAME_LENGTH}
          placeholder="Harbor Metalworks Ltd"
          autoComplete="organization"
          aria-describedby={`${nameId}-hint`}
          aria-invalid={nameBytes > MAX_NAME_LENGTH ? true : undefined}
          onChange={(e) => setName(e.target.value)}
        />
        <p id={`${nameId}-hint`} className="text-[13px] text-muted-foreground">
          {nameBytes}/{MAX_NAME_LENGTH} characters. Public on chain.
        </p>
      </div>
      <DocumentUploadField label="Company profile document" onUploaded={(d) => setProfileHash(d.hash)} />
      <GuardedButton guard={guard} isPending={actions.isPending} onClick={() => void apply()}>
        {actions.isPending ? "Applying…" : "Apply as issuer"}
      </GuardedButton>
    </div>
  );
}
