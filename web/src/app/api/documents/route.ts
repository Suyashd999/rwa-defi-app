import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  MAX_DOCUMENT_BYTES,
  MAX_REQUEST_BYTES,
  STORE_MAX_BYTES,
  STORE_MAX_FILES,
  detectDocumentKind,
  kindMatchesDeclared,
} from "@/lib/documents";

import { bumpStoreStats, storeDir, storeStats } from "./store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function exists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw err;
  }
}

/** Log only an error code: never file content, names supplied by the client, or client IPs. */
function logFailure(err: unknown): void {
  const code = (err as NodeJS.ErrnoException)?.code ?? "UNKNOWN";
  console.error(`[documents] storage failed: ${code}`);
}

/**
 * POST /api/documents (multipart, field `file`): stores a PDF / PNG / JPEG <= 5 MB under `<sha256>.<ext>`.
 * Demo storage only: no authentication, every stored document is publicly downloadable.
 */
export async function POST(req: Request): Promise<Response> {
  const lenHeader = req.headers.get("content-length");
  if (lenHeader === null) return json(411, { error: "content-length required" });
  const declared = Number(lenHeader);
  if (!Number.isFinite(declared) || declared < 0) return json(400, { error: "bad content-length" });
  if (declared > MAX_REQUEST_BYTES) return json(413, { error: "max 5 MB" });

  const dir = storeDir();
  try {
    const stats = await storeStats(dir);
    if (stats.files >= STORE_MAX_FILES || stats.bytes >= STORE_MAX_BYTES) return json(507, { error: "document store full" });
  } catch (err) {
    logFailure(err);
    return json(500, { error: "storage failed" });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    // Malformed multipart body: a client error, reported as such (no server-side state involved).
    return json(400, { error: "file field required" });
  }
  const file = form.get("file");
  if (!(file instanceof File)) return json(400, { error: "file field required" });
  if (file.size < 1 || file.size > MAX_DOCUMENT_BYTES) return json(413, { error: "max 5 MB" });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = detectDocumentKind(bytes);
  if (!kind || !kindMatchesDeclared(kind, file.type)) return json(415, { error: "only PDF, PNG or JPEG" });

  const hex = createHash("sha256").update(bytes).digest("hex");
  const finalPath = path.join(dir, `${hex}.${kind.ext}`);
  const body = { hash: `0x${hex}`, size: bytes.length, contentType: kind.contentType };

  try {
    await mkdir(dir, { recursive: true });
    if (await exists(finalPath)) return json(200, { ...body, existed: true });
    const tmp = path.join(dir, `${hex}.${kind.ext}.${randomUUID()}.tmp`);
    await writeFile(tmp, bytes, { flag: "wx" });
    if (await exists(finalPath)) {
      await unlink(tmp);
      return json(200, { ...body, existed: true });
    }
    await rename(tmp, finalPath);
    bumpStoreStats(dir, bytes.length);
    return json(200, { ...body, existed: false });
  } catch (err) {
    logFailure(err);
    return json(500, { error: "storage failed" });
  }
}
