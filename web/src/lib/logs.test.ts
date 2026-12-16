import type { PublicClient } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  backoffSchedule,
  bisectFirstAtOrAfter,
  blockRanges,
  classifyLogsError,
  currentRevisionStartTimestamp,
  fetchRangeAdaptive,
  firstSubmissionLowerBound,
  getLogsChunked,
  LOG_CHUNK,
  mapLimit,
  nextChunkSize,
  parseRangeLimit,
  persistSpan,
  readPersistedSpan,
  resetEndpointState,
  resplitRange,
  spanStorageKey,
  shouldNarrowStart,
  withBackoff,
} from "./logs";

const rpcErr = (message: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(message), extra);
const wrapped = (inner: Error) => Object.assign(new Error("Request failed"), { shortMessage: "RPC Request failed.", cause: inner });
const noSleep = async () => {};

describe("parseRangeLimit / classifyLogsError", () => {
  it("parses the Base Sepolia message", () => {
    expect(parseRangeLimit("eth_getLogs is limited to a 200 range")).toBe(200n);
    expect(parseRangeLimit("something else")).toBeUndefined();
  });
  it("classifies range errors through wrapped causes, 413 and -32614", () => {
    const inner = rpcErr("eth_getLogs is limited to a 200 range", { code: -32614 });
    expect(classifyLogsError(wrapped(inner))).toEqual({ kind: "range", limit: 200n });
    expect(classifyLogsError(rpcErr("HTTP request failed.", { status: 413 }))).toEqual({ kind: "range" });
    expect(classifyLogsError(rpcErr("x", { code: -32614 }))).toEqual({ kind: "range" });
    expect(classifyLogsError(rpcErr("query returned more than 10000 results"))).toEqual({ kind: "range" });
    expect(classifyLogsError(rpcErr("block range is too wide"))).toEqual({ kind: "range" });
  });
  it("classifies rate limits and everything else", () => {
    expect(classifyLogsError(rpcErr("HTTP request failed.", { status: 429 }))).toEqual({ kind: "rate" });
    expect(classifyLogsError(rpcErr("over rate limit"))).toEqual({ kind: "rate" });
    expect(classifyLogsError(rpcErr("execution reverted"))).toEqual({ kind: "other" });
    expect(classifyLogsError("nope")).toEqual({ kind: "other" });
  });
});

describe("range splitting", () => {
  it("keeps the 9,000-block default shape (anvil path unchanged)", () => {
    expect(LOG_CHUNK).toBe(9_000n);
    expect(blockRanges(0n, 20_000n)).toEqual([[0n, 8_999n], [9_000n, 17_999n], [18_000n, 20_000n]]);
  });
  it("re-splits a failed range at the learned size", () => {
    expect(resplitRange(1_000n, 1_450n, 200n)).toEqual([[1_000n, 1_199n], [1_200n, 1_399n], [1_400n, 1_450n]]);
  });
  it("nextChunkSize uses the parsed limit, falls back to 200 and always shrinks", () => {
    expect(nextChunkSize(9_000n, 200n)).toBe(200n);
    expect(nextChunkSize(9_000n)).toBe(200n);
    expect(nextChunkSize(150n)).toBe(75n);
    expect(nextChunkSize(200n, 200n)).toBe(100n);
    expect(nextChunkSize(1n)).toBeUndefined();
  });
});

describe("backoff", () => {
  it("schedule is 300, 600, 1200 ms for 4 tries", () => {
    expect(backoffSchedule()).toEqual([300, 600, 1200]);
  });
  it("retries 429 with the schedule then succeeds and flags rate limiting", async () => {
    const waits: number[] = [];
    let n = 0;
    const state = { rateLimited: false };
    const out = await withBackoff(async () => {
      if (++n < 4) throw rpcErr("too many requests", { status: 429 });
      return "ok";
    }, state, async (ms) => void waits.push(ms));
    expect(out).toBe("ok");
    expect(waits).toEqual([300, 600, 1200]);
    expect(state.rateLimited).toBe(true);
  });
  it("gives up after 4 tries and does not retry other errors", async () => {
    let n = 0;
    await expect(withBackoff(async () => { n++; throw rpcErr("rate limit", { status: 429 }); }, { rateLimited: false }, noSleep)).rejects.toThrow();
    expect(n).toBe(4);
    let m = 0;
    await expect(withBackoff(async () => { m++; throw rpcErr("boom"); }, { rateLimited: false }, noSleep)).rejects.toThrow("boom");
    expect(m).toBe(1);
  });
});

