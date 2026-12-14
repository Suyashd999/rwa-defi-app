"use client";

import { useState, type ReactNode } from "react";

import { GuardedButton } from "@/components/onboarding-shared";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { GuardResult } from "@/lib/onboarding-guards";

/** Guarded trigger + confirmation dialog for irreversible actions without a reason (e.g. Withdraw). */
export function ConfirmDialog({
  title, description, triggerLabel, actionLabel, guard, isPending, onConfirm, destructive,
}: {
  title: string;
  description: ReactNode;
  triggerLabel: string;
  actionLabel: string;
  guard: GuardResult;
  isPending?: boolean;
  /** sends the tx; a truthy result closes the dialog */
  onConfirm: () => Promise<unknown>;
  destructive?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    try {
      const res = await onConfirm();
      if (res) setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <GuardedButton
        guard={guard}
        isPending={isPending}
        variant={destructive ? "destructive" : "outline"}
        onClick={() => setOpen(true)}
      >
        {triggerLabel}
      </GuardedButton>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Back
            </Button>
            <Button
              variant={destructive ? "destructive" : "default"}
              disabled={busy || !guard.ok}
              onClick={() => void confirm()}
            >
              {busy ? `${actionLabel}…` : actionLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
