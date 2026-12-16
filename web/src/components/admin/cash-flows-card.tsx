"use client";

import { useState } from "react";

import { rWAAssetTokenAbi } from "@/abi";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Button } from "@/components/ui/button";
import { useApproveAndSend } from "@/hooks/use-tx";
import { useDeployment } from "@/hooks/use-deployment";
import { formatToken, formatUsdc } from "@/lib/format";

import { ActionButton, AdminCard, Col, KV, PreviewBox, TwoCol, Warn } from "./admin-ui";
import { DEMO_DISTRIBUTION_USDC, payoutPerToken } from "./logic";
import type { AssetCardProps } from "./types";

/** OPERATOR: distributeProfit(amount) — pull USDC into the token and accrue it pro-rata to all holders. */
export function CashFlowsCard({ asset, roles, chain }: AssetCardProps) {
  const { deployment } = useDeployment();
  const { approveAndSend, isPending } = useApproveAndSend();
  const [text, setText] = useState("");
  const [amount, setAmount] = useState<bigint | undefined>();

  const allowed = roles.byAsset[asset.key].operator;
  const perToken = amount !== undefined ? payoutPerToken(amount, asset.totalSupply) : undefined;

  const reason =
    asset.totalSupply === 0n
      ? "No supply: nobody to pay (contract: no supply)."
      : amount === undefined || amount === 0n
        ? "Enter an amount."
        : amount > chain.usdcBalance
          ? "Amount exceeds your USDC balance."
          : false;

  const submit = async () => {
    if (!amount) return;
    const res = await approveAndSend({
      approvals: { token: deployment.MockUSDC, spender: asset.address, amount, symbol: "USDC" },
      tx: {
        label: `Distribute profit to ${asset.symbol}`,
        address: asset.address,
        abi: rWAAssetTokenAbi,
        functionName: "distributeProfit",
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
      id="cash-flows"
      title="Cash flows"
      description={`Distribute collected invoice profit to every ${asset.symbol} holder (and to the vault's collateral, which earns as a holder). Approves USDC first.`}
      roles={[{ label: "OPERATOR", held: allowed }]}
      allowed={allowed}
      lockedReason={`Requires OPERATOR_ROLE on ${asset.symbol}.`}
    >
      <TwoCol>
        <Col>
          <TokenAmountInput
            label="Profit to distribute"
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
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!allowed}
              onClick={() => {
                setText("2500");
                setAmount(DEMO_DISTRIBUTION_USDC);
              }}
            >
              Fill 2,500 USDC (demo step 5)
            </Button>
            <span className="text-[13px] leading-[18px] text-muted-foreground">Your USDC: {formatUsdc(chain.usdcBalance)}</span>
          </div>
          <ActionButton onClick={submit} reason={reason} pending={isPending}>
            Approve &amp; distribute
          </ActionButton>
        </Col>
        <Col>
          <PreviewBox>
            <KV label="Total supply" value={`${formatToken(asset.totalSupply)} ${asset.symbol}`} />
            <KV
              label="Payout per token"
              value={perToken !== undefined ? `${formatUsdc(perToken, 6)} USDC` : "—"}
              tone={perToken !== undefined ? "good" : undefined}
            />
            <KV
              label="Per 4,000 tokens (demo borrower)"
              value={perToken !== undefined ? formatUsdc(perToken * 4_000n) : "—"}
            />
          </PreviewBox>
          {amount !== undefined && asset.totalSupply > 0n && perToken === 0n && (
            <Warn>Amount is too small to move the accumulator; it is carried over, not lost.</Warn>
          )}
        </Col>
      </TwoCol>
    </AdminCard>
  );
}
