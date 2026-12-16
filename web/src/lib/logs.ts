/**
 * Chunked eth_getLogs with raw topic filters (no indexer). Topic filters allow OR-lists, which viem's
 * typed getLogs cannot express across several events. Pure apart from the client passed in.
 */
import { formatLog, numberToHex, pad, type Address, type Hex, type Log, type PublicClient } from "viem";

/**
 * Default eth_getLogs span. Anvil (31337) and most RPCs accept it; the public Base Sepolia RPC only allows 200
 * blocks, which getLogsChunked learns from the first rejection (see "adaptive range" below).
 */
export const LOG_CHUNK = 9_000n;
export const LOG_PARALLEL = 4;
/** Concurrency once an endpoint is known to be range-limited or rate-limited. */
export const LOG_PARALLEL_LIMITED = 2;
/** Span assumed when a range error does not say what the limit is. */
export const FALLBACK_RANGE = 200n;
/** Backoff for 429 / rate-limit errors: base * 2^n, at most MAX_TRIES requests (waits: 300, 600, 1200 ms). */
export const BACKOFF_BASE_MS = 300;
export const BACKOFF_MAX_TRIES = 4;

export type TopicFilter = (Hex | Hex[] | null)[];

/**
 * Run `fn` over `items` with bounded concurrency. `limit` may be a function: it is re-read before each item and
 * workers beyond the current limit retire (the limit may only shrink mid-run; worker 0 always continues).
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number | (() => number), fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const current = () => Math.max(1, typeof limit === "function" ? limit() : limit);
  const workers = Array.from({ length: Math.min(current(), items.length) }, async (_, w) => {
    while (next < items.length && w < current()) {
      const i = next++;
      out[i] = await fn(items[i] as T);
    }
  });
  await Promise.all(workers);
  return out;
}

export function blockRanges(from: bigint, to: bigint, chunk = LOG_CHUNK): Array<[bigint, bigint]> {
  const out: Array<[bigint, bigint]> = [];
  for (let s = from; s <= to; s += chunk) {
    const e = s + chunk - 1n;
    out.push([s, e > to ? to : e]);
  }
  return out;
}

/** 32-byte topic for an indexed uint256 / address value. */
export function topicOf(value: bigint | Address): Hex {
  return typeof value === "bigint" ? pad(numberToHex(value), { size: 32 }) : (pad(value.toLowerCase() as Hex, { size: 32 }));
}

/** Split `items` into groups of `size` (topic OR-lists are batched to keep RPC requests small). */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

type RpcLog = Parameters<typeof formatLog>[0];

/* ------------------------------------------------------- adaptive range */

export type LogsErrorKind =
  | { kind: "range"; limit?: bigint }
  | { kind: "rate" }
  | { kind: "other" };

/** Every message / status / code reachable from an error (viem wraps the RPC error several levels deep). */
function errorFacts(err: unknown): { text: string; status?: number; code?: number } {
  const parts: string[] = [];
  let status: number | undefined;
  let code: number | undefined;
  let cur: unknown = err;
  for (let depth = 0; cur && typeof cur === "object" && depth < 8; depth++) {
    const e = cur as { message?: unknown; shortMessage?: unknown; details?: unknown; status?: unknown; code?: unknown; cause?: unknown };
    for (const v of [e.shortMessage, e.details, e.message]) if (typeof v === "string") parts.push(v);
    if (status === undefined && typeof e.status === "number") status = e.status;
    if (code === undefined && typeof e.code === "number") code = e.code;
    cur = e.cause;
  }
  if (typeof err === "string") parts.push(err);
  return { text: parts.join(" | "), status, code };
}

const RANGE_LIMIT_RE = /limited to a (\d+) range/i;
const RANGE_GENERIC_RE = /block range|range is too large|query returned more than/i;
const RATE_RE = /rate.?limit|too many requests|\b429\b/i;

