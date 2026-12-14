import Link from "next/link";

import { DataTable } from "@/components/app/data-table";
import { AssetStatusBadge } from "@/components/asset-status-badge";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatBps, formatDate, formatFixed, formatToken, formatUsdc } from "@/lib/format";
import { cn } from "@/lib/utils";

import { BlockCard, TABLE_EDGE } from "./block-card";
import type { HoldingRow, PortfolioSummary } from "./compute";
import { Metric, StalePrice } from "./metric";
import { RedeemButton } from "./redeem-button";

const NUM = "text-right tabular-nums";
/** The answer column of the ownership sum (wallet + locked = total owned) sits on a faint wash. */
const OWNED = "bg-wash font-medium text-foreground";
const DASH = <span className="text-muted-foreground">—</span>;

function qty(v: bigint) {
  return v === 0n ? DASH : formatToken(v);
}

function AssetRow({ h }: { h: HoldingRow }) {
  const { info } = h;
  const hasFace = info.faceValuePerToken > 0n;
  const discount = info.discountToFaceBps;
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{h.symbol}</div>
        <div className="text-xs text-muted-foreground">{info.config.kindLabel}</div>
      </TableCell>
      <TableCell className={cn(NUM, "text-foreground-soft")}>{qty(h.wallet)}</TableCell>
      <TableCell className={cn(NUM, "text-foreground-soft")}>
        {h.locked === 0n ? (
          DASH
        ) : (
          <Link href="/vault" className="link">
            {formatToken(h.locked)}
          </Link>
        )}
      </TableCell>
      <TableCell className={cn(NUM, OWNED)}>{formatToken(h.total)}</TableCell>
      <TableCell className={NUM}>
        {h.fairValue === undefined ? <StalePrice /> : formatUsdc(h.fairValue, 4)}
      </TableCell>
      <TableCell className={cn(NUM, "font-medium")}>
        {h.value === undefined ? h.total === 0n ? formatUsdc(0n) : <StalePrice /> : formatUsdc(h.value)}
      </TableCell>
      <TableCell className={NUM}>
        {hasFace ? (
          <>
            <div>{formatUsdc(info.faceValuePerToken, 4)}</div>
            <div className="text-xs text-muted-foreground">
              {discount === undefined ? "—" : `${formatBps(discount, 1)} discount`}
            </div>
          </>
        ) : (
          <span className="text-xs text-muted-foreground">No face value</span>
        )}
      </TableCell>
      <TableCell>
        <AssetStatusBadge status={info.status} />
      </TableCell>
      <TableCell className="whitespace-nowrap tabular-nums">{formatDate(info.maturity)}</TableCell>
      <TableCell className="text-right">
        <RedeemButton h={h} />
      </TableCell>
    </TableRow>
  );
}

function UsdcRow({ balance }: { balance: bigint }) {
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">USDC</div>
        <div className="text-xs text-muted-foreground">Cash</div>
      </TableCell>
      <TableCell className={cn(NUM, "text-foreground-soft")}>{formatFixed(balance, 6, 2)}</TableCell>
      <TableCell className={NUM}>{DASH}</TableCell>
      <TableCell className={cn(NUM, OWNED)}>{formatFixed(balance, 6, 2)}</TableCell>
      <TableCell className={NUM}>{formatUsdc(1_000_000n, 4)}</TableCell>
      <TableCell className={cn(NUM, "font-medium")}>{formatUsdc(balance)}</TableCell>
      <TableCell className={NUM}>{DASH}</TableCell>
      <TableCell>
        <Badge variant="neutral">Stablecoin</Badge>
      </TableCell>
      <TableCell>{DASH}</TableCell>
      <TableCell />
    </TableRow>
  );
}


