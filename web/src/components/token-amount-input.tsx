"use client";

import { useId } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatFixed, parseUnitsStrict, toInputString } from "@/lib/format";
import { cn } from "@/lib/utils";

export type TokenAmountInputProps = {
  /** raw text value (controlled) */
  value: string;
  /** called on every edit with the text and its parsed fixed-point value (undefined if empty/invalid) */
  onChange: (text: string, parsed: bigint | undefined) => void;
  /** token decimals: 6 for USDC, 18 for asset tokens */
  decimals: number;
  /** upper bound (balance / headroom); enables the MAX button and the "exceeds" validation */
  max?: bigint;
  /** label for `max` in error text, e.g. "balance" */
  maxLabel?: string;
  /** ticker shown at the right edge */
  symbol?: string;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  /** extra error from the caller (e.g. "Exceeds max borrow") */
  error?: string;
  className?: string;
};

/** Validation message for the current text, or undefined if fine/empty. */
export function validateAmount(text: string, decimals: number, max?: bigint, maxLabel = "balance"): string | undefined {
  if (text.trim() === "") return undefined;
  const parsed = parseUnitsStrict(text, decimals);
  if (parsed === undefined) {
    return /^\d*\.\d*$/.test(text.trim().replace(/,/g, ""))
      ? `Max ${decimals} decimal places`
      : "Enter a valid number";
  }
  if (max !== undefined && parsed > max) return `Exceeds ${maxLabel} (${formatFixed(max, decimals, 4)})`;
  return undefined;
}

/**
 * Decimal input with MAX button + inline validation. Callers use `parsed` and require it to be > 0n.
 * Label above (14/500), 44px control, unit (13 muted) and MAX (tonal secondary, 44 below md, 32 from md) inside the field, error under at 14 in danger.
 */
export function TokenAmountInput({
  value, onChange, decimals, max, maxLabel, symbol, label, placeholder = "0.00", disabled, error, className,
}: TokenAmountInputProps) {
  const id = useId();
  const noteId = `${id}-error`;
  const problem = error ?? validateAmount(value, decimals, max, maxLabel);

  return (
    <div className={cn("space-y-2", className)}>
      {label && <Label htmlFor={id}>{label}</Label>}
      <div className="relative">
        <Input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          value={value}
          disabled={disabled}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? noteId : undefined}
          className={cn("tabular-nums", max !== undefined ? "pr-32" : symbol ? "pr-20" : undefined)}
          onChange={(e) => onChange(e.target.value, parseUnitsStrict(e.target.value, decimals))}
        />
        <div className="absolute inset-y-0 right-1.5 flex items-center gap-2">
          {symbol && <span className="text-xs font-medium text-muted-foreground">{symbol}</span>}
          {max !== undefined && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="md:h-8 md:px-3"
              disabled={disabled || max === 0n}
              onClick={() => onChange(toInputString(max, decimals), max)}
            >
              MAX
            </Button>
          )}
        </div>
      </div>
      {problem && (
        <p id={noteId} className="text-sm text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}
