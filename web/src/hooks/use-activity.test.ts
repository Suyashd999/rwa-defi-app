import { describe, expect, it } from "vitest";

import { getDeployment } from "@/config/contracts";
import { buildActivity, orderLikeFixedChunks, type Parsed } from "./use-activity";

const d = getDeployment(31337)!;
const user = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as const;
const zero = "0x0000000000000000000000000000000000000000";
const tx = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as const;

describe("buildActivity", () => {
  it("labels fills with the asset from the matching Transfer and sorts newest first", () => {
    const parsed: Parsed[] = [
      { contract: "USDC", eventName: "Transfer", args: { from: zero, to: user, value: 10_000_000_000n }, blockNumber: 1n, logIndex: 0, txHash: tx(1) },
      { contract: "INV_ACME", eventName: "Transfer", args: { from: d.RWAMarketplace, to: user, value: 4_000n * 10n ** 18n }, blockNumber: 3n, logIndex: 1, txHash: tx(3) },
      { contract: "Marketplace", eventName: "Filled", args: { id: 0n, buyer: user, amount: 4_000n * 10n ** 18n, usdcPaid: 3_920_000_000n, fairValueAtFill: 988_000n }, blockNumber: 3n, logIndex: 2, txHash: tx(3) },
      { contract: "Vault", eventName: "Supplied", args: { lender: "0x0000000000000000000000000000000000000001", usdc: 1n, shares: 1n }, blockNumber: 2n, logIndex: 0, txHash: tx(2) },
    ];
    const items = buildActivity(parsed, user, d);
    expect(items.map((i) => i.kind)).toEqual(["buy", "transfer-in", "mint"]);
    expect(items[0]?.label).toContain("4,000.00 INV-ACME for $3,920.00");
    expect(items[2]?.label).toBe("Received $10,000.00 from faucet");
  });
});

describe("orderLikeFixedChunks", () => {
  const r = (id: string, srcIndex: number, blockNumber: bigint | null) => ({ id, srcIndex, log: { blockNumber } });

  it("orders by 9,000-block window, then source, then arrival order", () => {
    const raw = [
      r("a", 2, 10n), // window 0, source 2
      r("b", 0, 12n), // window 0, source 0
      r("c", 2, 9_100n), // window 1 (from = 100)
      r("d", 0, 9_050n), // window 0 (from = 100 -> (9050-100)/9000 = 0)
      r("e", 2, 11n), // window 0, source 2, after "a"
    ];
    expect(orderLikeFixedChunks(raw, 100n).map((x) => x.id)).toEqual(["b", "d", "a", "e", "c"]);
  });

  it("is a stable no-op for a single source inside one window", () => {
    const raw = [r("x", 1, 5n), r("y", 1, 6n), r("z", 1, 7n)];
    expect(orderLikeFixedChunks(raw, 0n).map((x) => x.id)).toEqual(["x", "y", "z"]);
  });

  it("honours a custom window and does not mutate the input", () => {
    const raw = [r("p", 1, 5n), r("q", 0, 15n), r("s", 0, 6n)];
    expect(orderLikeFixedChunks(raw, 0n, 10n).map((x) => x.id)).toEqual(["s", "p", "q"]);
    expect(raw.map((x) => x.id)).toEqual(["p", "q", "s"]);
  });
});