describe("fetchRangeAdaptive", () => {
  it("learns the limit from the first rejection and re-splits the rest", async () => {
    const calls: Array<[bigint, bigint]> = [];
    const state: { chunk?: bigint; rateLimited: boolean } = { rateLimited: false };
    const out = await fetchRangeAdaptive<bigint>(state, 0n, 449n, async (s, e) => {
      calls.push([s, e]);
      if (e - s + 1n > 200n) throw wrapped(rpcErr("eth_getLogs is limited to a 200 range", { code: -32614 }));
      return [s];
    }, noSleep);
    expect(state.chunk).toBe(200n);
    expect(calls[0]).toEqual([0n, 449n]);
    expect(calls.slice(1)).toEqual([[0n, 199n], [200n, 399n], [400n, 449n]]);
    expect(out).toEqual([0n, 200n, 400n]);
  });
  it("reuses a learned size immediately and leaves a wide-accepting endpoint untouched", async () => {
    const calls: Array<[bigint, bigint]> = [];
    await fetchRangeAdaptive(({ chunk: 200n, rateLimited: false }), 0n, 399n, async (s, e) => (calls.push([s, e]), []), noSleep);
    expect(calls).toEqual([[0n, 199n], [200n, 399n]]);
    const wide: Array<[bigint, bigint]> = [];
    const st: { chunk?: bigint; rateLimited: boolean } = { rateLimited: false };
    await fetchRangeAdaptive(st, 0n, 8_999n, async (s, e) => (wide.push([s, e]), []), noSleep);
    expect(wide).toEqual([[0n, 8_999n]]);
    expect(st.chunk).toBeUndefined();
  });
  it("propagates unrelated errors", async () => {
    await expect(fetchRangeAdaptive({ rateLimited: false }, 0n, 10n, async () => { throw rpcErr("boom"); }, noSleep)).rejects.toThrow("boom");
  });
});

describe("mapLimit with a shrinking limit", () => {
  it("never exceeds the current limit and preserves order", async () => {
    let limit = 4;
    let active = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], () => limit, async (x) => {
      active++;
      peak = Math.max(peak, active);
      if (x === 1) limit = 2;
      await new Promise((r) => setTimeout(r, 2));
      active--;
      return x * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
    expect(peak).toBeLessThanOrEqual(4);
  });
});

describe("per-application start block", () => {
  const app = (id: number, revision: number, submittedAt: number) => ({ id: BigInt(id), revision, submittedAt: BigInt(submittedAt) });
  it("revision 1: its own submittedAt is the original submission", () => {
    expect(firstSubmissionLowerBound(app(3, 1, 500), [])).toBe(500n);
  });
  it("revision > 1: submittedAt was overwritten, so use the latest earlier revision-1 application", () => {
    const all = [app(1, 1, 100), app(2, 3, 900), app(3, 2, 700), app(4, 1, 300)];
    expect(firstSubmissionLowerBound(all[2]!, all)).toBe(100n); // 2 is resubmitted (unusable), 4 is later
    expect(firstSubmissionLowerBound(app(1, 2, 700), all)).toBeUndefined();
  });
  it("current-revision timestamp is submittedAt (disputes only follow the latest submit)", () => {
    expect(currentRevisionStartTimestamp(app(3, 2, 700))).toBe(700n);
    expect(currentRevisionStartTimestamp(app(3, 2, 0))).toBeUndefined();
  });
  it("narrows on non-anvil chains or long anvil histories only", () => {
    expect(shouldNarrowStart(84532, 100n, 200n)).toBe(true);
    expect(shouldNarrowStart(31337, 0n, 5_000n)).toBe(false);
    expect(shouldNarrowStart(31337, 0n, 20_001n)).toBe(true);
  });
  it("bisects to the first block at or after the timestamp", async () => {
    const ts = (n: bigint) => 1_000n + n * 2n; // 2s blocks
    let probes = 0;
    const probe = async (n: bigint) => (probes++, ts(n));
    expect(await bisectFirstAtOrAfter(100n, 330_000n, ts(123_456n), probe)).toBe(123_456n);
    expect(probes).toBeLessThanOrEqual(22);
    expect(await bisectFirstAtOrAfter(100n, 330_000n, ts(123_456n) - 1n, probe)).toBe(123_456n);
    expect(await bisectFirstAtOrAfter(100n, 330_000n, 0n, probe)).toBe(100n);
    expect(await bisectFirstAtOrAfter(100n, 330_000n, ts(400_000n), probe)).toBeUndefined();
  });
});

