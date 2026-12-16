"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { CircleAlert } from "lucide-react";
import { erc20Abi, type Address } from "viem";
import { useReadContract } from "wagmi";

import { rWAMarketplaceAbi } from "@/abi";
import { AddressLabel, AppStageBadge, GuardedButton } from "@/components/onboarding-shared";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DetailsField, DetailsGrid, DetailsList, DetailsSection, ExpandableRow, ExpandableTable,
} from "@/components/ui/expandable-table";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDeployment } from "@/hooks/use-deployment";
import { useCancelListing, type SellerListing } from "@/hooks/use-market-actions";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { useTx } from "@/hooks/use-tx";
import { STATUS_LABELS } from "@/lib/assets";
import { explorerTxUrl } from "@/lib/explorer";
import { formatDate, formatToken, formatUsdc, shortHash } from "@/lib/format";
import { displayStage, tokenSymbolOf, type Application } from "@/lib/onboarding";
import { guards, type GuardCtx, type GuardResult } from "@/lib/onboarding-guards";

import { discountText } from "./logic";

const WAD = 10n ** 18n;
const FACE = 1_000_000n; // 1 USDC (6dp) face per token
const TOKENS_PER_USDC_UNIT = 10n ** 12n;

/** Columns declared by the table header (data + actions; the toggle is added by the row). */
const TOKEN_COLUMNS = 6;

/** Tables sit flush in a panel; the first and last cell align with the panel padding. */
const TABLE_EDGE =
  "px-0 [&_td:first-child]:pl-(--card-spacing) [&_td:last-child]:pr-(--card-spacing) [&_th:first-child]:pl-(--card-spacing) [&_th:last-child]:pr-(--card-spacing)";

