/**
 * Demo document storage: shared constants and pure validation (used by the API routes and the browser).
 * Production would use IPFS / S3 with access control, malware scanning and rate limiting (spec 5).
 */
import type { Hex } from "viem";

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024; // 5,242,880
/** Upper bound on the whole multipart request (file + form overhead). */
export const MAX_REQUEST_BYTES = MAX_DOCUMENT_BYTES + 64 * 1024;
export const STORE_MAX_FILES = 1_000;
export const STORE_MAX_BYTES = 500 * 1024 * 1024;

export const DEMO_STORAGE_NOTICE =
  "Demo storage: all uploaded documents are publicly downloadable. Use fictitious documents only.";

export type DocumentKind = { contentType: "application/pdf" | "image/png" | "image/jpeg"; ext: "pdf" | "png" | "jpg" };

export const DOCUMENT_KINDS: readonly DocumentKind[] = [
  { contentType: "application/pdf", ext: "pdf" },
  { contentType: "image/png", ext: "png" },
  { contentType: "image/jpeg", ext: "jpg" },
];

export const ALLOWED_CONTENT_TYPES = DOCUMENT_KINDS.map((k) => k.contentType) as readonly string[];
/** `accept` attribute for file inputs. */
export const DOCUMENT_ACCEPT = "application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg";

const MAGIC: Record<DocumentKind["ext"], readonly number[]> = {
  pdf: [0x25, 0x50, 0x44, 0x46, 0x2d], // %PDF-
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  jpg: [0xff, 0xd8, 0xff],
};

/** Detect the file type from its magic bytes only. */
export function detectDocumentKind(bytes: Uint8Array): DocumentKind | undefined {
  for (const kind of DOCUMENT_KINDS) {
    const sig = MAGIC[kind.ext];
    if (bytes.length >= sig.length && sig.every((b, i) => bytes[i] === b)) return kind;
  }
  return undefined;
}

/** Declared MIME type and magic bytes must agree. */
export function kindMatchesDeclared(kind: DocumentKind | undefined, declared: string): boolean {
  return !!kind && kind.contentType === declared.toLowerCase();
}

const HASH_RE = /^0x[0-9a-f]{64}$/;

/** Lowercase `0x` + 64 hex, else undefined. Rejects anything that could act as a path segment. */
export function normalizeDocumentHash(input: string | undefined | null): Hex | undefined {
  if (typeof input !== "string") return undefined;
  const h = input.trim().toLowerCase();
  return HASH_RE.test(h) ? (h as Hex) : undefined;
}

/** Strict: already lowercase `0x` + 64 hex, no whitespace. */
export function isValidDocumentHash(input: string | undefined | null): input is Hex {
  return typeof input === "string" && HASH_RE.test(input);
}

/** Final stored file name: `<64 hex>.<ext>` (temp files never match). */
export const STORED_FILE_RE = /^[0-9a-f]{64}\.(pdf|png|jpg)$/;

export const CONTENT_TYPE_BY_EXT: Record<DocumentKind["ext"], DocumentKind["contentType"]> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
};

/** Browser pre-check before uploading (same limits as the server). Returns an error message or undefined. */
export function precheckDocument(file: { size: number; type: string }): string | undefined {
  if (file.size <= 0) return "The file is empty.";
  if (file.size > MAX_DOCUMENT_BYTES) return "max 5 MB";
  if (!ALLOWED_CONTENT_TYPES.includes(file.type.toLowerCase())) return "only PDF, PNG or JPEG";
  return undefined;
}

export function documentUrl(hash: Hex): string {
  return `/api/documents/${hash}`;
}
