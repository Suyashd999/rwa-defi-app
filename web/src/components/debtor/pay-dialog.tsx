"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import Link from "next/link";
import { useAccount, useReadContract } from "wagmi";

import { mockUSDCAbi } from "@/abi";
import { GuardedButton } from "@/components/onboarding-shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useDeployment } from "@/hooks/use-deployment";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { useOnboardingAddresses } from "@/hooks/use-onboarding";
import { formatDate, formatUsdc } from "@/lib/format";
import type { Application } from "@/lib/onboarding";
import type { GuardResult } from "@/lib/onboarding-guards";
import { POLL_MS } from "@/lib/query";
import { cn } from "@/lib/utils";

import { payLabel, payStep, type PayStep } from "./logic";

/**
 * "Pay <amount> USDC" (spec 6.5). Two explicit steps, both sent by `payOrder` from the foundation actions:
 * 1/2 approve USDC to AssetOnboarding (skipped when the allowance already covers the amount), 2/2 payOrder,
 * which funds the token's settlement pool, cures a grace period and marks the token settled in one tx.
 * Never gated by the onboarding pause (repayment is the main exit path).
 */
export function PayDialog({
  app, guard, usdcBalance, onDone,
}: { app: Application; guard: GuardResult; usdcBalance: bigint | undefined; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <GuardedButton guard={guard} onClick={() => setOpen(true)}>
        {payLabel(app.faceAmount)}
      </GuardedButton>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          {open && (
            <PayBody
              app={app}
              guard={guard}
              usdcBalance={usdcBalance}
              onClose={() => setOpen(false)}
              onDone={() => {
                setOpen(false);
                onDone();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function PayBody({
  app, guard, usdcBalance, onClose, onDone,
}: { app: Application; guard: GuardResult; usdcBalance: bigint | undefined; onClose: () => void; onDone: () => void }) {
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const { onboarding, chainId } = useOnboardingAddresses();
  const { payOrder, isPending } = useOnboardingActions();

  const allowanceQ = useReadContract({
    address: deployment.MockUSDC,
    abi: mockUSDCAbi,
    functionName: "allowance",
    args: address && onboarding ? [address, onboarding] : undefined,
    chainId,
    query: { enabled: !!address && !!onboarding, refetchInterval: isPendingInterval(isPending) },
  });
  const allowance = allowanceQ.data as bigint | undefined;
  const step: PayStep = payStep(app, allowance);
  const needsApproval = step === "approve";

  async function submit() {
    if (!guard.ok) return;
    const res = await payOrder(app.id, app.faceAmount);
    if (res) onDone();
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Pay work order {app.workOrderRef}</DialogTitle>
        <DialogDescription>
          Amount due: <span className="font-semibold text-foreground">{formatUsdc(app.faceAmount)} USDC</span>, due{" "}
          {formatDate(app.dueDate, { time: true })} (chain time). Paying settles the token so every holder can redeem
          at par.
        </DialogDescription>
      </DialogHeader>

      <dl className="space-y-1.5 rounded-lg bg-muted px-4 py-3 text-sm">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Amount due</dt>
          <dd className="font-medium tabular-nums">{formatUsdc(app.faceAmount)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Your USDC</dt>
          <dd className="tabular-nums">{formatUsdc(usdcBalance)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Approved to AssetOnboarding</dt>
          <dd className="tabular-nums">{allowanceQ.isLoading ? "Loading…" : formatUsdc(allowance)}</dd>
        </div>
      </dl>

      <ol className="space-y-2 text-sm" aria-label="Payment steps">
        <StepRow
          n={1}
          title={`Approve ${formatUsdc(app.faceAmount)} USDC to AssetOnboarding`}
          detail={needsApproval ? "Wallet prompt 1 of 2: lets the contract pull exactly the amount due." : "Already approved: this step is skipped."}
          state={needsApproval ? (isPending ? "active" : "todo") : "done"}
        />
        <StepRow
          n={2}
          title="Pay work order"
          detail="Moves the USDC into the token's settlement pool, cures any grace period and marks the token settled."
          state={step === "done" ? "done" : !needsApproval && isPending ? "active" : "todo"}
        />
      </ol>

      {!guard.ok && (
        <p className="text-[13px] leading-[18px] text-muted-foreground" data-testid="disabled-reason">
          {guard.reason}{" "}
          {/You need/.test(guard.reason) && (
            <Link href="/onboarding" className="underline underline-offset-2">
              Get test USDC
            </Link>
          )}
        </p>
      )}

      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={isPending}>
          Back
        </Button>
        <Button onClick={() => void submit()} disabled={!guard.ok || isPending || allowanceQ.isLoading}>
          {isPending ? "Waiting for wallet…" : needsApproval ? "Approve & pay (2 steps)" : "Pay work order"}
        </Button>
      </DialogFooter>
    </>
  );
}

/** Poll the allowance while a payment is in flight so step 1 flips to done as soon as the approval lands. */
function isPendingInterval(pending: boolean): number {
  return pending ? 1_000 : POLL_MS;
}

function StepRow({
  n, title, detail, state,
}: { n: number; title: string; detail: string; state: "todo" | "active" | "done" }) {
  return (
    <li className="flex items-start gap-2" aria-current={state === "active" ? "step" : undefined}>
      <span
        className={cn(
          "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-xs",
          state === "done" && "bg-positive-soft text-positive",
          state === "active" && "bg-caution-soft text-caution",
          state === "todo" && "bg-muted text-muted-foreground",
        )}
        aria-hidden
      >
        {state === "done" ? <Check className="size-3.5" /> : state === "active" ? <Loader2 className="size-3.5 animate-spin" /> : n}
      </span>
      <span>
        <span className="block font-medium">
          Step {n}/2: {title}
          <span className="sr-only">{state === "done" ? " (done)" : state === "active" ? " (in progress)" : " (to do)"}</span>
        </span>
        <span className="block text-[13px] leading-[18px] text-muted-foreground">{detail}</span>
      </span>
    </li>
  );
}
