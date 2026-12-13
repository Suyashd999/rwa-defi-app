/** Block explorer helpers. Base Sepolia -> basescan; local anvil (31337) has no explorer. */

const EXPLORERS: Record<number, string> = {
  84532: "https://sepolia.basescan.org",
};

export function explorerBase(chainId: number): string | undefined {
  return EXPLORERS[chainId];
}

/** Full tx URL, or undefined when the chain has no explorer (show the hash only). */
export function explorerTxUrl(chainId: number, hash: string): string | undefined {
  const base = explorerBase(chainId);
  return base ? `${base}/tx/${hash}` : undefined;
}

export function explorerAddressUrl(chainId: number, address: string): string | undefined {
  const base = explorerBase(chainId);
  return base ? `${base}/address/${address}` : undefined;
}