/** Section D: one row per tokenized application of the issuer (spec 6.3 D). */
export function MyTokens({
  apps, ctxById, listings, listingsLoading, selectedId,
}: {
  apps: Application[];
  ctxById: Map<bigint, GuardCtx>;
  listings: SellerListing[];
  listingsLoading: boolean;
  /** Application focused via ?app=<id>: its token row opens by default. */
  selectedId?: bigint;
}) {
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle>My tokens</CardTitle>
      </CardHeader>
      <CardContent className={apps.length === 0 ? undefined : TABLE_EDGE}>
        {apps.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">
            No tokenized work orders yet. Tokenize an approved application to mint its tokens.
          </p>
        ) : (
          <ExpandableTable
            aria-label="My tokens"
            header={
              <>
                <TableHead>Token</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">My balance</TableHead>
                <TableHead className="text-right">Fair value</TableHead>
                <TableHead>Due</TableHead>
                <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
              </>
            }
          >
            {apps.map((app) => {
              const ctx = ctxById.get(app.id);
              const mine = listings.filter((l) => app.token && l.asset.toLowerCase() === app.token.toLowerCase());
              return ctx ? (
                <TokenRow
                  key={app.id.toString()}
                  app={app}
                  ctx={ctx}
                  listings={mine}
                  listingsLoading={listingsLoading}
                  focused={app.id === selectedId}
                />
              ) : null;
            })}
          </ExpandableTable>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Collapsed: token, status (plus a live-listing indicator), my balance, fair value, due, Cancel listing.
 * Details: supply and settlement facts, List on marketplace, Redeem at par, listing history.
 * Closed by default; only the row focused through ?app=<id> starts open (the list and redeem flows deep-link there).
 */
function TokenRow({
  app, ctx, listings, listingsLoading, focused,
}: { app: Application; ctx: GuardCtx; listings: SellerListing[]; listingsLoading: boolean; focused: boolean }) {
  const symbol = tokenSymbolOf(app.id);
  const token = app.token as Address;
  const t = ctx.token;
  const supply = app.faceAmount * TOKENS_PER_USDC_UNIT;
  const stage = ctx.now !== undefined ? displayStage(app, t?.status, ctx.now) : undefined;
  const live = listings.filter((l) => l.remaining > 0n);
  const stale = !!t && (t.status === 2 || t.status === 3) && live.length > 0;

  const rowId = app.id.toString();

  const settlement =
    app.state === "Repaid"
      ? `Paid ${formatDate(app.repaidAt, { time: true })}`
      : app.state === "WrittenOff"
        ? "Written off"
        : t?.status === 3
          ? "Settled, needs reconcile"
          : t?.status === 2
            ? "Defaulted"
            : "Awaiting debtor payment";

  return (
    <ExpandableRow
      id={rowId}
      label={symbol}
      colSpan={TOKEN_COLUMNS}
      defaultOpen={focused}
      testId={`token-${symbol}`}
      cells={
        <>
          <TableCell>
            <span className="flex items-center gap-2">
              <span className="font-mono text-sm leading-5 font-semibold">{symbol}</span>
              <AddressLabel address={token} showPersona={false} />
            </span>
            <span className="block text-[13px] leading-[18px] text-muted-foreground">Work order {app.workOrderRef}</span>
          </TableCell>
          <TableCell>
            <div className="flex flex-col items-start gap-1">
              {stage ? <AppStageBadge stage={stage} /> : <span className="text-muted-foreground">…</span>}
              {stale ? (
                <Badge variant="negative">Stale listing</Badge>
              ) : live.length > 0 ? (
                <Badge variant="info">Listed</Badge>
              ) : null}
            </div>
          </TableCell>
          <TableCell className="text-right font-medium tabular-nums" data-testid="token-balance">
            {ctx.balance !== undefined ? formatToken(ctx.balance) : "…"}
          </TableCell>
          <TableCell className="text-right tabular-nums">{t?.fairValue !== undefined ? formatUsdc(t.fairValue, 4) : "…"}</TableCell>
          <TableCell className="tabular-nums">{formatDate(app.dueDate)}</TableCell>
        </>
      }
      actions={
        live.length > 0 ? (
          <div className="flex flex-col items-end gap-2">
            {live.map((l) => (
              <CancelListingButton
                key={l.id.toString()}
                id={l.id}
                label={live.length > 1 ? `Cancel listing #${l.id.toString()}` : undefined}
              />
            ))}
          </div>
        ) : undefined
      }
      details={
        <div className="space-y-5">
          {stale && (
            <div role="alert" className="space-y-2 rounded-lg border border-negative-border bg-negative-soft px-3 py-2 text-sm text-negative">
              {live.map((l) => (
                <div key={l.id.toString()} className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2">
                    <CircleAlert className="size-4 shrink-0" aria-hidden />
                    You still have a live listing at {formatUsdc(l.pricePerToken, 4)}; cancel it
                  </p>
                  <CancelListingButton id={l.id} />
                </div>
              ))}
            </div>
          )}

          <DetailsGrid>
            <DetailsSection title="Supply and settlement">
              <DetailsList>
                <DetailsField label="Supply">{formatToken(supply)}</DetailsField>
                <DetailsField label="Token status">{t ? (STATUS_LABELS[t.status] ?? "Active") : "…"}</DetailsField>
                <DetailsField label="Due (chain time)">{formatDate(app.dueDate, { time: true })}</DetailsField>
                <DetailsField label="Settlement">{settlement}</DetailsField>
              </DetailsList>
              <p className="text-[13px]">
                <Link href={`/journey/${app.id}`} className="text-primary hover:underline">View journey</Link>
                {" · "}
                <Link href={`/market?asset=${token}`} className="text-primary hover:underline">Market</Link>
              </p>
            </DetailsSection>
            <DetailsSection title="List on marketplace" className="@2xl:col-span-2">
              <ListPanel app={app} ctx={ctx} listings={listings} />
            </DetailsSection>
            <DetailsSection title="Redeem at par">
              <RedeemPanel app={app} ctx={ctx} live={live} />
            </DetailsSection>
            <DetailsSection title="Listing history" className="@2xl:col-span-2">
              <ListingsTable listings={listings} isLoading={listingsLoading} />
            </DetailsSection>
          </DetailsGrid>
        </div>
      }
    />
  );
}

/** Approve then list, as two explicit steps (spec 6.3 D, labels "Approve WO-<id> (1/2)" and "List on marketplace (2/2)"). */
function ListPanel({ app, ctx, listings }: { app: Application; ctx: GuardCtx; listings: SellerListing[] }) {
  const { deployment } = useDeployment();
  const { send, isPending } = useTx();
  const symbol = tokenSymbolOf(app.id);
  const token = app.token as Address;
  const [amountText, setAmountText] = useState("");
  const [amount, setAmount] = useState<bigint | undefined>();
  const [priceText, setPriceText] = useState("");
  const [price, setPrice] = useState<bigint | undefined>();

  const allowanceQ = useReadContract({
    address: token,
    abi: erc20Abi,
    functionName: "allowance",
    args: ctx.account ? [ctx.account, deployment.RWAMarketplace] : undefined,
    chainId: deployment.chainId,
    query: { enabled: !!ctx.account && !!app.token },
  });
  const allowance = allowanceQ.data;

  // The marketplace pulls tokens at fill time, so the approval must also cover what is already listed on this token.
  const alreadyListed = listings.reduce((s, l) => s + l.remaining, 0n);
  const required = amount !== undefined ? amount + alreadyListed : undefined;

  const listGuard = guards.list(app, { ...ctx, amount: amount ?? 0n });
  const base: GuardResult = !listGuard.ok
    ? listGuard
    : price === undefined || price === 0n
      ? { ok: false, reason: "Enter a price" }
      : allowanceQ.error
        ? { ok: false, reason: `Could not read the current approval: ${allowanceQ.error.message}` }
        : allowance === undefined || required === undefined
          ? { ok: false, reason: "Loading…" }
          : { ok: true };
  const approved = allowance !== undefined && required !== undefined && allowance >= required;
  const step1: GuardResult = !base.ok ? base : approved ? { ok: false, reason: `Already approved: continue with step 2.` } : { ok: true };
  const step2: GuardResult = !base.ok ? base : !approved ? { ok: false, reason: `Approve ${symbol} first (step 1).` } : { ok: true };

  async function approve() {
    if (!step1.ok || required === undefined) return;
    await send({
      label: `Approve ${symbol} (1/2)`,
      address: token,
      abi: erc20Abi,
      functionName: "approve",
      args: [deployment.RWAMarketplace, required],
    });
    void allowanceQ.refetch();
  }

  async function list() {
    if (!step2.ok || amount === undefined || price === undefined) return;
    const res = await send({
      label: "List on marketplace (2/2)",
      address: deployment.RWAMarketplace,
      abi: rWAMarketplaceAbi,
      functionName: "list",
      args: [token, amount, price],
    });
    if (res) {
      setAmountText("");
      setAmount(undefined);
      setPriceText("");
      setPrice(undefined);
    }
    void allowanceQ.refetch();
  }

  const proceeds = amount !== undefined && price !== undefined && amount > 0n ? (amount * price) / WAD : undefined;

  return (
    <div className="@container space-y-3" data-testid={`list-${symbol}`}>
      <TokenAmountInput
        label={`Amount (${symbol})`}
        value={amountText}
        decimals={18}
        max={ctx.balance}
        maxLabel="balance"
        symbol={symbol}
        disabled={isPending}
        onChange={(txt, p) => {
          setAmountText(txt);
          setAmount(p);
        }}
      />
      <TokenAmountInput
        label="Price per token"
        value={priceText}
        decimals={6}
        symbol="USDC"
        placeholder={ctx.token?.fairValue !== undefined ? formatUsdc(ctx.token.fairValue, 4).replace("$", "") : "0.96"}
        disabled={isPending}
        onChange={(txt, p) => {
          setPriceText(txt);
          setPrice(p);
        }}
      />
      <p className="text-[13px] leading-[18px] text-muted-foreground" aria-live="polite">
        {price !== undefined && price > 0n ? (
          <>
            {discountText(price, ctx.token?.fairValue, "fair value")} · {discountText(price, FACE, "face")}
            {proceeds !== undefined && <> · full-fill proceeds {formatUsdc(proceeds)}</>}
          </>
        ) : (
          <>Fair value {ctx.token?.fairValue !== undefined ? formatUsdc(ctx.token.fairValue, 4) : "…"} · face $1.0000</>
        )}
        {alreadyListed > 0n && <> · {formatToken(alreadyListed)} already listed (included in the approval)</>}
      </p>
      <ol className="grid gap-3 @md:grid-cols-2">
        <li className="space-y-1">
          <p className="text-[13px] leading-[18px] text-muted-foreground">
            Step 1: allow the marketplace to transfer {symbol}
            {allowance !== undefined && <> (current approval {formatToken(allowance)})</>}
          </p>
          <GuardedButton guard={step1} isPending={isPending} variant={approved ? "outline" : "default"} onClick={() => void approve()}>
            Approve {symbol}
          </GuardedButton>
        </li>
        <li className="space-y-1">
          <p className="text-[13px] leading-[18px] text-muted-foreground">Step 2: create the listing (tokens stay in your wallet until filled)</p>
          <GuardedButton guard={step2} isPending={isPending} onClick={() => void list()}>
            List on marketplace
          </GuardedButton>
        </li>
      </ol>
    </div>
  );
}

function CancelListingButton({ id, remaining, label = "Cancel listing" }: { id: bigint; remaining?: bigint; label?: string }) {
  const { cancelListing, isPending } = useCancelListing();
  const guard: GuardResult = remaining !== undefined && remaining === 0n ? { ok: false, reason: "Fully filled" } : { ok: true };
  return (
    <GuardedButton guard={guard} isPending={isPending} size="sm" variant="outline" onClick={() => void cancelListing(id)}>
      {label}
    </GuardedButton>
  );
}

/** Redeem at par after settlement; warns about live listings that would become unfillable (spec 6.3 D). */
function RedeemPanel({ app, ctx, live }: { app: Application; ctx: GuardCtx; live: SellerListing[] }) {
  const actions = useOnboardingActions();
  const symbol = tokenSymbolOf(app.id);
  const ackId = useId();
  const [open, setOpen] = useState(false);
  const [amountText, setAmountText] = useState("");
  const [amount, setAmount] = useState<bigint | undefined>();
  const [ack, setAck] = useState(false);

  const openGuard = guards.redeem(app, ctx);
  const confirmGuard = guards.redeem(app, { ...ctx, amount: amount ?? 0n });
  const blockedByListings = live.length > 0 && !ack;
  const final: GuardResult = !confirmGuard.ok
    ? confirmGuard
    : blockedByListings
      ? { ok: false, reason: "Cancel your live listings first, or tick the box below." }
      : { ok: true };

  async function redeem() {
    if (!final.ok || amount === undefined) return;
    const res = await actions.redeem(app.token as Address, symbol, amount);
    if (res) {
      setOpen(false);
      setAmountText("");
      setAmount(undefined);
      setAck(false);
    }
  }

  return (
    <div className="space-y-3">
      <GuardedButton guard={openGuard} isPending={actions.isPending} variant="outline" onClick={() => setOpen(true)}>
        Redeem at par
      </GuardedButton>
      <Dialog open={open} onOpenChange={(o) => !actions.isPending && setOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Redeem {symbol} at par</DialogTitle>
            <DialogDescription>Burns your tokens and pays 1 USDC per token from the settlement pool.</DialogDescription>
          </DialogHeader>
          {live.length > 0 && (
            <div className="space-y-2 rounded-lg border border-caution-border bg-caution-soft px-3 py-2 text-sm text-caution" role="alert">
              <p>Redeeming leaves these listings unfillable; cancel them first</p>
              {live.map((l) => (
                <div key={l.id.toString()} className="flex items-center justify-between gap-2">
                  <span className="tabular-nums">
                    #{l.id.toString()}: {formatToken(l.remaining)} at {formatUsdc(l.pricePerToken, 4)}
                  </span>
                  <CancelListingButton id={l.id} remaining={l.remaining} />
                </div>
              ))}
              <label htmlFor={ackId} className="flex items-center gap-2 text-xs">
                <input id={ackId} type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="size-4 accent-primary" />
                I understand these listings will fail
              </label>
            </div>
          )}
          <TokenAmountInput
            label={`Amount (${symbol})`}
            value={amountText}
            decimals={18}
            max={ctx.balance}
            maxLabel="balance"
            symbol={symbol}
            disabled={actions.isPending}
            onChange={(txt, p) => {
              setAmountText(txt);
              setAmount(p);
            }}
          />
          {amount !== undefined && amount > 0n && (
            <p className="text-[13px] text-muted-foreground">You receive {formatUsdc((amount * FACE) / WAD)}.</p>
          )}
          <DialogFooter className="items-start">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={actions.isPending}>
              Back
            </Button>
            <GuardedButton guard={final} isPending={actions.isPending} onClick={() => void redeem()}>
              {actions.isPending ? "Redeeming…" : `Redeem ${symbol}`}
            </GuardedButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Listings of this token by the issuer, with their fills (useSellerListings). */
function ListingsTable({ listings, isLoading }: { listings: SellerListing[]; isLoading: boolean }) {
  const { chainId } = useDeployment();
  if (isLoading) return <p className="text-[13px] text-muted-foreground">Loading listings…</p>;
  if (listings.length === 0) return <p className="text-[13px] text-muted-foreground">No listings yet.</p>;
  return (
    <div className="space-y-4">
      {listings.map((l) => (
        <div key={l.id.toString()} className="space-y-2" data-testid={`listing-${l.id}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">
              Listing #{l.id.toString()} · {formatUsdc(l.pricePerToken, 4)} per token ·{" "}
              <span className="tabular-nums">{formatToken(l.remaining)} remaining</span>
              {l.remaining === 0n && <span className="text-muted-foreground"> (fully filled)</span>}
            </p>
            {l.remaining > 0n && <CancelListingButton id={l.id} remaining={l.remaining} />}
          </div>
          {l.fills.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">No fills yet.</p>
          ) : (
            <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Buyer</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">USDC received</TableHead>
                  <TableHead className="text-right">Fair value at fill</TableHead>
                  <TableHead>Time (chain)</TableHead>
                  <TableHead>Tx</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {l.fills.map((f, i) => {
                  const url = explorerTxUrl(chainId, f.txHash);
                  return (
                    <TableRow key={`${f.txHash}-${i}`}>
                      <TableCell><AddressLabel address={f.buyer} /></TableCell>
                      <TableCell className="text-right tabular-nums">{formatToken(f.amount)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatUsdc(f.usdcPaid)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatUsdc(f.fairValueAtFill, 4)}</TableCell>
                      <TableCell>{f.timestamp ? formatDate(f.timestamp, { time: true }) : "—"}</TableCell>
                      <TableCell className="font-mono text-[13px] text-muted-foreground">
                        {url ? (
                          <a href={url} target="_blank" rel="noopener noreferrer" className="hover:underline">{shortHash(f.txHash)}</a>
                        ) : (
                          <span title={f.txHash}>{shortHash(f.txHash)}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
