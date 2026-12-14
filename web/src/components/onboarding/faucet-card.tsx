"use client";

import { useState } from "react";

import { mockUSDCAbi } from "@/abi";
import { FormPanel } from "@/components/app/form-panel";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useDeployment } from "@/hooks/use-deployment";
import { useTx } from "@/hooks/use-tx";
import { formatUsdc, parseUsdc } from "@/lib/format";
import { cn } from "@/lib/utils";

/** MockUSDC.faucet caps each call at 10,000 USDC (6dp). */
export const FAUCET_MAX = 10_000n * 10n ** 6n;

/** The wallet's USDC balance: top-right of the card from sm up, on its own line above the field below sm. */
function BalanceLine({ balance, isLoading, className }: { balance: bigint; isLoading: boolean; className?: string }) {
  return (
    <span className={cn("flex items-baseline gap-2 text-sm text-foreground-soft", className)}>
      Balance
      {isLoading ? (
        <Skeleton className="inline-block h-5 w-16 align-middle" />
      ) : (
        <span className="text-base font-medium tabular-nums text-foreground">{formatUsdc(balance)}</span>
      )}
    </span>
  );
}

export function FaucetCard({ balance, isLoading }: { balance: bigint; isLoading: boolean }) {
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
    <FormPanel
      title="Test USDC faucet"
      description={`Mock USDC has no value. Request up to ${formatUsdc(FAUCET_MAX, 0)} per call, as often as you like.`}
      role={<BalanceLine className="max-sm:hidden" balance={balance} isLoading={isLoading} />}
      actions={
        <Button disabled={blocker !== undefined || isPending} onClick={() => void mint()}>
          {isPending ? "Confirming…" : "Get test USDC"}
        </Button>
      }
    >
      <BalanceLine className="sm:hidden" balance={balance} isLoading={isLoading} />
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
    </FormPanel>
  );
}
