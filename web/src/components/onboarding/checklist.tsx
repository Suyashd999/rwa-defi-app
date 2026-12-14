"use client";

import Link from "next/link";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { ArrowRight, Circle, CircleCheck } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type Step = { title: string; detail: ReactNode; done: boolean };

export function Checklist({
  connected,
  verified,
  hasUsdc,
}: {
  connected: boolean;
  verified: boolean;
  hasUsdc: boolean;
}) {
  const steps: Step[] = [
    {
      title: "Connect wallet",
      done: connected,
      detail: connected ? "Wallet connected." : <ConnectButton showBalance={false} />,
    },
    {
      title: "Verify identity",
      done: verified,
      detail: verified ? "Verified: you can hold and trade asset tokens." : "Use the testnet self-attest below.",
    },
    {
      title: "Get test USDC",
      done: hasUsdc,
      detail: hasUsdc ? "You hold test USDC." : "Mint from the faucet below.",
    },
  ];
  const allDone = steps.every((s) => s.done);
  const currentIndex = steps.findIndex((s) => !s.done);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Get started</CardTitle>
        <CardDescription>Three steps before you can trade.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <ol className="flex flex-col">
          {steps.map((s, i) => (
            <li
              key={s.title}
              aria-current={i === currentIndex ? "step" : undefined}
              className="flex items-start gap-3 border-b border-border py-4 first:pt-0 last:border-0 last:pb-0"
            >
              {s.done ? (
                <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-label="Done" />
              ) : (
                <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-label="Pending" />
              )}
              <div className="min-w-0 space-y-1">
                <p className={cn("text-base text-foreground", i === currentIndex && "font-medium")}>
                  {i + 1}. {s.title}
                </p>
                <div className="text-sm text-foreground-soft">{s.detail}</div>
              </div>
            </li>
          ))}
        </ol>
        <Button
          nativeButton={false}
          render={<Link href="/market" />}
          variant={allDone ? "default" : "outline"}
          className="w-full sm:w-fit"
        >
          {allDone ? "You are ready: go to Market" : "Browse the Market"} <ArrowRight />
        </Button>
      </CardContent>
    </Card>
  );
}
