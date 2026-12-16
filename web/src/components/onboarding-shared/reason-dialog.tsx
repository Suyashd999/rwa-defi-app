"use client";

import { useId, useState, type ReactNode } from "react";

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
import { GuardedButton } from "@/components/onboarding-shared/guarded-button";
import { MAX_NOTE_LENGTH, byteLength, isValidNote } from "@/lib/onboarding";
import type { GuardResult } from "@/lib/onboarding-guards";

export const PUBLIC_NOTE_WARNING = "Notes are public on chain. Do not include confidential data.";

export type ReasonDialogProps = {
  title: string;
  /** confirm button text, e.g. "Reject application" */
  actionLabel: string;
  /** sends the tx; a truthy result closes the dialog */
  onSubmit: (reason: string) => Promise<unknown>;
  destructive?: boolean;
  /** opening button text (defaults to actionLabel) */
  triggerLabel?: ReactNode;
  /** guard for the opening button (e.g. guards.reject(app, ctx)); default allowed */
  guard?: GuardResult;
  isPending?: boolean;
  description?: ReactNode;
  fieldLabel?: string;
  placeholder?: string;
  triggerVariant?: "default" | "outline" | "secondary" | "ghost" | "destructive";
  triggerSize?: "default" | "sm" | "xs" | "lg";
};

/** Reason / note dialog: 1..280 bytes with a live counter and the public-data warning (C28). */
export function ReasonDialog({
  title, actionLabel, onSubmit, destructive, triggerLabel, guard = { ok: true }, isPending, description,
  fieldLabel = "Reason", placeholder, triggerVariant, triggerSize,
}: ReasonDialogProps) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();
  const bytes = byteLength(text);
  const valid = isValidNote(text) && text.trim().length > 0;

  async function submit() {
    setBusy(true);
    try {
      const res = await onSubmit(text);
      if (res) {
        setOpen(false);
        setText("");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <GuardedButton
        guard={guard}
        isPending={isPending}
        onClick={() => setOpen(true)}
        variant={triggerVariant ?? (destructive ? "destructive" : "outline")}
        size={triggerSize}
      >
        {triggerLabel ?? actionLabel}
      </GuardedButton>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor={id}>{fieldLabel}</Label>
            <textarea
              id={id}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={placeholder}
              rows={4}
              className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-xs transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-ring aria-invalid:border-destructive"
              aria-invalid={text.length > 0 && !valid ? true : undefined}
            />
            <div className="flex justify-between gap-3 text-[13px] leading-[18px] text-muted-foreground">
              <span>{PUBLIC_NOTE_WARNING}</span>
              <span className={bytes > MAX_NOTE_LENGTH ? "text-negative" : undefined}>
                {bytes}/{MAX_NOTE_LENGTH}
              </span>
            </div>
            {!valid && <p className="text-[13px] text-muted-foreground">A reason is required (1-280 characters).</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Back
            </Button>
            <Button variant={destructive ? "destructive" : "default"} disabled={!valid || busy || !guard.ok} onClick={() => void submit()}>
              {busy ? `${actionLabel}…` : actionLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
