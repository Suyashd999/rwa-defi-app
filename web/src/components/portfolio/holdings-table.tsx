import Link from "next/link";

import { AssetStatusBadge } from "@/components/asset-status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DetailsField, DetailsGrid, DetailsList, DetailsSection, ExpandableRow, ExpandableTable,
} from "@/components/ui/expandable-table";
import { Skeleton } from "@/components/ui/skeleton";
import { TableBody, TableCell, TableFooter, TableHead, TableRow } from "@/components/ui/table";
import { AddressLabel } from "@/components/onboarding-shared";
import { CopyHash } from "@/components/market/copy-hash";
import { formatBps, formatDate, formatFixed, formatToken, formatUsdc } from "@/lib/format";

import type { HoldingRow, PortfolioSummary } from "./compute";
import { StalePrice, TABLE_EDGE } from "./metric";
import { RedeemButton } from "./redeem-button";

const NUM = "text-right tabular-nums";
const DASH = <span className="text-muted-foreground">—</span>;

function qty(v: bigint) {
  return v === 0n ? DASH : formatToken(v);
}

/** Secondary facts for a holding, shown when its row is opened. */
function AssetDetails({ h }: { h: HoldingRow }) {
  const { info } = h;
  const { config } = info;
  const isCashFlow = config.kind === 0;
  const hasFace = info.faceValuePerToken > 0n;
  return (
    <DetailsGrid>
      <DetailsSection title="Terms">
        <DetailsList>
          <DetailsField label="Type">{config.kindLabel}</DetailsField>
          <DetailsField label="Face value">{hasFace ? formatUsdc(info.faceValuePerToken, 4) : "n/a (spot-priced)"}</DetailsField>
          <DetailsField label="Maturity">{formatDate(info.maturity, { time: true })}</DetailsField>
          {isCashFlow && <DetailsField label="Discount rate">{formatBps(config.discountRateBps)} / yr</DetailsField>}
          <DetailsField label="Max LTV / threshold">
            {formatBps(config.maxLtvBps, 0)} / {formatBps(config.liqThresholdBps, 0)}
          </DetailsField>
        </DetailsList>
      </DetailsSection>
      <DetailsSection title="Token">
        <DetailsList>
          <DetailsField label="Contract">
            <AddressLabel address={info.address} showPersona={false} />
          </DetailsField>
          <DetailsField label="Legal documents">
            <CopyHash value={info.documentHash} />
          </DetailsField>
          <DetailsField label="Provenance and pricing">
            <Link
              href={`/market?asset=${info.address.toLowerCase()}`}
              className="text-primary underline-offset-4 hover:underline"
            >
              View on Market
            </Link>
          </DetailsField>
        </DetailsList>
      </DetailsSection>
      {info.status === 1 && (
        <DetailsSection title="Grace period">
          <p className="text-sm text-muted-foreground">
            Grace period ends {formatDate(info.graceEndsAt, { time: true })}.
          </p>
        </DetailsSection>
      )}
      {info.status === 2 && (
        <DetailsSection title="Defaulted">
          <p className="text-sm text-muted-foreground">Defaulted assets are priced with PD = 100%.</p>
        </DetailsSection>
      )}
      {info.status === 3 && (
        <DetailsSection title="Redeem at par">
          <p className="text-sm text-muted-foreground">
            {h.symbol} has settled. Burn tokens from your wallet and receive {formatUsdc(info.faceValuePerToken, 4)} USDC
            each. Tokens locked as vault collateral are redeemed with &ldquo;Settle collateral&rdquo; on the Vault tab.
          </p>
          <DetailsList>
            <DetailsField label="Settlement pool">{formatUsdc(info.settlementPool)}</DetailsField>
          </DetailsList>
        </DetailsSection>
      )}
    </DetailsGrid>
  );
}

