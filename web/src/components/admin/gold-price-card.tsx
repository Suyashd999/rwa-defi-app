"use client";

import { useState } from "react";

import { riskEngineAbi } from "@/abi";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Badge } from "@/components/ui/badge";
import type { AssetInfo } from "@/hooks/use-assets";
import type { UseRoles } from "@/hooks/use-roles";
import { useDeployment } from "@/hooks/use-deployment";
import { useTx } from "@/hooks/use-tx";
import { formatDate, formatDuration, formatUsdc } from "@/lib/format";

import { ActionButton, AdminCard, Col, KV, PreviewBox, TwoCol, Warn } from "./admin-ui";
import { MAX_MOVE_BPS, priceAge, priceMove } from "./logic";
import type { AdminChain } from "./use-admin-chain";

/** PRICE_FEEDER (+ RISK_ADMIN to bypass the ±20% guard): setPrice(GOLD, price). */
export function GoldPriceCard({
  gold,
  roles,
  chain,
}: {
  gold: AssetInfo | undefined;
  roles: UseRoles;
  chain: AdminChain;
}) {
  const { deployment } = useDeployment();
  const { send, isPending } = useTx();
  const [text, setText] = useState("");
  const [price, setPrice] = useState<bigint | undefined>();

  const allowed = roles.priceFeeder;
  const spot = gold?.spot.usdPerToken ?? 0n;
  const updatedAt = gold?.spot.updatedAt ?? 0n;
  const maxAge = gold?.config.maxPriceAge ?? 0n;
  const age = priceAge(chain.now, updatedAt);
  const neverPushed = updatedAt === 0n;
  const stale = !neverPushed && age > maxAge;
  const move = price !== undefined ? priceMove(spot, price) : undefined;
  const guardBlocks = !!move?.exceedsGuard && !roles.riskAdmin;

  const push = async (value: bigint, label: string) => {
    if (!gold) return null;
    return send({
      label,
      address: deployment.RiskEngine,
      abi: riskEngineAbi,
      functionName: "setPrice",
      args: [gold.address, value],
    });
  };

  const submit = async () => {
    if (price === undefined) return;
    const res = await push(price, `Set ${gold?.symbol ?? "GOLD"} price`);
    if (res) {
      setText("");
      setPrice(undefined);
    }
  };

  const reason = !gold
    ? "Gold asset not loaded."
    : price === undefined || price === 0n
      ? "Enter a price above 0."
      : guardBlocks
        ? `Move exceeds the ±${Number(MAX_MOVE_BPS) / 100}% guard; only RISK_ADMIN can push it.`
        : false;

  return (
    <AdminCard
      id="gold-price"
      title="Gold price feed"
      description="Push the GOLD-1G spot price (USDC per gram). Commodity fair value reverts when the last push is older than max price age."
      roles={[
        { label: "PRICE_FEEDER", held: roles.priceFeeder },
        { label: "RISK_ADMIN (no ±20% guard)", held: roles.riskAdmin },
      ]}
      allowed={allowed}
      lockedReason={
        roles.riskAdmin
          ? "RiskEngine.setPrice requires PRICE_FEEDER; RISK_ADMIN only lifts the ±20% guard for a feeder."
          : "Requires PRICE_FEEDER on the RiskEngine."
      }
    >
      <TwoCol>
        <Col>
          <TokenAmountInput
            label="New price (USDC per gram)"
            value={text}
            onChange={(t, p) => {
              setText(t);
              setPrice(p);
            }}
            decimals={6}
            symbol="USDC"
            disabled={!allowed}
          />
          {move && (
            <p className="text-[13px] leading-[18px] text-muted-foreground">
              Move vs current: {move.negative ? "−" : "+"}
              {(Number(move.diffBps) / 100).toFixed(2)}%
              {roles.riskAdmin ? " (RISK_ADMIN: guard bypassed)" : ""}
            </p>
          )}
          {guardBlocks && (
            <Warn tone="bad">
              This move is beyond ±{Number(MAX_MOVE_BPS) / 100}% per push. The contract rejects it (move too large) unless
              the caller also holds RISK_ADMIN. Split it into smaller steps.
            </Warn>
          )}

          <div className="flex flex-wrap items-start gap-2">
            <ActionButton onClick={submit} reason={reason} pending={isPending}>
              Set price
            </ActionButton>
            <ActionButton
              variant="outline"
              onClick={() => void push(spot, "Refresh GOLD price (same value)")}
              reason={spot === 0n ? "No existing price to refresh." : false}
              pending={isPending}
            >
              Refresh price (same value)
            </ActionButton>
          </div>
        </Col>

        <Col>
          <PreviewBox>
            <KV label="Current price" value={spot > 0n ? `${formatUsdc(spot, 4)} / g` : "never set"} />
            <KV label="Last update" value={neverPushed ? "—" : `${formatDuration(age)} ago · ${formatDate(updatedAt, { time: true })}`} />
            <KV label="Max price age" value={maxAge > 0n ? formatDuration(maxAge) : "—"} />
            <KV
              label="Status"
              value={
                neverPushed ? (
                  <Badge variant="negative">No price</Badge>
                ) : stale ? (
                  <Badge variant="negative">Stale · {formatDuration(age - maxAge)} past limit</Badge>
                ) : (
                  <Badge variant="positive">Fresh · {formatDuration(maxAge - age)} left</Badge>
                )
              }
            />
          </PreviewBox>
          {stale && <Warn>Price is stale: borrowing and liquidating against GOLD-1G is blocked until it is refreshed.</Warn>}
        </Col>
      </TwoCol>
    </AdminCard>
  );
}
