"use client";

import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { DisabledReason, GuardedButton, PUBLIC_NOTE_WARNING } from "@/components/onboarding-shared";
import type { TxResult } from "@/hooks/use-tx";
import { formatBps, formatDate, formatUsdc } from "@/lib/format";
import { MAX_NOTE_LENGTH, byteLength, type Application, type RiskParams } from "@/lib/onboarding";
import { guards, type GuardCtx, type GuardResult } from "@/lib/onboarding-guards";

const CHECKBOX_REQUIRED = "Tick \"Debtor identity verified off-chain\" first.";

/**
 * Approve with risk params (spec 6.4): required checkbox "Debtor identity verified off-chain" that enables the
 * debtor-check note (C52, 1..280 bytes, public on chain). The confirm button re-runs guards.approve over the
 * final inputs, so it is disabled with the same message the contract would revert with.
 */
export function ApproveDialog({
  app, ctx, params, openGuard, isPending, onApprove,
}: {
  app: Application;
  ctx: GuardCtx;
  /** validated params from the form; undefined while the form is invalid */
  params: RiskParams | undefined;
  /** guard for the opening button (form included) */
  openGuard: GuardResult;
  isPending: boolean;
  onApprove: (params: RiskParams, debtorCheck: string) => Promise<TxResult | null>;
}) {
  const [open, setOpen] = useState(false);
  const [verified, setVerified] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const checkId = useId();
  const noteId = useId();
  const bytes = byteLength(note);

  const finalGuard: GuardResult = !params
    ? openGuard
    : !verified
      ? { ok: false, reason: CHECKBOX_REQUIRED }
      : guards.approve(app, { ...ctx, riskParams: params, debtorCheck: note });

  async function confirm() {
    if (!params || !finalGuard.ok) return;
    setBusy(true);
    try {
      const res = await onApprove(params, note);
      if (res) {
        setOpen(false);
        setNote("");
        setVerified(false);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <GuardedButton guard={openGuard} isPending={isPending} onClick={() => setOpen(true)}>
        Approve
      </GuardedButton>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Approve application #{String(app.id)}</DialogTitle>
            <DialogDescription>
              {app.workOrderRef}: {formatUsdc(app.faceAmount)} owed by {app.debtorName}, due {formatDate(app.dueDate, { time: true })} (chain time),
              revision {app.revision}.
            </DialogDescription>
          </DialogHeader>

          {params && (
            <dl className="grid grid-cols-3 gap-3 rounded-lg bg-muted p-3 text-sm">
              {([
                ["PD", params.pdBps], ["LGD", params.lgdBps], ["Discount rate", params.discountRateBps],
                ["Max LTV", params.maxLtvBps], ["Liq. threshold", params.liqThresholdBps], ["Liq. bonus", params.liqBonusBps],
              ] as const).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs font-medium text-muted-foreground">{k}</dt>
                  <dd className="font-medium tabular-nums">{formatBps(v)}</dd>
                </div>
              ))}
            </dl>
          )}

          <div className="grid gap-3">
            <label htmlFor={checkId} className="flex items-start gap-2 text-sm">
              <input
                id={checkId}
                type="checkbox"
                className="mt-0.5 size-4 accent-primary"
                checked={verified}
                onChange={(e) => setVerified(e.target.checked)}
                aria-describedby={`${checkId}-help`}
              />
              <span>
                Debtor identity verified off-chain
                <span id={`${checkId}-help`} className="block text-[13px] leading-[18px] text-muted-foreground">
                  Debtor confirmation alone does not prove the debtor is a real, independent company (testnet self-attest).
                </span>
              </span>
            </label>

            <div className="grid gap-1">
              <Label htmlFor={noteId}>How did you verify the debtor and the obligation?</Label>
              <textarea
                id={noteId}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                disabled={!verified}
                rows={3}
                placeholder="e.g. Called Summit AP desk at the registry phone number; PO confirmed"
                aria-label="Debtor check note"
                aria-invalid={verified && note.length > 0 && (note.trim() === "" || bytes > MAX_NOTE_LENGTH) ? true : undefined}
                className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-xs transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-ring aria-invalid:border-destructive disabled:opacity-50"
              />
              <div className="flex justify-between gap-3 text-[13px] leading-[18px] text-muted-foreground">
                <span>{PUBLIC_NOTE_WARNING}</span>
                <span className={bytes > MAX_NOTE_LENGTH ? "text-negative" : undefined}>
                  {bytes}/{MAX_NOTE_LENGTH}
                </span>
              </div>
            </div>
          </div>

          <DialogFooter className="flex-col items-stretch gap-2 sm:flex-row sm:items-start sm:justify-end">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Back
            </Button>
            <div className="flex flex-col items-end gap-1">
              <Button onClick={() => void confirm()} disabled={!finalGuard.ok || busy || isPending}>
                {busy ? "Approving…" : "Approve application"}
              </Button>
              <DisabledReason reason={finalGuard.ok ? undefined : finalGuard.reason} className="max-w-xs text-right" />
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
