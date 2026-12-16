"use client";

import { useState } from "react";

import { rWAAssetTokenAbi } from "@/abi";
import { AssetStatusBadge } from "@/components/asset-status-badge";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Button } from "@/components/ui/button";
import { useDeployment } from "@/hooks/use-deployment";
import { useApproveAndSend, useTx } from "@/hooks/use-tx";
import { formatDate, formatDuration, formatUsdc, toInputString } from "@/lib/format";

import { ActionButton, AdminCard, Col, DangerZone, KV, PreviewBox, Subsection, TwoCol, Warn } from "./admin-ui";
import { settleBlockers, settlementRequired, settlementShortfall } from "./logic";
import type { AssetCardProps } from "./types";

/** OPERATOR: enterGrace / cure / markDefaulted / fundSettlement / markSettled. */
export function LifecycleCard({ asset, roles, chain }: AssetCardProps) {
  const { deployment } = useDeployment();
  const { send, isPending: txPending } = useTx();
  const { approveAndSend, isPending: approvePending } = useApproveAndSend();
  const pending = txPending || approvePending;
  const [text, setText] = useState("");
  const [amount, setAmount] = useState<bigint | undefined>();

  const allowed = roles.byAsset[asset.key].operator;
  const status = asset.status;
  const now = chain.now;

  const required = settlementRequired(asset.totalSupply, asset.faceValuePerToken);
  const shortfall = settlementShortfall(asset.totalSupply, asset.faceValuePerToken, asset.settlementPool);
  const graceLeft = asset.graceEndsAt > now ? asset.graceEndsAt - now : 0n;
  const maturityLeft = asset.maturity > now ? asset.maturity - now : 0n;
  const neverMatures = asset.maturity >= 4_102_444_800n;

  const call = (fn: "enterGrace" | "cure" | "markDefaulted" | "markSettled", label: string) =>
    send({ label: `${label} ${asset.symbol}`, address: asset.address, abi: rWAAssetTokenAbi, functionName: fn });

  const graceReason = status !== 0 && "Only an Active asset can enter grace.";
  const cureReason = status !== 1 && "Only an asset in Grace can be cured.";
  const defaultReason =
    status !== 1
      ? "Asset must be in Grace first."
      : graceLeft > 0n
        ? `Grace period still running: ${formatDuration(graceLeft)} left (ends ${formatDate(asset.graceEndsAt, { time: true })}).`
        : false;
  const blockers = settleBlockers({
    status,
    maturity: asset.maturity,
    now,
    pool: asset.settlementPool,
    required,
  });
  const settleReason =
    blockers.length === 0
      ? false
      : blockers
          .map((b) =>
            b.startsWith("Maturity")
              ? neverMatures
                ? "Never matures."
                : `Maturity in ${formatDuration(maturityLeft)}.`
              : b,
          )
          .join(" ");

  const fundReason =
    amount === undefined || amount === 0n
      ? "Enter an amount."
      : amount > chain.usdcBalance
        ? "Amount exceeds your USDC balance."
        : false;

  const fund = async () => {
    if (!amount) return;
    const res = await approveAndSend({
      approvals: { token: deployment.MockUSDC, spender: asset.address, amount, symbol: "USDC" },
      tx: {
        label: `Fund ${asset.symbol} settlement`,
        address: asset.address,
        abi: rWAAssetTokenAbi,
        functionName: "fundSettlement",
        args: [amount],
      },
    });
    if (res) {
      setText("");
      setAmount(undefined);
    }
  };

  return (
    <AdminCard
      id="lifecycle"
      title="Lifecycle"
      description={`Move ${asset.symbol} through grace, default and settlement. Redemptions open once it is Settled.`}
      roles={[{ label: "OPERATOR", held: allowed }]}
      allowed={allowed}
      lockedReason={`Requires OPERATOR_ROLE on ${asset.symbol}.`}
    >
      <TwoCol>
        <Col>
          <Subsection title="Grace and cure" description="Move an Active asset into grace, or cure it back while grace is running.">
            <PreviewBox>
              <KV label="Status" value={<AssetStatusBadge status={status} />} />
              <KV
                label="Grace ends"
                value={
                  status === 1
                    ? graceLeft > 0n
                      ? `in ${formatDuration(graceLeft)}`
                      : "elapsed: can default"
                    : "—"
                }
                tone={status === 1 && graceLeft === 0n ? "bad" : status === 1 ? "warn" : undefined}
              />
              <KV
                label="Maturity"
                value={neverMatures ? "Never" : maturityLeft > 0n ? `in ${formatDuration(maturityLeft)}` : "Reached"}
                tone={!neverMatures && maturityLeft === 0n ? "good" : undefined}
              />
            </PreviewBox>
            <div className="flex flex-wrap items-start gap-3">
              <ActionButton variant="outline" onClick={() => void call("enterGrace", "Enter grace:")} reason={graceReason} pending={pending}>
                Enter grace
              </ActionButton>
              <ActionButton variant="outline" onClick={() => void call("cure", "Cure")} reason={cureReason} pending={pending}>
                Cure
              </ActionButton>
            </div>
            {status === 2 && <Warn tone="bad">Defaulted: fair value is now face × (1 − LGD) regardless of PD.</Warn>}
          </Subsection>
        </Col>

        <Col>
          <Subsection title="Settlement funding">
            <PreviewBox>
              <KV label="Owed at par (supply × face)" value={formatUsdc(required)} />
              <KV label="Settlement pool" value={formatUsdc(asset.settlementPool)} />
              <KV label="Shortfall" value={formatUsdc(shortfall)} tone={shortfall > 0n ? "warn" : "good"} />
            </PreviewBox>
            <TokenAmountInput
              label="Fund settlement pool"
              value={text}
              onChange={(t, p) => {
                setText(t);
                setAmount(p);
              }}
              decimals={6}
              max={chain.usdcBalance}
              maxLabel="USDC balance"
              symbol="USDC"
              disabled={!allowed}
            />
            <div className="flex flex-wrap items-start gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!allowed || shortfall === 0n}
                onClick={() => {
                  setAmount(shortfall);
                  setText(toInputString(shortfall, 6));
                }}
              >
                Fill shortfall ({formatUsdc(shortfall)})
              </Button>
            </div>
            {status === 3 && <Warn tone="info">Already Settled: extra funding only tops up the redemption pool.</Warn>}
            <div className="flex flex-wrap items-start gap-3">
              <ActionButton onClick={fund} reason={fundReason} pending={pending}>
                Approve &amp; fund
              </ActionButton>
              <ActionButton onClick={() => void call("markSettled", "Mark settled:")} reason={settleReason} pending={pending}>
                Mark settled
              </ActionButton>
            </div>
          </Subsection>
        </Col>
      </TwoCol>

      <DangerZone description="Only available once the grace period has elapsed.">
        <ActionButton
          variant="destructive"
          onClick={() => void call("markDefaulted", "Mark defaulted:")}
          reason={defaultReason}
          pending={pending}
        >
          Mark defaulted
        </ActionButton>
      </DangerZone>
    </AdminCard>
  );
}
