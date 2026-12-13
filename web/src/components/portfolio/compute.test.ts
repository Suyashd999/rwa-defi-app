import { describe, expect, it } from "vitest";

import type { AssetAccount } from "@/hooks/use-account-data";
import type { AssetInfo } from "@/hooks/use-assets";
import { MAX_UINT256 } from "@/lib/format";

import type { ActivityItem } from "@/hooks/use-activity";

import { collapseActivity, computePortfolio, poolShareBps } from "./compute";

const T = 10n ** 18n;
const ZERO = "0x0000000000000000000000000000000000000000" as const;

function info(key: "INV_ACME" | "GOLD_1G", fairValue: bigint | undefined): AssetInfo {
  return {
    key, address: ZERO, name: key, symbol: key === "INV_ACME" ? "INV-ACME" : "GOLD-1G",
    totalSupply: 0n, maxSupply: 0n, faceValuePerToken: 1_000_000n, maturity: 0n, documentHash: "0x",
    status: 0, statusLabel: "Active", graceEndsAt: 0n, settlementPool: 0n,
    config: {
      kind: 0, kindLabel: "Cash flow", listed: true, maxLtvBps: 7_000n, liqThresholdBps: 8_000n,
      liqBonusBps: 500n, discountRateBps: 0n, pdBps: 0n, lgdBps: 0n, maxPriceAge: 0n,
    },
    fairValue, fairValueStatus: fairValue === undefined ? "stale" : "ok", isStale: fairValue === undefined,
    spot: { usdPerToken: 0n, updatedAt: 0n }, discountToFaceBps: undefined,
  };
}

function acct(key: "INV_ACME" | "GOLD_1G", p: Partial<AssetAccount>): AssetAccount {
  return {
    key, address: ZERO, walletBalance: 0n, earned: 0n, collateral: 0n, scaledDebt: 0n, debt: 0n,
    healthFactor: MAX_UINT256, divClaimable: 0n, allowanceVault: 0n, allowanceMarketplace: 0n, ...p,
  };
}

describe("computePortfolio", () => {
  it("matches the SPEC step-4 numbers and applies the ownership rule", () => {
    // A: 6,080 USDC, holds 4,000 INV-ACME all locked, debt 2,500, fair 0.988
    const s = computePortfolio({
      usdcBalance: 6_080_000_000n,
      assets: [info("INV_ACME", 988_000n), info("GOLD_1G", undefined)],
      accounts: [
        acct("INV_ACME", { collateral: 4_000n * T, debt: 2_500_000_000n, healthFactor: 1_263_200_000_000_000_000n, earned: 5_000_000n }),
        acct("GOLD_1G", {}),
      ],
      lenderValue: 0n,
    });
    expect(s.holdings[0]?.total).toBe(4_000n * T);
    expect(s.collateralValue).toBe(3_952_000_000n);
    expect(s.debt).toBe(2_500_000_000n);
    expect(s.claimable).toBe(5_000_000n);
    expect(s.netWorth).toBe(6_080_000_000n + 3_952_000_000n + 5_000_000n - 2_500_000_000n);
    expect(s.loans).toHaveLength(1);
    expect(s.loans[0]?.ltvBps).toBe(6_325n);
    expect(s.loans[0]?.headroom).toBe(266_400_000n); // 3,952 * 70% - 2,500
    expect(s.unpriced).toHaveLength(0);
  });

  it("excludes stale-priced assets from totals instead of throwing", () => {
    const s = computePortfolio({
      usdcBalance: 100_000_000n,
      assets: [info("GOLD_1G", undefined)],
      accounts: [acct("GOLD_1G", { walletBalance: 5n * T })],
      lenderValue: 50_000_000n,
    });
    expect(s.assetValue).toBe(0n);
    expect(s.netWorth).toBe(150_000_000n);
    expect(s.unpriced.map((h) => h.key)).toEqual(["GOLD_1G"]);
  });

  it("computes pool share", () => {
    expect(poolShareBps(5n, { totalShares: 20n })).toBe(2_500n);
    expect(poolShareBps(5n, { totalShares: 0n })).toBeUndefined();
  });
});

describe("collapseActivity", () => {
  const item = (id: string, kind: ActivityItem["kind"], txHash: `0x${string}`): ActivityItem => ({
    id, kind, label: id, contract: "Vault", blockNumber: 1n, logIndex: 0, txHash,
  });
  it("drops raw transfers described by a higher-level event, keeps standalone ones", () => {
    const out = collapseActivity([
      item("borrow", "deposit-and-borrow", "0xaa"),
      item("t1", "transfer-out", "0xaa"),
      item("t2", "transfer-in", "0xaa"),
      item("faucet", "mint", "0xbb"),
    ]);
    expect(out.map((i) => i.id)).toEqual(["borrow", "faucet"]);
  });
});
