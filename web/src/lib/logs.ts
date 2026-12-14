/**
 * Chunked eth_getLogs with raw topic filters (no indexer). Topic filters allow OR-lists, which viem's
 * typed getLogs cannot express across several events. Pure apart from the client passed in.
 */
import { formatLog, numberToHex, pad, type Address, type Hex, type Log, type PublicClient } from "viem";

/** Base Sepolia public RPC rejects eth_getLogs ranges > 10k blocks. */
export const LOG_CHUNK = 9_000n;
export const LOG_PARALLEL = 4;

export type TopicFilter = (Hex | Hex[] | null)[];

export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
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

/** All logs of `address` (one or several) matching `topics` between `from` and `to`, chunked by block range. */
export async function getLogsChunked(
  client: PublicClient,
  params: { address: Address | Address[]; topics?: TopicFilter; fromBlock: bigint; toBlock: bigint },
): Promise<Log[]> {
  if (params.toBlock < params.fromBlock) return [];
  const perRange = await mapLimit(blockRanges(params.fromBlock, params.toBlock), LOG_PARALLEL, async ([s, e]) => {
    const raw = (await client.request({
      method: "eth_getLogs",
      params: [{ address: params.address, topics: params.topics, fromBlock: numberToHex(s), toBlock: numberToHex(e) }],
    } as never)) as RpcLog[];
    return raw.map((l) => formatLog(l) as Log);
  });
  return perRange.flat();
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
}
