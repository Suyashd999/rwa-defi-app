"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { shortHash } from "@/lib/format";

/** Short monospace hash with a copy-to-clipboard button (full value in the tooltip / copied text). */
export function CopyHash({ value, chars = 8 }: { value: string; chars?: number }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1_500);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  }

  return (
    <span className="inline-flex items-center gap-1">
      <code className="rounded-md border border-border bg-card px-1.5 py-0.5 font-mono text-xs" title={value}>
        {shortHash(value, chars)}
      </code>
      <Button type="button" size="icon-xs" variant="ghost" aria-label="Copy hash" onClick={() => void copy()}>
        {copied ? <Check className="text-positive" /> : <Copy />}
      </Button>
    </span>
  );
}
