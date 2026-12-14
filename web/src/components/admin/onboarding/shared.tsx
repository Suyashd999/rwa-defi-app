"use client";

import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DisabledReason, GuardedButton } from "@/components/onboarding-shared";
import type { GuardResult } from "@/lib/onboarding-guards";
import { cn } from "@/lib/utils";

/** Toggle chips used to filter admin tables (aria-pressed, counts). */
export function FilterChips<T extends string>({
  label, options, value, onChange,
}: { label: string; options: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
            value === o.id
              ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-400"
              : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {o.label}
          {o.count !== undefined && ` (${o.count})`}
        </button>
      ))}
    </div>
  );
}

/**
 * Guarded trigger + confirmation dialog. `onConfirm` sends the tx; a truthy result closes the dialog.
 * The dialog re-checks the guard so a state change while it is open disables the confirm button with its reason.
 */
export function ConfirmAction({
  triggerLabel, title, description, confirmLabel, guard, confirmGuard, isPending, onConfirm, destructive, triggerVariant, triggerSize = "sm", children,
}: {
  triggerLabel: ReactNode; title: string; description?: ReactNode; confirmLabel: string; guard: GuardResult;
  /** guard for the confirm button inside the dialog (form inputs); defaults to `guard` */
  confirmGuard?: GuardResult; isPending?: boolean;
  onConfirm: () => Promise<unknown>; destructive?: boolean; triggerVariant?: "default" | "outline" | "secondary" | "destructive";
  triggerSize?: "sm" | "default" | "xs"; children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const inner = confirmGuard ?? guard;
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
      <GuardedButton guard={guard} isPending={isPending} size={triggerSize} variant={triggerVariant ?? (destructive ? "destructive" : "default")} onClick={() => setOpen(true)}>
        {triggerLabel}
      </GuardedButton>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          {children}
          <DisabledReason reason={inner.ok ? undefined : inner.reason} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Back
            </Button>
            <Button variant={destructive ? "destructive" : "default"} disabled={!inner.ok || busy} onClick={() => void confirm()}>
              {busy ? `${confirmLabel}…` : confirmLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