/** Parse the allowed block span out of a provider message, e.g. "eth_getLogs is limited to a 200 range". */
export function parseRangeLimit(message: string): bigint | undefined {
  const m = RANGE_LIMIT_RE.exec(message);
  if (!m?.[1]) return undefined;
  const n = BigInt(m[1]);
  return n > 0n ? n : undefined;
}

/** Classify an eth_getLogs failure: range too wide (413, -32614, ...), rate limited (429), or anything else. */
export function classifyLogsError(err: unknown): LogsErrorKind {
  const { text, status, code } = errorFacts(err);
  const limit = parseRangeLimit(text);
  if (limit !== undefined) return { kind: "range", limit };
  if (status === 429 || RATE_RE.test(text)) return { kind: "rate" };
  if (status === 413 || code === -32614 || RANGE_GENERIC_RE.test(text)) return { kind: "range" };
  return { kind: "other" };
}

/**
 * Span to retry with after a range rejection of `width` blocks. A parsed provider limit wins; otherwise
 * FALLBACK_RANGE. Always strictly smaller than `width` (halved when needed) so the retry makes progress;
 * undefined when a single block is already rejected.
 */
export function nextChunkSize(width: bigint, limit?: bigint): bigint | undefined {
  if (width <= 1n) return undefined;
  const wanted = limit ?? FALLBACK_RANGE;
  if (wanted < width) return wanted;
  return width / 2n > 0n ? width / 2n : undefined;
}

/** Re-split a failed [from, to] range into spans of `size` (same shape as blockRanges). */
export function resplitRange(from: bigint, to: bigint, size: bigint): Array<[bigint, bigint]> {
  return blockRanges(from, to, size);
}

/** Wait times between attempts: base, 2x, 4x ... for (maxTries - 1) retries. */
export function backoffSchedule(maxTries = BACKOFF_MAX_TRIES, base = BACKOFF_BASE_MS): number[] {
  return Array.from({ length: Math.max(0, maxTries - 1) }, (_, i) => base * 2 ** i);
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Per endpoint (chainId + transport URL): learned max span and whether it has rate-limited us.
 * `key` (when set) persists a learned span to localStorage; `verified` means a wide request already succeeded;
 * `probe` is the in-flight request that decides which (see fetchRangeAdaptive).
 */
type EndpointState = { chunk?: bigint; rateLimited: boolean; key?: string; verified?: boolean; probe?: Promise<void> };
const endpoints = new Map<string, EndpointState>();

export function endpointKey(client: PublicClient): string {
  const url = (client.transport as { url?: unknown } | undefined)?.url;
  return `${client.chain?.id ?? 0}|${typeof url === "string" ? url : ""}`;
}

/* ---------------------------------------------- persisted learned span */

const SPAN_STORAGE_PREFIX = "rwa.logSpan.";
let warnedStorage = false;

/** localStorage key for an endpointKey: "rwa.logSpan.<chainId>.<url>". */
export function spanStorageKey(key: string): string {
  return SPAN_STORAGE_PREFIX + key.replace("|", ".");
}

function warnStorageOnce(action: string, err: unknown): void {
  if (warnedStorage) return;
  warnedStorage = true;
  console.warn(`Log span ${action} unavailable (localStorage); continuing without persistence.`, errorFacts(err).text.slice(0, 200));
}

/** Persisted span for an endpoint, or undefined (SSR, no storage, storage error, garbage, or not below the default). */
export function readPersistedSpan(key: string): bigint | undefined {
  try {
    if (typeof localStorage === "undefined") return undefined;
    const raw = localStorage.getItem(spanStorageKey(key));
    if (raw === null || !/^\d{1,15}$/.test(raw)) return undefined;
    const n = BigInt(raw);
    return n > 0n && n < LOG_CHUNK ? n : undefined;
  } catch (err) {
    warnStorageOnce("read", err); // storage blocked / quota: non-fatal, the span is simply re-learned
    return undefined;
  }
}

/** Persist a learned span. Only values below the default are ever stored. */
export function persistSpan(key: string, span: bigint): void {
  if (span <= 0n || span >= LOG_CHUNK) return;
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(spanStorageKey(key), span.toString());
  } catch (err) {
    warnStorageOnce("write", err); // non-fatal: the span is re-learned next load
  }
}