/* ----------------------------------------------- persisted / single-flight span */

class MemoryStorage {
  data = new Map<string, string>();
  getItem = vi.fn((k: string) => this.data.get(k) ?? null);
  setItem = vi.fn((k: string, v: string) => void this.data.set(k, v));
}

const BASE_SEPOLIA_URL = "https://sepolia.base.org";
const rangeError = () => wrapped(rpcErr("eth_getLogs is limited to a 200 range", { code: -32614, status: 413 }));

/** Fake client: records every eth_getLogs [from, to]; rejects spans wider than `max` like the public RPC does. */
function fakeClient(chainId: number, url: string, max?: bigint) {
  const calls: Array<[bigint, bigint]> = [];
  let rejected = 0;
  const client = {
    chain: { id: chainId },
    transport: { url },
    request: async ({ params }: { params: [{ fromBlock: string; toBlock: string }] }) => {
      const from = BigInt(params[0].fromBlock);
      const to = BigInt(params[0].toBlock);
      calls.push([from, to]);
      await new Promise((r) => setTimeout(r, 1));
      if (max !== undefined && to - from + 1n > max) {
        rejected++;
        throw rangeError();
      }
      return [];
    },
  } as unknown as PublicClient;
  return { client, calls, rejected: () => rejected };
}
const baseParams = { address: "0x0000000000000000000000000000000000000001" as const, fromBlock: 0n, toBlock: 17_999n };
const widest = (calls: Array<[bigint, bigint]>) => calls.reduce((m, [s, e]) => (e - s + 1n > m ? e - s + 1n : m), 0n);

