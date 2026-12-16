"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useDeployment } from "@/hooks/use-deployment";
import { personaOf } from "@/lib/demo-wallets";
import { shortAddr } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Short address + demo persona (31337 only) + copy button. Full address in the title.
 * `compact` hides the persona label visually (kept as the chip title and sr-only text). */
export function AddressLabel({ address, className, showPersona = true, compact = false }: { address: string | null | undefined; className?: string; showPersona?: boolean; compact?: boolean }) {
  const { chainId } = useDeployment();
  const [copied, setCopied] = useState(false);
  if (!address) return <span className={cn("text-muted-foreground", className)}>—</span>;
  const persona = showPersona ? personaOf(address, chainId) : undefined;

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1_500);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  }

  const hidePersona = compact && !!persona;
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      <code className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs whitespace-nowrap" title={hidePersona ? `${persona}: ${address}` : address}>
        {shortAddr(address)}
      </code>
      {persona && <span className={hidePersona ? "sr-only" : "text-xs text-muted-foreground"}>{persona}</span>}
      <Button type="button" size="icon-xs" variant="ghost" aria-label="Copy address" onClick={() => void copy(address)}>
        {copied ? <Check className="text-positive" /> : <Copy />}
      </Button>
    </span>
  );
}
