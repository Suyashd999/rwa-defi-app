import { formatBps } from "@/lib/format";

/** Basis points with an explicit sign: +1.20% / -0.50% / 0.00%. */
export function signedBps(bps: bigint | undefined): string {
  if (bps === undefined) return "—";
  return bps > 0n ? `+${formatBps(bps)}` : formatBps(bps);
}

/** ceil(amount * price / 1e18) — exactly what RWAMarketplace.buy charges (amount 18dp, price 6dp -> USDC 6dp). */
export function buyCost(amount: bigint, pricePerToken: bigint): bigint {
  const WAD = 10n ** 18n;
  return (amount * pricePerToken + WAD - 1n) / WAD;
}