/** Phone layout (under 768): one card per asset, so no figure and no action sits behind a sideways scroll. */
function AssetCard({ h }: { h: HoldingRow }) {
  const { info } = h;
  const hasFace = info.faceValuePerToken > 0n;
  const discount = info.discountToFaceBps;
  return (
    <li className="space-y-4 border-b border-border px-(--card-spacing) py-4 last:border-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium">{h.symbol}</div>
          <div className="text-xs text-muted-foreground">{info.config.kindLabel}</div>
        </div>
        <AssetStatusBadge status={info.status} />
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-4">
        <Metric label="Wallet">{qty(h.wallet)}</Metric>
        <Metric label="Locked in vault">
          {h.locked === 0n ? (
            DASH
          ) : (
            <Link href="/vault" className="link">
              {formatToken(h.locked)}
            </Link>
          )}
        </Metric>
        <Metric label="Total owned">{formatToken(h.total)}</Metric>
        <Metric label="Position value">
          {h.value === undefined ? h.total === 0n ? formatUsdc(0n) : <StalePrice /> : formatUsdc(h.value)}
        </Metric>
        <Metric label="Fair value / token">
          {h.fairValue === undefined ? <StalePrice /> : formatUsdc(h.fairValue, 4)}
        </Metric>
        <Metric
          label="Face · discount"
          hint={hasFace ? (discount === undefined ? "—" : `${formatBps(discount, 1)} discount`) : undefined}
        >
          {hasFace ? formatUsdc(info.faceValuePerToken, 4) : <span className="text-sm text-muted-foreground">No face value</span>}
        </Metric>
        <Metric label="Maturity">{formatDate(info.maturity)}</Metric>
      </div>
      <RedeemButton h={h} className="w-full md:w-auto" />
    </li>
  );
}

function UsdcCard({ balance }: { balance: bigint }) {
  return (
    <li className="space-y-4 border-b border-border px-(--card-spacing) py-4 last:border-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium">USDC</div>
          <div className="text-xs text-muted-foreground">Cash</div>
        </div>
        <Badge variant="neutral">Stablecoin</Badge>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-4">
        <Metric label="Wallet">{formatFixed(balance, 6, 2)}</Metric>
        <Metric label="Total owned">{formatFixed(balance, 6, 2)}</Metric>
        <Metric label="Fair value / token">{formatUsdc(1_000_000n, 4)}</Metric>
        <Metric label="Position value">{formatUsdc(balance)}</Metric>
      </div>
    </li>
  );
}

export function HoldingsTable({ summary, loading }: { summary: PortfolioSummary; loading: boolean }) {
  const holdingsTotal = summary.usdc + summary.assetValue;
  return (
    <BlockCard
      flush
      title="Holdings"
      description="Total owned is your wallet balance plus collateral locked in the vault, at on-chain fair value."
    >
      {loading ? (
        <div className="space-y-2 px-(--card-spacing)">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : (
        <>
        <div className="hidden md:block">
        <DataTable bare aria-label="Holdings" className={TABLE_EDGE}>
          <TableHeader>
            <TableRow>
              <TableHead>Asset</TableHead>
              <TableHead className="text-right">Wallet</TableHead>
              <TableHead className="text-right">
                <span aria-hidden>+ </span>Locked in vault
              </TableHead>
              <TableHead className="bg-wash text-right text-foreground">
                <span aria-hidden>= </span>Total owned
              </TableHead>
              <TableHead className="text-right">Fair value / token</TableHead>
              <TableHead className="text-right">Position value</TableHead>
              <TableHead className="text-right">Face · discount</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Maturity</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {summary.holdings.map((h) => (
              <AssetRow key={h.key} h={h} />
            ))}
            <UsdcRow balance={summary.usdc} />
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={5} className="font-medium">
                Total holdings
                {summary.unpriced.length > 0 && (
                  <span className="ml-2 text-sm font-normal text-warning">
                    excludes {summary.unpriced.map((h) => h.symbol).join(", ")} (price stale)
                  </span>
                )}
              </TableCell>
              <TableCell className={cn(NUM, "font-medium")}>{formatUsdc(holdingsTotal)}</TableCell>
              <TableCell colSpan={4} />
            </TableRow>
          </TableFooter>
        </DataTable>
        </div>
        <div className="md:hidden">
          <ul aria-label="Holdings">
            {summary.holdings.map((h) => (
              <AssetCard key={h.key} h={h} />
            ))}
            <UsdcCard balance={summary.usdc} />
          </ul>
          <div className="flex items-baseline justify-between gap-4 border-t border-line-strong px-(--card-spacing) pt-4 font-medium">
            <span>Total holdings</span>
            <span className="tabular-nums">{formatUsdc(holdingsTotal)}</span>
          </div>
          {summary.unpriced.length > 0 && (
            <p className="px-(--card-spacing) pt-1 text-sm text-warning">
              Excludes {summary.unpriced.map((h) => h.symbol).join(", ")} (price stale)
            </p>
          )}
        </div>
        </>
      )}
    </BlockCard>
  );
}