function AssetRow({ h, showActions, columns }: { h: HoldingRow; showActions: boolean; columns: number }) {
  const { info } = h;
  const hasFace = info.faceValuePerToken > 0n;
  const discount = info.discountToFaceBps;
  return (
    <ExpandableRow
      id={info.address.toLowerCase()}
      label={h.symbol}
      colSpan={columns}
      details={<AssetDetails h={h} />}
      actions={showActions ? <RedeemButton h={h} /> : undefined}
      cells={
        <>
          <TableCell>
            <div className="font-medium text-foreground">{h.symbol}</div>
            <div className="text-[13px] leading-[18px] text-muted-foreground">{info.config.kindLabel}</div>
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
                <div className="text-[13px] leading-[18px] text-muted-foreground">
                  {discount === undefined ? "—" : `${formatBps(discount, 1)} discount`}
                </div>
              </>
            ) : (
              <span className="text-[13px] text-muted-foreground">No face value</span>
            )}
          </TableCell>
          <TableCell>
            <AssetStatusBadge status={info.status} />
          </TableCell>
          <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(info.maturity)}</TableCell>
        </>
      }
    />
  );
}

function UsdcRow({ balance, showActions }: { balance: bigint; showActions: boolean }) {
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium text-foreground">USDC</div>
        <div className="text-[13px] leading-[18px] text-muted-foreground">Cash</div>
      </TableCell>
      <TableCell className={NUM}>{formatFixed(balance, 6, 2)}</TableCell>
      <TableCell className={NUM}>{DASH}</TableCell>
      <TableCell className={`${NUM} font-medium`}>{formatFixed(balance, 6, 2)}</TableCell>
      <TableCell className={NUM}>{formatUsdc(1_000_000n, 4)}</TableCell>
      <TableCell className={`${NUM} font-semibold`}>{formatUsdc(balance)}</TableCell>
      <TableCell className={NUM}>{DASH}</TableCell>
      <TableCell>
        <Badge variant="neutral">Stablecoin</Badge>
      </TableCell>
      <TableCell>{DASH}</TableCell>
      {showActions && <TableCell />}
      {/* Cash has no further detail: an empty cell keeps the toggle column aligned. */}
      <TableCell />
    </TableRow>
  );
}

export function HoldingsTable({ summary, loading }: { summary: PortfolioSummary; loading: boolean }) {
  const holdingsTotal = summary.usdc + summary.assetValue;
  // Same condition RedeemButton uses to render: only show the Actions column when some row has an action.
  const showActions = summary.holdings.some((h) => h.info.status === 3 && h.wallet > 0n);
  const columns = showActions ? 10 : 9;
  return (
    <Card id="holdings" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>Holdings</CardTitle>
        <CardDescription className="max-w-[70ch]">
          Total owned = wallet balance + collateral locked in the vault, valued at the on-chain fair value.
        </CardDescription>
      </CardHeader>
      <CardContent className={TABLE_EDGE}>
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <ExpandableTable
            header={
              <>
                <TableHead>Asset</TableHead>
                <TableHead className="text-right">Wallet</TableHead>
                <TableHead className="text-right">Locked in vault</TableHead>
                <TableHead className="text-right">Total owned</TableHead>
                <TableHead className="text-right">Fair value / token</TableHead>
                <TableHead className="text-right">Position value</TableHead>
                <TableHead className="text-right">Face · discount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Maturity</TableHead>
                {showActions && <TableHead className="text-right">Actions</TableHead>}
              </>
            }
            footer={
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={5} className="font-medium">
                    Total holdings
                    {summary.unpriced.length > 0 && (
                      <span className="ml-2 text-[13px] font-normal text-caution">
                        excludes {summary.unpriced.map((h) => h.symbol).join(", ")} (price stale)
                      </span>
                    )}
                  </TableCell>
                  <TableCell className={`${NUM} font-semibold`}>{formatUsdc(holdingsTotal)}</TableCell>
                  <TableCell colSpan={showActions ? 5 : 4} />
                </TableRow>
              </TableFooter>
            }
          >
            {summary.holdings.map((h) => (
              <AssetRow key={h.info.address} h={h} showActions={showActions} columns={columns} />
            ))}
            <TableBody>
              <UsdcRow balance={summary.usdc} showActions={showActions} />
            </TableBody>
          </ExpandableTable>
        )}
      </CardContent>
    </Card>
  );
}
