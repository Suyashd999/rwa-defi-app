"use client";

import { useId, useState, type ReactNode } from "react";
import type { Hex } from "viem";
import { useReadContract } from "wagmi";

import { assetOnboardingAbi } from "@/abi";
import { AddressLabel, DocumentLink, GuardedButton } from "@/components/onboarding-shared";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { useOnboardingAddresses } from "@/hooks/use-onboarding";
import { formatDate, formatUsdc, shortHash } from "@/lib/format";
import type { Application } from "@/lib/onboarding";
import type { GuardResult } from "@/lib/onboarding-guards";

const TERMS_CHANGED = "The terms changed since you loaded them; reload and review again.";

function Term({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-2 py-1">
      <dt className="text-[13px] leading-5 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 font-medium">{children}</dd>
    </div>
  );
}

/**
 * "Confirm work order" (spec 6.5): shows the exact terms and sends `confirmOrder(id, termsHash(id))` with the
 * hash READ FROM CHAIN when the dialog opens. If it differs from the hash of the terms on screen, confirming
 * is blocked (C29), so the debtor can only ever confirm what it is looking at.
 */
export function ConfirmDialog({
  app, issuerName, guard, onDone,
}: { app: Application; issuerName: string; guard: GuardResult; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <GuardedButton guard={guard} onClick={() => setOpen(true)}>
        Confirm work order
      </GuardedButton>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          {open && (
            <ConfirmBody
              app={app}
              issuerName={issuerName}
              guard={guard}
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

function ConfirmBody({
  app, issuerName, guard, onClose, onDone,
}: { app: Application; issuerName: string; guard: GuardResult; onClose: () => void; onDone: () => void }) {
  const { onboarding, chainId } = useOnboardingAddresses();
  const { confirmOrder, isPending } = useOnboardingActions();
  const [agreed, setAgreed] = useState(false);
  const checkId = useId();

  // Read at dialog open (mounted only while open; never served from cache).
  const termsQ = useReadContract({
    address: onboarding,
    abi: assetOnboardingAbi,
    functionName: "termsHash",
    args: [app.id],
    chainId,
    query: { enabled: !!onboarding, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false },
  });
  const chainHash = termsQ.data as Hex | undefined;
  const matches = chainHash !== undefined && chainHash.toLowerCase() === app.termsHash.toLowerCase();

  let reason: string | undefined;
  if (!guard.ok) reason = guard.reason;
  else if (termsQ.isLoading) reason = "Reading the current terms from chain…";
  else if (termsQ.error || chainHash === undefined) reason = `Could not read the terms from chain${termsQ.error ? `: ${termsQ.error.message.split("\n")[0]}` : "."}`;
  else if (!matches) reason = TERMS_CHANGED;
  else if (!agreed) reason = "Tick the box to confirm you reviewed these terms.";

  async function submit() {
    if (reason || !chainHash) return;
    const res = await confirmOrder(app.id, chainHash);
    if (res) onDone();
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Confirm work order {app.workOrderRef}</DialogTitle>
        <DialogDescription>
          You confirm that your company owes these exact terms (revision {app.revision}). Investors rely on this
          confirmation. If anything is wrong, close this and dispute instead.
        </DialogDescription>
      </DialogHeader>

      <dl className="rounded-lg bg-muted px-4 py-3 text-sm">
        <Term label="Amount owed">{formatUsdc(app.faceAmount)} USDC</Term>
        <Term label="Due date">{formatDate(app.dueDate, { time: true })} (chain time)</Term>
        <Term label="Reference">{app.workOrderRef}</Term>
        <Term label="Your company">{app.debtorName}</Term>
        <Term label="Issuer">
          <span className="block">{issuerName || "Issuer"}</span>
          <AddressLabel address={app.issuer} />
        </Term>
        <Term label="Revision">{app.revision}</Term>
        <Term label="Document">
          <DocumentLink hash={app.documentHash} showVerify />
        </Term>
        <Term label="Terms hash">
          <code className="font-mono text-xs" title={app.termsHash}>{shortHash(app.termsHash, 8)}</code>
          {matches && <span className="ml-2 text-xs text-positive">matches chain</span>}
        </Term>
      </dl>

      {!matches && chainHash !== undefined && (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-caution" role="alert">
          {TERMS_CHANGED}
          <Button size="xs" variant="outline" onClick={onClose}>
            Close and reload
          </Button>
        </div>
      )}

      <label htmlFor={checkId} className="flex items-start gap-2 text-sm">
        <input
          id={checkId}
          type="checkbox"
          className="mt-0.5 size-4 accent-primary"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          aria-describedby={`${checkId}-hint`}
        />
        <span>
          I reviewed the amount, due date, reference and document, and confirm my company owes them.
          <span id={`${checkId}-hint`} className="block text-[13px] leading-[18px] text-muted-foreground">
            Confirmation is recorded on chain and cannot be changed for this revision.
          </span>
        </span>
      </label>

      {reason && (
        <p className="text-[13px] leading-[18px] text-muted-foreground" data-testid="disabled-reason">
          {reason}
        </p>
      )}

      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={isPending}>
          Back
        </Button>
        <Button onClick={() => void submit()} disabled={!!reason || isPending}>
          {isPending ? "Confirming…" : "Confirm work order"}
        </Button>
      </DialogFooter>
    </>
  );
}
