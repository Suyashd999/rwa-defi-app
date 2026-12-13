import type { Abi, Address } from "viem";

/** Loosely-typed multicall entry; results are narrowed with `pick`/`failed` at the call site. */
export type ReadCall = {
  address: Address;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
  chainId: number;
};

export type CallResult = {
  status: "success" | "failure";
  result?: unknown;
  error?: Error;
};

/** Value of result `i` if it succeeded, else undefined. Caller asserts the type `T` from the ABI. */
export function pick<T>(results: readonly CallResult[] | undefined, i: number): T | undefined {
  const r = results?.[i];
  return r && r.status === "success" ? (r.result as T) : undefined;
}

/** Error message of result `i` if it failed. */
export function failureMessage(results: readonly CallResult[] | undefined, i: number): string | undefined {
  const r = results?.[i];
  return r && r.status === "failure" ? (r.error?.message ?? "call failed") : undefined;
}
