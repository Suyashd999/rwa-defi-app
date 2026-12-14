"use client";

import { useId, useState } from "react";
import { CircleAlert, CircleCheck, FileText, Upload } from "lucide-react";
import type { Hex } from "viem";

import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { documentUrl, useDocumentUpload, useDocumentVerification } from "@/hooks/use-documents";
import { DEMO_STORAGE_NOTICE, DOCUMENT_ACCEPT } from "@/lib/documents";
import { shortHash } from "@/lib/format";
import { cn } from "@/lib/utils";

const VERIFY_TEXT = {
  match: { text: "Hash matches on-chain record", cls: "bg-emerald-500/15 text-emerald-400" },
  mismatch: { text: "MISMATCH", cls: "bg-red-500/15 text-red-400" },
  missing: { text: "File missing from demo storage", cls: "bg-amber-500/15 text-amber-400" },
  error: { text: "Could not verify the file", cls: "bg-amber-500/15 text-amber-400" },
} as const;

export function DocumentVerificationBadge({ hash }: { hash: Hex }) {
  const { result, isLoading } = useDocumentVerification(hash);
  if (isLoading || !result) return <Badge variant="outline" className="font-normal">Verifying…</Badge>;
  const v = VERIFY_TEXT[result];
  return <Badge data-testid="document-verification" className={v.cls}>{v.text}</Badge>;
}

/** Link to the stored document (new tab) + sha256, optionally with the hash verification badge. */
export function DocumentLink({ hash, showVerify, label = "Document", className }: { hash: Hex; showVerify?: boolean; label?: string; className?: string }) {
  if (/^0x0{64}$/i.test(hash)) return <span className={cn("text-muted-foreground", className)}>No document</span>;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-2", className)}>
      <a href={documentUrl(hash)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-emerald-400 hover:underline">
        <FileText className="size-3.5" aria-hidden />
        {label}
      </a>
      <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs" title={`sha256 ${hash}`}>
        sha256 {shortHash(hash, 6)}
      </code>
      {showVerify && <DocumentVerificationBadge hash={hash} />}
    </span>
  );
}

/**
 * File input that uploads to /api/documents, verifies the returned sha256 locally and reports it via
 * `onUploaded`. Shows the demo-storage notice under the control (spec 5).
 */
export function DocumentUploadField({
  label, onUploaded, disabled, className,
}: { label: string; onUploaded: (doc: { hash: Hex; size: number; contentType: string }) => void; disabled?: boolean; className?: string }) {
  const id = useId();
  const { upload, isUploading, error } = useDocumentUpload();
  const [done, setDone] = useState<{ hash: Hex; name: string } | null>(null);

  async function onFile(file: File | undefined) {
    setDone(null);
    if (!file) return;
    const res = await upload(file);
    if (res) {
      setDone({ hash: res.hash, name: file.name });
      onUploaded(res);
    }
  }

  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      <input
        id={id}
        type="file"
        accept={DOCUMENT_ACCEPT}
        disabled={disabled || isUploading}
        onChange={(e) => void onFile(e.target.files?.[0])}
        className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-sm file:text-secondary-foreground"
      />
      {isUploading && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Upload className="size-3.5 animate-pulse" aria-hidden /> Uploading and hashing…
        </p>
      )}
      {done && (
        <p className="flex flex-wrap items-center gap-1 text-xs text-emerald-400" data-testid="document-uploaded">
          <CircleCheck className="size-3.5" aria-hidden /> Uploaded {done.name}: sha256
          <code className="font-mono" title={done.hash}>{shortHash(done.hash, 8)}</code>
        </p>
      )}
      {error && (
        <p className="flex items-center gap-1 text-xs text-red-400" role="alert">
          <CircleAlert className="size-3.5" aria-hidden /> {error}
        </p>
      )}
      <p className="text-xs text-muted-foreground">PDF, PNG or JPEG, max 5 MB. {DEMO_STORAGE_NOTICE}</p>
    </div>
  );
}
