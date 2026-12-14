import Link from "next/link";

import { AssetStatusBadge } from "@/components/asset-status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatBps, formatDate, formatFixed, formatToken, formatUsdc } from "@/lib/format";

import type { HoldingRow, PortfolioSummary } from "./compute";
import { StalePrice } from "./metric";
import { RedeemButton } from "./redeem-button";

const NUM = "text-right tabular-nums";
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
      <TableCell className={NUM}>{qty(h.wallet)}</TableCell>
      <TableCell className={NUM}>
        {h.locked === 0n ? (
          DASH
        ) : (
          <Link href="/vault" className="underline-offset-4 hover:underline">
            {formatToken(h.locked)}
          </Link>
        )}
      </TableCell>
      <TableCell className={`${NUM} font-medium`}>{formatToken(h.total)}</TableCell>
      <TableCell className={NUM}>
        {h.fairValue === undefined ? <StalePrice /> : formatUsdc(h.fairValue, 4)}
      </TableCell>
      <TableCell className={`${NUM} font-semibold`}>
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
      <TableCell className="whitespace-nowrap">{formatDate(info.maturity)}</TableCell>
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
      <TableCell className={NUM}>{formatFixed(balance, 6, 2)}</TableCell>
      <TableCell className={NUM}>{DASH}</TableCell>
      <TableCell className={`${NUM} font-medium`}>{formatFixed(balance, 6, 2)}</TableCell>
      <TableCell className={NUM}>{formatUsdc(1_000_000n, 4)}</TableCell>
      <TableCell className={`${NUM} font-semibold`}>{formatUsdc(balance)}</TableCell>
      <TableCell className={NUM}>{DASH}</TableCell>
      <TableCell>
        <Badge variant="secondary">Stablecoin</Badge>
      </TableCell>
      <TableCell>{DASH}</TableCell>
      <TableCell />
    </TableRow>
  );
}

export function HoldingsTable({ summary, loading }: { summary: PortfolioSummary; loading: boolean }) {
  const holdingsTotal = summary.usdc + summary.assetValue;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Holdings</CardTitle>
        <CardDescription>
          Total owned = wallet balance + collateral locked in the vault, valued at the on-chain fair value.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Asset</TableHead>
                <TableHead className="text-right">Wallet</TableHead>
                <TableHead className="text-right">Locked in vault</TableHead>
                <TableHead className="text-right">Total owned</TableHead>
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
                <AssetRow key={h.info.address} h={h} />
              ))}
              <UsdcRow balance={summary.usdc} />
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={5} className="font-medium">
                  Total holdings
                  {summary.unpriced.length > 0 && (
                    <span className="ml-2 text-xs font-normal text-amber-400">
                      excludes {summary.unpriced.map((h) => h.symbol).join(", ")} (price stale)
                    </span>
                  )}
                </TableCell>
                <TableCell className={`${NUM} font-semibold`}>{formatUsdc(holdingsTotal)}</TableCell>
                <TableCell colSpan={4} />
              </TableRow>
            </TableFooter>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
