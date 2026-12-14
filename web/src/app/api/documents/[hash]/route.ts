import { readFile } from "node:fs/promises";
import path from "node:path";

import { CONTENT_TYPE_BY_EXT, normalizeDocumentHash, type DocumentKind } from "@/lib/documents";

import { storeDir } from "../store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EXTS: readonly DocumentKind["ext"][] = ["pdf", "png", "jpg"];

/** GET /api/documents/<0x + 64 hex>: serves the stored file with a sandbox CSP (no script on the app origin). */
export async function GET(_req: Request, { params }: { params: Promise<{ hash: string }> }): Promise<Response> {
  const { hash } = await params;
  let raw: string;
  try {
    raw = decodeURIComponent(hash ?? "");
  } catch {
    // Malformed percent-encoding is a client error.
    return Response.json({ error: "bad hash" }, { status: 400 });
  }
  const h = normalizeDocumentHash(raw);
  if (!h) return Response.json({ error: "bad hash" }, { status: 400 });
  const hex = h.slice(2); // validated: exactly 64 lowercase hex chars, cannot traverse paths
  const dir = storeDir();

  for (const ext of EXTS) {
    const name = `${hex}.${ext}`;
    let bytes: Buffer;
    try {
      bytes = await readFile(path.join(dir, name));
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT") continue;
      console.error(`[documents] read failed: ${code ?? "UNKNOWN"}`);
      return Response.json({ error: "storage failed" }, { status: 500 });
    }
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": CONTENT_TYPE_BY_EXT[ext],
        "Content-Disposition": `inline; filename="${name}"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
        "Cache-Control": "private, max-age=31536000, immutable",
        "Content-Length": String(bytes.length),
      },
    });
  }
  return Response.json({ error: "not found" }, { status: 404 });
}
