"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useDeployment } from "@/hooks/use-deployment";
import { personaOf } from "@/lib/demo-wallets";
import { shortAddr } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Short address + demo persona (31337 only) + copy button. Full address in the title. */
export function AddressLabel({ address, className, showPersona = true }: { address: string | null | undefined; className?: string; showPersona?: boolean }) {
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

  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs" title={address}>
        {shortAddr(address)}
      </code>
      {persona && <span className="text-xs text-muted-foreground">{persona}</span>}
      <Button type="button" size="icon-xs" variant="ghost" aria-label="Copy address" onClick={() => void copy(address)}>
        {copied ? <Check className="text-emerald-400" /> : <Copy />}
      </Button>
    </span>
  );
}
