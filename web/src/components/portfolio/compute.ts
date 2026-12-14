import type { AssetAccount, VaultStats } from "@/hooks/use-account-data";
import type { ActivityItem } from "@/hooks/use-activity";
import type { AssetInfo } from "@/hooks/use-assets";
import { ASSET_LABELS, type AssetKey } from "@/lib/assets";
import { BPS } from "@/lib/format";
import { borrowHeadroom, collateralValue, liquidationPrice, ltvBps } from "@/lib/risk";

/**
 * Pure portfolio maths (no React). Units: tokens 18dp, USDC / prices / debt 6dp, HF 1e18, ratios in bps.
 * Ownership rule: total owned = wallet balance + collateral locked in the vault.
 */

/** Seed assets carry their AssetKey; onboarded work-order tokens (WO-n) have key null and are matched by address. */
export type PortfolioAsset = Omit<AssetInfo, "key"> & { key: AssetKey | null };
export type PortfolioAccount = Omit<AssetAccount, "key"> & { key: AssetKey | null };

export type HoldingRow = {
  key: AssetKey | null;
  symbol: string;
  name: string;
  info: PortfolioAsset;
  account: PortfolioAccount;
  wallet: bigint;
  locked: bigint;
  /** wallet + locked */
  total: bigint;
  /** USDC 6dp per token; undefined when the price is stale / unavailable */
  fairValue: bigint | undefined;
  priceStale: boolean;
  /** total * fairValue (USDC 6dp); undefined when fairValue is */
  value: bigint | undefined;
  /** locked * fairValue */
  collateralValue: bigint | undefined;
};

export type LoanRow = {
  key: AssetKey | null;
  symbol: string;
  holding: HoldingRow;
  collateral: bigint;
  collateralValue: bigint | undefined;
  debt: bigint;
  /** current LTV in bps; undefined when price unavailable or collateral is worth 0 */
  ltvBps: bigint | undefined;
  maxLtvBps: bigint;
  liqThresholdBps: bigint;
  /** on-chain health factor (1e18); undefined when the price is unavailable */
  healthFactor: bigint | undefined;
  /** USDC 6dp per token at which HF = 1; undefined when there is no collateral */
  liquidationPrice: bigint | undefined;
  /** remaining borrow headroom (USDC 6dp); undefined when the price is unavailable */
  headroom: bigint | undefined;
};

export type DividendRow = {
  key: AssetKey | null;
  symbol: string;
  address: `0x${string}`;
  /** RWAAssetToken.earned(wallet) */
  tokenClaimable: bigint;
  /** vault.divClaimable */
  vaultClaimable: bigint;
};

export type PortfolioSummary = {
  holdings: HoldingRow[];
  loans: LoanRow[];
  dividends: DividendRow[];
  usdc: bigint;
  /** Σ total × fair value over assets with a usable price */
  assetValue: bigint;
  /** Σ locked × fair value */
  collateralValue: bigint;
  debt: bigint;
  claimable: bigint;
  lenderValue: bigint;
  netWorth: bigint;
  /** assets held (total > 0) whose price is stale / unavailable, and so excluded from value totals */
  unpriced: HoldingRow[];
  /** lowest finite health factor across loans, if any */
  lowestHf: bigint | undefined;
};

export type PortfolioInput = {
  usdcBalance: bigint;
  assets: readonly PortfolioAsset[];
  accounts: readonly PortfolioAccount[];
  lenderValue: bigint;
};

export function computePortfolio(input: PortfolioInput): PortfolioSummary {
  const holdings: HoldingRow[] = [];
  for (const info of input.assets) {
    const account = input.accounts.find((a) =>
      info.key ? a.key === info.key : a.key === null && a.address.toLowerCase() === info.address.toLowerCase(),
    );
    if (!account) continue;
    const total = account.walletBalance + account.collateral;
    const fv = info.fairValue;
    holdings.push({
      key: info.key,
      symbol: info.symbol || (info.key ? ASSET_LABELS[info.key] : info.address),
      name: info.name,
      info,
      account,
      wallet: account.walletBalance,
      locked: account.collateral,
      total,
      fairValue: fv,
      priceStale: fv === undefined,
      value: fv === undefined ? undefined : collateralValue(total, fv),
      collateralValue: fv === undefined ? undefined : collateralValue(account.collateral, fv),
    });
  }

  const loans: LoanRow[] = holdings
    .filter((h) => h.account.debt > 0n)
    .map((h) => {
      const { info, account } = h;
      const fv = h.fairValue;
      return {
        key: h.key,
        symbol: h.symbol,
        holding: h,
        collateral: h.locked,
        collateralValue: h.collateralValue,
        debt: account.debt,
        ltvBps: fv === undefined ? undefined : ltvBps(h.locked, fv, account.debt),
        maxLtvBps: info.config.maxLtvBps,
        liqThresholdBps: info.config.liqThresholdBps,
        healthFactor: account.healthFactor,
        liquidationPrice: liquidationPrice(account.debt, h.locked, info.config.liqThresholdBps),
        headroom: fv === undefined ? undefined : borrowHeadroom(h.locked, fv, info.config.maxLtvBps, account.debt),
      };
    });

  const dividends: DividendRow[] = holdings.map((h) => ({
    key: h.key,
    symbol: h.symbol,
    address: h.account.address,
    tokenClaimable: h.account.earned,
    vaultClaimable: h.account.divClaimable,
  }));

  const assetValue = holdings.reduce((s, h) => s + (h.value ?? 0n), 0n);
  const collateral = holdings.reduce((s, h) => s + (h.collateralValue ?? 0n), 0n);
  const debt = holdings.reduce((s, h) => s + h.account.debt, 0n);
  const claimable = dividends.reduce((s, d) => s + d.tokenClaimable + d.vaultClaimable, 0n);
  const unpriced = holdings.filter((h) => h.priceStale && h.total > 0n);

  let lowestHf: bigint | undefined;
  for (const l of loans) {
    const hf = l.healthFactor;
    if (hf === undefined || hf >= 10n ** 36n) continue;
    if (lowestHf === undefined || hf < lowestHf) lowestHf = hf;
  }

  return {
    holdings,
    loans,
    dividends,
    usdc: input.usdcBalance,
    assetValue,
    collateralValue: collateral,
    debt,
    claimable,
    lenderValue: input.lenderValue,
    netWorth: input.usdcBalance + assetValue + input.lenderValue + claimable - debt,
    unpriced,
    lowestHf,
  };
}

/** Lender's share of the pool in bps (shares / totalShares). */
export function poolShareBps(shares: bigint, vault: Pick<VaultStats, "totalShares"> | undefined): bigint | undefined {
  if (!vault || vault.totalShares === 0n) return undefined;
  return (shares * BPS) / vault.totalShares;
}

const PLAIN_TRANSFERS = new Set<ActivityItem["kind"]>(["transfer-in", "transfer-out", "mint", "burn"]);

/**
 * Hide the raw token Transfer rows of a tx when a higher-level event (borrow, buy, supply…) describes it,
 * so one action reads as one line. Standalone transfers and faucet mints are kept.
 */
export function collapseActivity(items: readonly ActivityItem[]): ActivityItem[] {
  const described = new Set<string>();
  for (const i of items) if (!PLAIN_TRANSFERS.has(i.kind)) described.add(i.txHash);
  return items.filter((i) => !(PLAIN_TRANSFERS.has(i.kind) && described.has(i.txHash)));
}
