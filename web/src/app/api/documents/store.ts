/**
 * Demo document store on local disk (server only). Filenames derive only from the sha256 hash.
 * Production: IPFS / S3 with access control, malware scanning, rate limiting and retention (spec 5).
 */
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import { STORED_FILE_RE } from "@/lib/documents";

/** Read at call time so tests (and operators) can point DOCUMENT_STORE_DIR elsewhere. */
export function storeDir(): string {
  const configured = process.env.DOCUMENT_STORE_DIR?.trim();
  return configured ? path.resolve(configured) : path.join(process.cwd(), ".data", "documents");
}

type Stats = { files: number; bytes: number; at: number };
const STATS_TTL_MS = 10_000;
const statsCache = new Map<string, Stats>();

/** File count / bytes of final (non-temp) documents, cached 10 s per directory. Missing dir = empty. */
export async function storeStats(dir: string, nowMs: number = Date.now()): Promise<{ files: number; bytes: number }> {
  const hit = statsCache.get(dir);
  if (hit && nowMs - hit.at < STATS_TTL_MS) return hit;
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    names = [];
  }
  let files = 0;
  let bytes = 0;
  for (const name of names) {
    if (!STORED_FILE_RE.test(name)) continue;
    const s = await stat(path.join(dir, name));
    files += 1;
    bytes += s.size;
  }
  const out = { files, bytes, at: nowMs };
  statsCache.set(dir, out);
  return out;
}

/** Invalidate after a write so the cap reflects new files within the same 10 s window. */
export function bumpStoreStats(dir: string, addedBytes: number): void {
  const hit = statsCache.get(dir);
  if (hit) statsCache.set(dir, { ...hit, files: hit.files + 1, bytes: hit.bytes + addedBytes });
}

export function resetStoreStatsCache(): void {
  statsCache.clear();
}
