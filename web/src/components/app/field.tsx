"use client";

import { useId, type ReactNode } from "react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export type FieldControlProps = {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
};

export type FieldProps = {
  label: ReactNode;
  /** under the control, 14px */
  helper?: ReactNode;
  /** under the control, 14px danger; replaces the helper */
  error?: ReactNode;
  /** a control, or a function receiving the `id` / `aria-describedby` / `aria-invalid` to spread on it */
  children: ReactNode | ((p: FieldControlProps) => ReactNode);
  className?: string;
};

/** Label above (14/500, wired with htmlFor), control, then helper or error. Stack one column under 640. */
export function Field({ label, helper, error, children, className }: FieldProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? helper;
  const controlProps: FieldControlProps = {
    id,
    "aria-describedby": note ? noteId : undefined,
    "aria-invalid": error ? true : undefined,
  };
  return (
    <div data-slot="field" className={cn("flex flex-col gap-2", className)}>
      <Label htmlFor={id}>{label}</Label>
      {typeof children === "function" ? children(controlProps) : children}
      {note && (
        <p id={noteId} className={cn("text-sm", error ? "text-danger" : "text-foreground-soft")}>
          {note}
        </p>
      )}
    </div>
  );
}