function stateFor(key: string): EndpointState {
  let st = endpoints.get(key);
  if (!st) {
    st = { rateLimited: false, key, chunk: readPersistedSpan(key) };
    endpoints.set(key, st);
  }
  return st;
}

/** Run `fn`, retrying on rate-limit errors with exponential backoff; flags `state.rateLimited` on the first 429. */
export async function withBackoff<T>(
  fn: () => Promise<T>,
  state: { rateLimited: boolean },
  sleep: (ms: number) => Promise<void> = realSleep,
): Promise<T> {
  const waits = backoffSchedule();
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (classifyLogsError(err).kind !== "rate") throw err;
      state.rateLimited = true;
      const wait = waits[attempt];
      if (wait === undefined) throw err;
      await sleep(wait);
    }
  }
}

/**
 * Fetch one top-level range with a per-request fetcher. Uses the learned span; on a range rejection learns
 * the limit (smallest wins), persists it, re-splits the remainder of the range and carries on.
 *
 * Single-flight learning: while an endpoint has neither a learned span nor a successful wide request, only one
 * wide request (the probe) is in flight per endpoint; concurrent callers wait for it and then reuse the learned
 * span (or proceed at full width once it succeeded). Once a span is learned, any failure for a wider request
 * re-splits to it immediately, with no further probing. Pure apart from `request`/`sleep`/localStorage.
 */
export async function fetchRangeAdaptive<T>(
  state: EndpointState,
  from: bigint,
  to: bigint,
  request: (s: bigint, e: bigint) => Promise<T[]>,
  sleep: (ms: number) => Promise<void> = realSleep,
): Promise<T[]> {
  const out: T[] = [];
  let cursor = from;
  while (cursor <= to) {
    // Wait for an in-flight probe while wide requests are still unproven on this endpoint.
    while (state.chunk === undefined && !state.verified && state.probe && (to - cursor + 1n > FALLBACK_RANGE)) await state.probe;
    const span = state.chunk ?? LOG_CHUNK;
    const end = cursor + span - 1n > to ? to : cursor + span - 1n;
    const width = end - cursor + 1n;

    let release: (() => void) | undefined;
    if (state.chunk === undefined && !state.verified && !state.probe && width > FALLBACK_RANGE) {
      state.probe = new Promise<void>((resolve) => {
        release = () => {
          state.probe = undefined;
          resolve();
        };
      });
    }
    try {
      out.push(...(await withBackoff(() => request(cursor, end), state, sleep)));
      if (release && width > FALLBACK_RANGE) state.verified = true;
      cursor = end + 1n;
    } catch (err) {
      const c = classifyLogsError(err);
      if (c.kind !== "range") throw err;
      // Already learned (by us or a concurrent caller): re-split to it without re-learning.
      const learned = state.chunk;
      const next = learned !== undefined && learned < width ? learned : nextChunkSize(width, c.limit);
      if (next === undefined) throw err;
      if (state.chunk === undefined || next < state.chunk) {
        state.chunk = next;
        if (state.key) persistSpan(state.key, next);
      }
    } finally {
      release?.();
    }
  }
  return out;
}

/** Forget in-memory learned spans and rate-limit flags (tests). Persisted spans are re-read on next use. */
export function resetEndpointState(): void {
  endpoints.clear();
}

/**
 * All logs of `address` (one or several) matching `topics` between `from` and `to`, chunked by block range.
 * Adaptive: starts at LOG_CHUNK (9,000, unchanged on anvil), learns the endpoint's real span from range errors
 * (public Base Sepolia: 200), persists it in localStorage and reuses it for every later call and page load;
 * 429s back off and drop concurrency to 2.
 */
