"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { bytesToHex, type Hex } from "viem";

import {
  detectDocumentKind,
  documentUrl as documentUrlOf,
  kindMatchesDeclared,
  normalizeDocumentHash,
  precheckDocument,
} from "@/lib/documents";

/** `/api/documents/<hash>` */
export function documentUrl(hash: Hex): string {
  return documentUrlOf(hash);
}

async function sha256Hex(bytes: ArrayBuffer): Promise<Hex> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return bytesToHex(new Uint8Array(digest));
}

type UploadOk = { hash: Hex; size: number; contentType: string };

/**
 * Uploads a work-order / profile document to the demo store. Checks type and size in the browser first,
 * hashes locally (sha256) and fails if the server's hash differs ("Upload integrity check failed").
 */
export function useDocumentUpload(): { upload(file: File): Promise<UploadOk | null>; isUploading: boolean; error: string | null } {
  const [isUploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = useCallback(async (file: File): Promise<UploadOk | null> => {
    setError(null);
    const pre = precheckDocument(file);
    if (pre) {
      setError(pre === "max 5 MB" ? "File too large (max 5 MB)." : pre === "only PDF, PNG or JPEG" ? "Only PDF, PNG or JPEG files are accepted." : pre);
      return null;
    }
    setUploading(true);
    try {
      const bytes = await file.arrayBuffer();
      const kind = detectDocumentKind(new Uint8Array(bytes.slice(0, 16)));
      if (!kindMatchesDeclared(kind, file.type)) {
        setError("The file content does not match a PDF, PNG or JPEG.");
        return null;
      }
      const localHash = await sha256Hex(bytes);
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/documents", { method: "POST", body });
      const json = (await res.json().catch(() => ({}))) as { hash?: string; size?: number; contentType?: string; error?: string };
      if (!res.ok) {
        setError(`Upload failed: ${json.error ?? `HTTP ${res.status}`}`);
        return null;
      }
      const serverHash = normalizeDocumentHash(json.hash);
      if (!serverHash || serverHash !== localHash) {
        setError("Upload integrity check failed");
        return null;
      }
      return { hash: serverHash, size: json.size ?? file.size, contentType: json.contentType ?? file.type };
    } catch (err) {
      setError(`Upload failed: ${err instanceof Error ? err.message : "network error"}`);
      return null;
    } finally {
      setUploading(false);
    }
  }, []);

  return { upload, isUploading, error };
}

/** Downloads the stored file and recomputes its sha256 against the on-chain hash. */
export function useDocumentVerification(hash: Hex | undefined): {
  result: "match" | "mismatch" | "missing" | "error" | undefined; isLoading: boolean;
} {
  const h = normalizeDocumentHash(hash);
  const q = useQuery({
    queryKey: ["document-verify", h],
    enabled: !!h,
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<"match" | "mismatch" | "missing" | "error"> => {
      const res = await fetch(documentUrlOf(h as Hex));
      if (res.status === 404) return "missing";
      if (!res.ok) return "error";
      const got = await sha256Hex(await res.arrayBuffer());
      return got === h ? "match" : "mismatch";
    },
  });
  return { result: q.isError ? "error" : q.data, isLoading: !!h && q.isLoading };
}
