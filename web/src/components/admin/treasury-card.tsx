"use client";

import { useState } from "react";
import { useAccount } from "wagmi";

import { defiLendingVaultAbi, mockUSDCAbi } from "@/abi";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDeployment } from "@/hooks/use-deployment";
import { useApproveAndSend, useTx } from "@/hooks/use-tx";
import { formatUsdc, shortAddr } from "@/lib/format";

import { ActionButton, AdminCard, KV, PreviewBox, Subsection, TwoCol } from "./admin-ui";
import { parseAddress } from "./logic";
import type { AdminChain } from "./use-admin-chain";

/** MockUSDC owner: mint USDC to any address. Vault DEFAULT_ADMIN: seedReserve (approve USDC -> vault). */
export function TreasuryCard({ chain }: { chain: AdminChain }) {
  const { address: me } = useAccount();
  const { deployment } = useDeployment();
  const { send, isPending: sendPending } = useTx();
  const { approveAndSend, isPending: approvePending } = useApproveAndSend();
  const pending = sendPending || approvePending;

  const [toText, setToText] = useState("");
  const [mintText, setMintText] = useState("");
  const [mintAmt, setMintAmt] = useState<bigint | undefined>();
  const [seedText, setSeedText] = useState("");
  const [seedAmt, setSeedAmt] = useState<bigint | undefined>();

  const to = parseAddress(toText);
  const canMint = chain.isUsdcOwner;
  const canSeed = chain.isVaultAdmin;
  const allowed = canMint || canSeed;

  const mintReason = !canMint
    ? `Only the MockUSDC owner can mint${chain.usdcOwner ? ` (owner: ${shortAddr(chain.usdcOwner)})` : ""}.`
    : !to
      ? "Enter a valid recipient address."
      : mintAmt === undefined || mintAmt === 0n
        ? "Enter an amount."
        : false;

  const seedReason = !canSeed
    ? "Requires DEFAULT_ADMIN on the lending vault."
    : seedAmt === undefined || seedAmt === 0n
      ? "Enter an amount."
      : seedAmt > chain.usdcBalance
        ? "Amount exceeds your USDC balance (mint some first)."
        : false;

  const mint = async () => {
    if (!to || !mintAmt) return;
    const res = await send({
      label: "Mint USDC",
      address: deployment.MockUSDC,
      abi: mockUSDCAbi,
      functionName: "mint",
      args: [to, mintAmt],
    });
    if (res) {
      setMintText("");
      setMintAmt(undefined);
    }
  };

  const seed = async () => {
    if (!seedAmt) return;
    const res = await approveAndSend({
      approvals: { token: deployment.MockUSDC, spender: deployment.DefiLendingVault, amount: seedAmt, symbol: "USDC" },
      tx: {
        label: "Seed vault reserve",
        address: deployment.DefiLendingVault,
        abi: defiLendingVaultAbi,
        functionName: "seedReserve",
        args: [seedAmt],
      },
    });
    if (res) {
      setSeedText("");
      setSeedAmt(undefined);
    }
  };

  return (
    <AdminCard
      id="treasury"
      title="Treasury"
      description="Mint test USDC (MockUSDC owner) and seed the lending vault's protocol reserve (vault admin)."
      roles={[
        { label: "MockUSDC owner", held: canMint },
        { label: "Vault DEFAULT_ADMIN", held: canSeed },
      ]}
      allowed={allowed}
      lockedReason="Requires being the MockUSDC owner (mint) or DEFAULT_ADMIN on the vault (seedReserve)."
    >
      <TwoCol>
        <Subsection title="Mint USDC" description="Mock USDC for demo wallets. MockUSDC owner only.">
          <div className="space-y-1.5">
            <Label htmlFor="usdc-to">Recipient</Label>
            <Input
              id="usdc-to"
              placeholder="0x…"
              spellCheck={false}
              autoComplete="off"
              className="font-mono"
              value={toText}
              disabled={!canMint}
              onChange={(e) => setToText(e.target.value)}
              aria-invalid={toText.trim() !== "" && !to ? true : undefined}
            />
            <Button type="button" size="xs" variant="secondary" disabled={!canMint || !me} onClick={() => me && setToText(me)}>
              Use my address
            </Button>
          </div>
          <TokenAmountInput
            label="Amount"
            value={mintText}
            onChange={(t, p) => {
              setMintText(t);
              setMintAmt(p);
            }}
            decimals={6}
            symbol="USDC"
            disabled={!canMint}
          />
          <ActionButton onClick={mint} reason={mintReason} pending={pending}>
            Mint USDC
          </ActionButton>
        </Subsection>

        <Subsection title="Seed vault reserve" description="The demo starts with no reserve seeded (SPEC). Seeding adds cash the vault can lend against bad debt.">
          <PreviewBox>
            <KV label="Vault cash" value={formatUsdc(chain.vault.cash)} />
            <KV label="Protocol reserves" value={formatUsdc(chain.vault.reserves)} />
            <KV label="Your USDC" value={formatUsdc(chain.usdcBalance)} />
          </PreviewBox>
          <TokenAmountInput
            label="Amount"
            value={seedText}
            onChange={(t, p) => {
              setSeedText(t);
              setSeedAmt(p);
            }}
            decimals={6}
            max={chain.usdcBalance}
            maxLabel="USDC balance"
            symbol="USDC"
            disabled={!canSeed}
          />
          <ActionButton onClick={seed} reason={seedReason} pending={pending}>
            Approve &amp; seed reserve
          </ActionButton>
        </Subsection>
      </TwoCol>
    </AdminCard>
  );
}