export async function getLogsChunked(
  client: PublicClient,
  params: { address: Address | Address[]; topics?: TopicFilter; fromBlock: bigint; toBlock: bigint },
): Promise<Log[]> {
  if (params.toBlock < params.fromBlock) return [];
  const state = stateFor(endpointKey(client));
  const ranges = blockRanges(params.fromBlock, params.toBlock, state.chunk ?? LOG_CHUNK);
  const parallel = () => (state.rateLimited || (state.chunk !== undefined && state.chunk < LOG_CHUNK) ? LOG_PARALLEL_LIMITED : LOG_PARALLEL);
  const perRange = await mapLimit(ranges, parallel, ([s, e]) =>
    fetchRangeAdaptive<Log>(state, s, e, async (from, to) => {
      const raw = (await client.request({
        method: "eth_getLogs",
        params: [{ address: params.address, topics: params.topics, fromBlock: numberToHex(from), toBlock: numberToHex(to) }],
      } as never)) as RpcLog[];
      return raw.map((l) => formatLog(l) as Log);
    }),
  );
  return perRange.flat();
}

/* ------------------------------------------- per-application start block */

/** Past this many blocks since deploy (or on any non-anvil chain) scans start at the application, not the deploy block. */
export const NARROW_MIN_SPAN = 20_000n;
export const START_MARGIN_BLOCKS = 5n;
const ANVIL_CHAIN_ID = 31_337;

export function shouldNarrowStart(chainId: number, deployBlock: bigint, head: bigint): boolean {
  return chainId !== ANVIL_CHAIN_ID || head - deployBlock > NARROW_MIN_SPAN;
}

type AppTimes = { id: bigint; revision: number; submittedAt: bigint };

/**
 * Chain timestamp before which nothing about `app` can have been logged, or undefined when unknown.
 * `submittedAt` is overwritten on every resubmit (AssetOnboarding.resubmit), so it is the ORIGINAL submission
 * time only for revision 1. For later revisions the safe bound is the latest original submission of an earlier
 * application (ids are assigned in block order). `submittedAt` of the current revision is exact for events that
 * can only follow the latest submit (see `currentRevisionStartTimestamp`).
 */
export function firstSubmissionLowerBound(app: AppTimes, all: readonly AppTimes[]): bigint | undefined {
  if (app.revision === 1) return app.submittedAt > 0n ? app.submittedAt : undefined;
  let best: bigint | undefined;
  for (const o of all) {
    if (o.id < app.id && o.revision === 1 && o.submittedAt > 0n && (best === undefined || o.submittedAt > best)) best = o.submittedAt;
  }
  return best;
}

/** For events of the application's CURRENT revision only (e.g. the latest dispute): its submittedAt. */
export function currentRevisionStartTimestamp(app: AppTimes): bigint | undefined {
  return app.submittedAt > 0n ? app.submittedAt : undefined;
}

/** First number in [lo, hi] with probe(n) >= ts; lo when probe(lo) >= ts; undefined when even probe(hi) < ts. */
export async function bisectFirstAtOrAfter(
  lo: bigint,
  hi: bigint,
  ts: bigint,
  probe: (n: bigint) => Promise<bigint>,
): Promise<bigint | undefined> {
  if (hi < lo) return undefined;
  if ((await probe(lo)) >= ts) return lo;
  if ((await probe(hi)) < ts) return undefined;
  let a = lo; // probe(a) < ts
  let b = hi; // probe(b) >= ts
  while (b - a > 1n) {
    const mid = a + (b - a) / 2n;
    if ((await probe(mid)) >= ts) b = mid;
    else a = mid;
  }
  return b;
}

const blockTsByNumber = new Map<string, bigint>();
const startBlockCache = new Map<string, bigint>();

