"use client";

import { useState } from "react";

import { mockUSDCAbi } from "@/abi";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useDeployment } from "@/hooks/use-deployment";
import { useTx } from "@/hooks/use-tx";
import { formatUsdc, parseUsdc } from "@/lib/format";

import type { StepState } from "./checklist";

/** MockUSDC.faucet caps each call at 10,000 USDC (6dp). */
export const FAUCET_MAX = 10_000n * 10n ** 6n;

export function FaucetCard({
  balance,
  isLoading,
  state = "current",
}: {
  balance: bigint;
  isLoading: boolean;
  /** setup-flow state; only the current step gets the primary button */
  state?: StepState;
}) {
  const { deployment } = useDeployment();
  const { send, isPending } = useTx();
  const [text, setText] = useState("10000");
  const [amount, setAmount] = useState<bigint | undefined>(parseUsdc("10000"));

  let blocker: string | undefined;
  if (amount === undefined) blocker = "Enter a valid amount.";
  else if (amount === 0n) blocker = "Amount must be greater than zero.";
  else if (amount > FAUCET_MAX) blocker = `Maximum ${formatUsdc(FAUCET_MAX, 0)} per request.`;

  async function mint() {
    if (blocker || amount === undefined) return;
    await send({
      label: "Mint test USDC",
      address: deployment.MockUSDC,
      abi: mockUSDCAbi,
      functionName: "faucet",
      args: [amount],
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Test USDC faucet</CardTitle>
        <CardDescription className="max-w-[70ch]">
          Mock USDC has no value. Request up to {formatUsdc(FAUCET_MAX, 0)} per call, as often as you like.
        </CardDescription>
        <CardAction className="text-right">
          <p className="text-xs font-medium text-muted-foreground">Balance</p>
          {isLoading ? (
            <Skeleton className="ml-auto mt-0.5 h-5 w-16" />
          ) : (
            <p className="font-semibold tabular-nums text-foreground">{formatUsdc(balance)}</p>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <TokenAmountInput
          label="Amount"
          value={text}
          decimals={6}
          max={FAUCET_MAX}
          maxLabel="per-call limit"
          symbol="USDC"
          disabled={isPending}
          onChange={(t, p) => {
            setText(t);
            setAmount(p);
          }}
        />
        <Button
          variant={state === "current" ? "default" : "outline"}
          className="w-full sm:w-auto"
          disabled={blocker !== undefined || isPending}
          onClick={() => void mint()}
        >
          {isPending ? "Confirming…" : "Get test USDC"}
        </Button>
      </CardContent>
    </Card>
  );
}
