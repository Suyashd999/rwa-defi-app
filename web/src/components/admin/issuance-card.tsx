"use client";

import { useState } from "react";
import { useAccount, useReadContract } from "wagmi";

import { complianceRegistryAbi, rWAAssetTokenAbi } from "@/abi";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDeployment } from "@/hooks/use-deployment";
import { useTx } from "@/hooks/use-tx";
import { POLL_MS } from "@/lib/query";
import { formatToken, shortAddr } from "@/lib/format";
import { Info } from "lucide-react";

import { ActionButton, AdminCard, Col, KV, PreviewBox, TwoCol } from "./admin-ui";
import { parseAddress } from "./logic";
import type { AssetCardProps } from "./types";

/** ISSUER: mintAsset(to, amount) up to maxSupply. Recipient must be KYC-verified or the token reverts. */
export function IssuanceCard({ asset, roles }: AssetCardProps) {
  const { address } = useAccount();
  const { deployment, isSupported } = useDeployment();
  const { send, isPending } = useTx();
  const [toText, setToText] = useState("");
  const [amountText, setAmountText] = useState("");
  const [amount, setAmount] = useState<bigint | undefined>();

  const allowed = roles.byAsset[asset.key].issuer;
  const to = parseAddress(toText);
  const remaining = asset.maxSupply > asset.totalSupply ? asset.maxSupply - asset.totalSupply : 0n;

  const verified = useReadContract({
    address: deployment.ComplianceRegistry,
    abi: complianceRegistryAbi,
    functionName: "isVerified",
    args: to ? [to] : undefined,
    chainId: deployment.chainId,
    query: { enabled: isSupported && !!to, refetchInterval: POLL_MS },
  });
  const recipientVerified = to ? verified.data : undefined;

  const reason =
    asset.status !== 0
      ? "Minting needs an Active asset (contract: not active)."
      : !to
        ? "Enter a valid recipient address."
        : recipientVerified === false
          ? "Recipient is not KYC-verified: the token would revert 'recipient not verified'. Verify them in Compliance first."
          : amount === undefined || amount === 0n
            ? "Enter an amount."
            : amount > remaining
              ? "Amount exceeds the remaining supply cap."
              : false;

  const submit = async () => {
    if (!to || !amount) return;
    const res = await send({
      label: `Mint ${asset.symbol}`,
      address: asset.address,
      abi: rWAAssetTokenAbi,
      functionName: "mintAsset",
      args: [to, amount],
    });
    if (res) {
      setAmountText("");
      setAmount(undefined);
    }
  };

  return (
    <AdminCard
      id="issuance"
      title="Issuance"
      description={`Mint new ${asset.symbol} to a recipient, up to the supply cap.`}
      roles={[{ label: "ISSUER", held: allowed }]}
      allowed={allowed}
      lockedReason={`Requires ISSUER_ROLE on ${asset.symbol}.`}
    >
      <Alert variant="info">
        <Info />
        <AlertDescription>
          The recipient <strong>must be KYC-verified</strong> (and not expired), otherwise the mint reverts.
        </AlertDescription>
      </Alert>

      <TwoCol>
        <Col>
          <div className="space-y-1.5">
            <Label htmlFor="mint-to">Recipient</Label>
            <Input
              id="mint-to"
              placeholder="0x…"
              spellCheck={false}
              autoComplete="off"
              className="font-mono"
              value={toText}
              onChange={(e) => setToText(e.target.value)}
              aria-invalid={toText.trim() !== "" && !to ? true : undefined}
            />
            <div className="flex flex-wrap items-center gap-2 text-[13px] leading-[18px]">
              <Button type="button" size="xs" variant="secondary" disabled={!allowed || !address} onClick={() => address && setToText(address)}>
                Use my address
              </Button>
              {to && (
                <>
                  <span className="font-mono text-muted-foreground">{shortAddr(to)}</span>
                  {verified.isLoading ? (
                    <span className="text-muted-foreground">checking KYC…</span>
                  ) : recipientVerified ? (
                    <Badge variant="positive">KYC verified</Badge>
                  ) : recipientVerified === false ? (
                    <Badge variant="negative">Not verified</Badge>
                  ) : null}
                </>
              )}
            </div>
          </div>

          <TokenAmountInput
            label="Amount"
            value={amountText}
            onChange={(t, p) => {
              setAmountText(t);
              setAmount(p);
            }}
            decimals={18}
            max={remaining}
            maxLabel="remaining cap"
            symbol={asset.symbol}
            disabled={!allowed}
          />
          <ActionButton onClick={submit} reason={reason} pending={isPending}>
            Mint
          </ActionButton>
        </Col>

        <Col>
          <PreviewBox>
            <KV label="Total supply" value={`${formatToken(asset.totalSupply)} ${asset.symbol}`} />
            <KV label="Supply cap" value={`${formatToken(asset.maxSupply)} ${asset.symbol}`} />
            <KV label="Remaining cap" value={`${formatToken(remaining)} ${asset.symbol}`} tone={remaining === 0n ? "bad" : undefined} />
          </PreviewBox>
        </Col>
      </TwoCol>
    </AdminCard>
  );
}