/**
 * Block to start scanning from for events at or after chain time `ts`: first block with timestamp >= ts, minus a
 * safety margin, clamped to deployBlock. Falls back to deployBlock when narrowing is disabled (anvil, small span),
 * ts is unknown, or any lookup fails (logged, never thrown): the scan is then merely slower, not wrong.
 */
export async function scanStartBlock(
  client: PublicClient,
  chainId: number,
  deployBlock: bigint,
  head: bigint,
  ts: bigint | undefined,
): Promise<bigint> {
  if (ts === undefined || !shouldNarrowStart(chainId, deployBlock, head)) return deployBlock;
  const cacheKey = `${chainId}:${deployBlock}:${ts}`;
  const cached = startBlockCache.get(cacheKey);
  if (cached !== undefined) return cached;
  try {
    const state = stateFor(endpointKey(client));
    const probe = async (n: bigint): Promise<bigint> => {
      const k = `${chainId}:${n}`;
      const hit = blockTsByNumber.get(k);
      if (hit !== undefined) return hit;
      const block = await withBackoff(() => client.getBlock({ blockNumber: n }), state);
      blockTsByNumber.set(k, block.timestamp);
      return block.timestamp;
    };
    const found = await bisectFirstAtOrAfter(deployBlock, head, ts, probe);
    if (found === undefined) return deployBlock;
    const start = found - START_MARGIN_BLOCKS > deployBlock ? found - START_MARGIN_BLOCKS : deployBlock;
    startBlockCache.set(cacheKey, start);
    return start;
  } catch (err) {
    console.warn("Start-block lookup failed; scanning from the deploy block.", errorFacts(err).text.slice(0, 200));
    return deployBlock;
  }
}

/** Stable chronological order. */
export function byBlockAndIndex(a: { blockNumber: bigint; logIndex: number }, b: { blockNumber: bigint; logIndex: number }): number {
  if (a.blockNumber !== b.blockNumber) return a.blockNumber < b.blockNumber ? -1 : 1;
  return a.logIndex - b.logIndex;
}

/** tx hash -> sender, cached for the session (actor of events that do not carry the caller). */
const txFromCache = new Map<string, Address>();
/** block hash -> timestamp. */
const blockTsCache = new Map<string, bigint>();

export async function txSenders(client: PublicClient, chainId: number, hashes: readonly Hex[]): Promise<Map<string, Address>> {
  const missing = [...new Set(hashes)].filter((h) => !txFromCache.has(`${chainId}:${h}`));
  for (const group of chunk(missing, 20)) {
    await Promise.all(
      group.map(async (hash) => {
        const tx = await client.getTransaction({ hash });
        txFromCache.set(`${chainId}:${hash}`, tx.from);
      }),
    );
  }
  const out = new Map<string, Address>();
  for (const h of hashes) {
    const v = txFromCache.get(`${chainId}:${h}`);
    if (v) out.set(h, v);
  }
  return out;
}

/** Timestamps keyed by block hash (a restarted local chain reuses block numbers, never hashes). */
export async function blockTimestamps(client: PublicClient, blockHashes: readonly Hex[]): Promise<Map<string, bigint>> {
  const missing = [...new Set(blockHashes)].filter((h) => !blockTsCache.has(h));
  await mapLimit(missing, LOG_PARALLEL, async (blockHash) => {
    const block = await client.getBlock({ blockHash });
    blockTsCache.set(blockHash, block.timestamp);
  });
  const out = new Map<string, bigint>();
  for (const h of blockHashes) {
    const v = blockTsCache.get(h);
    if (v !== undefined) out.set(h, v);
  }
  return out;
}

/** Drop session caches (a local chain restart reuses block numbers and tx hashes are new). */
export function resetLogCaches(): void {
  txFromCache.clear();
  blockTsCache.clear();
  blockTsByNumber.clear();
  startBlockCache.clear();
}