describe("persisted learned span", () => {
  let storage: MemoryStorage;
  beforeEach(() => {
    storage = new MemoryStorage();
    vi.stubGlobal("localStorage", storage);
    resetEndpointState();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    resetEndpointState();
  });
  const key = `84532|${BASE_SEPOLIA_URL}`;

  it("uses the documented storage key", () => {
    expect(spanStorageKey(key)).toBe(`rwa.logSpan.84532.${BASE_SEPOLIA_URL}`);
  });

  it("reads a valid persisted span and ignores garbage, non-positive and not-below-default values", () => {
    for (const [raw, want] of [["200", 200n], ["1", 1n], ["8999", 8999n], ["9000", undefined], ["99999", undefined], ["0", undefined], ["-5", undefined], ["abc", undefined], ["1.5", undefined], ["", undefined], ["200 ", undefined], ["1e3", undefined], ["9".repeat(40), undefined]] as const) {
      storage.data.set(spanStorageKey(key), raw);
      expect(readPersistedSpan(key), `raw=${JSON.stringify(raw)}`).toBe(want);
    }
    storage.data.clear();
    expect(readPersistedSpan(key)).toBeUndefined();
  });

  it("only ever stores values below the default", () => {
    persistSpan(key, LOG_CHUNK);
    persistSpan(key, LOG_CHUNK + 1n);
    persistSpan(key, 0n);
    expect(storage.setItem).not.toHaveBeenCalled();
    persistSpan(key, 200n);
    expect(storage.data.get(spanStorageKey(key))).toBe("200");
  });

  it("survives SSR (no localStorage) and throwing storage", async () => {
    vi.unstubAllGlobals();
    vi.stubGlobal("localStorage", undefined);
    expect(readPersistedSpan(key)).toBeUndefined();
    expect(() => persistSpan(key, 200n)).not.toThrow();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("localStorage", {
      getItem: () => { throw new Error("SecurityError"); },
      setItem: () => { throw new Error("QuotaExceededError"); },
    });
    expect(readPersistedSpan(key)).toBeUndefined();
    expect(() => persistSpan(key, 200n)).not.toThrow();
    // The scan itself still works and learns in memory.
    const { client } = fakeClient(84532, BASE_SEPOLIA_URL, 200n);
    await expect(getLogsChunked(client, { ...baseParams, toBlock: 999n })).resolves.toEqual([]);
    warn.mockRestore();
  });

  it("stores the span learned from a rejection under the chain+url key", async () => {
    const { client } = fakeClient(84532, BASE_SEPOLIA_URL, 200n);
    await getLogsChunked(client, baseParams);
    expect(storage.data.get(spanStorageKey(key))).toBe("200");
    expect([...storage.data.keys()]).toEqual([spanStorageKey(key)]);
  });

  it("a fresh page load (empty memory, persisted span) never sends a wide request", async () => {
    storage.data.set(spanStorageKey(key), "200");
    const { client, calls, rejected } = fakeClient(84532, BASE_SEPOLIA_URL, 200n);
    await Promise.all([getLogsChunked(client, baseParams), getLogsChunked(client, baseParams), getLogsChunked(client, baseParams)]);
    expect(rejected()).toBe(0);
    expect(widest(calls)).toBe(200n);
  });

  it("without a persisted span, 84532 keeps the 9,000 default (200 is not hardcoded)", async () => {
    const { client, calls } = fakeClient(84532, "https://other-rpc.example", undefined);
    await getLogsChunked(client, baseParams);
    expect(calls).toEqual([[0n, 8_999n], [9_000n, 17_999n]]);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it("anvil: nothing learned, nothing stored, 9,000 chunks as before", async () => {
    const { client, calls } = fakeClient(31337, "http://127.0.0.1:8545", undefined);
    await getLogsChunked(client, baseParams);
    expect(calls).toEqual([[0n, 8_999n], [9_000n, 17_999n]]);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.data.size).toBe(0);
  });

  it("single-flight: many concurrent first-load callers produce exactly one rejected probe", async () => {
    const { client, calls, rejected } = fakeClient(84532, BASE_SEPOLIA_URL, 200n);
    const wide = { ...baseParams, toBlock: 53_999n }; // 6 top-level 9,000 ranges per caller
    await Promise.all(Array.from({ length: 8 }, () => getLogsChunked(client, wide)));
    expect(rejected()).toBe(1);
    // After the probe, every request is within the learned span.
    expect(calls.filter(([s, e]) => e - s + 1n > 200n)).toHaveLength(1);
    expect(storage.data.get(spanStorageKey(key))).toBe("200");
  });

  it("a wide endpoint is probed once, then callers proceed at full width concurrently", async () => {
    const { client, calls, rejected } = fakeClient(31337, "http://127.0.0.1:8545", undefined);
    await Promise.all(Array.from({ length: 5 }, () => getLogsChunked(client, baseParams)));
    expect(rejected()).toBe(0);
    expect(calls).toHaveLength(10); // 5 callers x 2 ranges, no splitting
    expect(widest(calls)).toBe(9_000n);
  });

  it("once learned, a failing wider request re-splits to the cached span without probing again", async () => {
    const state: { chunk?: bigint; rateLimited: boolean } = { rateLimited: false, chunk: 200n };
    const calls: Array<[bigint, bigint]> = [];
    // The error carries no parsable limit; the cached value must be used (not FALLBACK_RANGE or halving).
    await fetchRangeAdaptive(state, 0n, 1_049n, async (s, e) => {
      calls.push([s, e]);
      if (e - s + 1n > 350n) throw rpcErr("HTTP request failed.", { status: 413 });
      return [];
    }, noSleep);
    expect(state.chunk).toBe(200n);
    expect(calls[0]).toEqual([0n, 199n]);
    expect(calls).toHaveLength(6);
  });

  it("a stale wide request failing after another caller learned 350 re-splits to 350", async () => {
    const state: { chunk?: bigint; rateLimited: boolean } = { rateLimited: false };
    const calls: Array<[bigint, bigint]> = [];
    await fetchRangeAdaptive(state, 0n, 999n, async (s, e) => {
      calls.push([s, e]);
      if (calls.length === 1) {
        state.chunk = 350n; // a concurrent caller learned the limit while this request was in flight
        throw rpcErr("HTTP request failed.", { status: 413 });
      }
      return [];
    }, noSleep);
    expect(calls.slice(1)).toEqual([[0n, 349n], [350n, 699n], [700n, 999n]]);
  });
});
