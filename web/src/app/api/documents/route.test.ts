import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  MAX_DOCUMENT_BYTES,
  MAX_REQUEST_BYTES,
  detectDocumentKind,
  isValidDocumentHash,
  kindMatchesDeclared,
  normalizeDocumentHash,
  precheckDocument,
} from "@/lib/documents";

import { GET } from "./[hash]/route";
import { POST } from "./route";
import { resetStoreStatsCache } from "./store";

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0x45, 0x4f, 0x46]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const sha = (b: Uint8Array) => `0x${createHash("sha256").update(b).digest("hex")}`;

/** Multipart request with an honest content-length (as browsers send for FormData). */
async function uploadRequest(bytes: Uint8Array, type: string, opts: { contentLength?: string | null } = {}): Promise<Request> {
  const fd = new FormData();
  fd.append("file", new File([new Uint8Array(bytes)], "upload.bin", { type }));
  const probe = new Request("http://localhost/api/documents", { method: "POST", body: fd });
  const body = new Uint8Array(await probe.arrayBuffer());
  const headers = new Headers({ "content-type": probe.headers.get("content-type") ?? "" });
  const len = opts.contentLength === undefined ? String(body.length) : opts.contentLength;
  if (len !== null) headers.set("content-length", len);
  return new Request("http://localhost/api/documents", { method: "POST", body, headers });
}

const get = (hash: string) => GET(new Request(`http://localhost/api/documents/${hash}`), { params: Promise.resolve({ hash }) });

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "rwa-docs-"));
  process.env.DOCUMENT_STORE_DIR = dir;
  resetStoreStatsCache();
});
afterEach(async () => {
  delete process.env.DOCUMENT_STORE_DIR;
  await rm(dir, { recursive: true, force: true });
});

describe("document helpers", () => {
  it("detects types by magic bytes and requires the declared type to agree", () => {
    expect(detectDocumentKind(PDF)?.ext).toBe("pdf");
    expect(detectDocumentKind(PNG)?.ext).toBe("png");
    expect(detectDocumentKind(JPG)?.ext).toBe("jpg");
    expect(detectDocumentKind(new Uint8Array([1, 2, 3]))).toBeUndefined();
    expect(kindMatchesDeclared(detectDocumentKind(PDF), "application/pdf")).toBe(true);
    expect(kindMatchesDeclared(detectDocumentKind(PDF), "image/png")).toBe(false);
  });

  it("validates document hashes strictly (no traversal, exact length)", () => {
    const h = `0x${"ab".repeat(32)}`;
    expect(isValidDocumentHash(h)).toBe(true);
    expect(isValidDocumentHash(h.toUpperCase())).toBe(false);
    expect(normalizeDocumentHash(`0x${"AB".repeat(32)}`)).toBe(h);
    expect(normalizeDocumentHash(`${h}0`)).toBeUndefined();
    expect(normalizeDocumentHash("../../etc/passwd")).toBeUndefined();
    expect(normalizeDocumentHash(`0x${"ab".repeat(31)}/.`)).toBeUndefined();
    expect(normalizeDocumentHash(undefined)).toBeUndefined();
  });

  it("prechecks size and type in the browser", () => {
    expect(precheckDocument({ size: 0, type: "application/pdf" })).toBe("The file is empty.");
    expect(precheckDocument({ size: MAX_DOCUMENT_BYTES + 1, type: "application/pdf" })).toBe("max 5 MB");
    expect(precheckDocument({ size: 10, type: "text/html" })).toBe("only PDF, PNG or JPEG");
    expect(precheckDocument({ size: 10, type: "image/jpeg" })).toBeUndefined();
  });
});

describe("POST /api/documents", () => {
  it("stores a PDF under its sha256 and is idempotent", async () => {
    const res = await POST(await uploadRequest(PDF, "application/pdf"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ hash: sha(PDF), size: PDF.length, contentType: "application/pdf", existed: false });
    expect(await readdir(dir)).toEqual([`${sha(PDF).slice(2)}.pdf`]);
    const again = await (await POST(await uploadRequest(PDF, "application/pdf"))).json();
    expect(again.existed).toBe(true);
  });

  it("rejects a request without content-length (chunked) with 411", async () => {
    const res = await POST(await uploadRequest(PDF, "application/pdf", { contentLength: null }));
    expect(res.status).toBe(411);
    expect(await res.json()).toEqual({ error: "content-length required" });
  });

  it("rejects a declared content-length above the limit with 413 before parsing", async () => {
    const res = await POST(await uploadRequest(PDF, "application/pdf", { contentLength: String(MAX_REQUEST_BYTES + 1) }));
    expect(res.status).toBe(413);
  });

  it("rejects a file above 5 MB with an honest header with 413", async () => {
    const big = new Uint8Array(MAX_DOCUMENT_BYTES + 1);
    big.set(PDF);
    const res = await POST(await uploadRequest(big, "application/pdf"));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "max 5 MB" });
  });

  it("rejects a type / magic mismatch with 415", async () => {
    const res = await POST(await uploadRequest(PNG, "application/pdf"));
    expect(res.status).toBe(415);
    const html = await POST(await uploadRequest(new TextEncoder().encode("<html></html>"), "text/html"));
    expect(html.status).toBe(415);
  });

  it("requires the file field", async () => {
    const fd = new FormData();
    fd.append("other", "x");
    const probe = new Request("http://localhost/api/documents", { method: "POST", body: fd });
    const body = new Uint8Array(await probe.arrayBuffer());
    const req = new Request("http://localhost/api/documents", {
      method: "POST", body, headers: { "content-type": probe.headers.get("content-type") ?? "", "content-length": String(body.length) },
    });
    expect((await POST(req)).status).toBe(400);
  });

  it("answers 507 when the store is full", async () => {
    for (let i = 0; i < 1_000; i++) await writeFile(path.join(dir, `${i.toString(16).padStart(64, "0")}.pdf`), "x");
    resetStoreStatsCache();
    const res = await POST(await uploadRequest(PDF, "application/pdf"));
    expect(res.status).toBe(507);
    expect(await res.json()).toEqual({ error: "document store full" });
  });
});

describe("GET /api/documents/[hash]", () => {
  it("serves the file with the sandbox CSP and nosniff", async () => {
    await POST(await uploadRequest(PDF, "application/pdf"));
    const res = await get(sha(PDF));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-disposition")).toBe(`inline; filename="${sha(PDF).slice(2)}.pdf"`);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PDF);
  });

  it("accepts uppercase hex, rejects bad hashes and traversal, 404s unknown", async () => {
    await POST(await uploadRequest(PNG, "image/png"));
    expect((await get(sha(PNG).toUpperCase().replace("0X", "0x"))).status).toBe(200);
    expect((await get("..%2F..%2Fetc%2Fpasswd")).status).toBe(400);
    expect((await get("%E0%A4%A")).status).toBe(400);
    expect((await get("0x1234")).status).toBe(400);
    expect((await get(`0x${"cd".repeat(32)}`)).status).toBe(404);
  });
});
