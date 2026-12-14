"use client";

import { useReadContract } from "wagmi";
import { keccak256, toHex } from "viem";

import { complianceRegistryAbi } from "@/abi";
import { KeyValue, KeyValueGrid } from "@/components/app/key-value";
import { Notice } from "@/components/app/notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { KycInfo } from "@/hooks/use-account-data";
import { useDeployment } from "@/hooks/use-deployment";
import { useTx } from "@/hooks/use-tx";
import { formatDate, formatDuration, shortHash } from "@/lib/format";

import { useNowSeconds } from "../market/use-now";

type Props = {
  address: `0x${string}`;
  kyc: KycInfo | undefined;
  isLoading: boolean;
};

function StatusBadge({ kyc }: { kyc: KycInfo }) {
  if (kyc.isSystem) return <Badge variant="info">System address</Badge>;
  if (kyc.isVerified) return <Badge variant="success">Verified</Badge>;
  if (kyc.isExpired) return <Badge variant="danger">Expired</Badge>;
  return <Badge variant="danger">Not verified</Badge>;
}

/** KYC status + the clearly labelled testnet self-attest shortcut. */
export function KycStatusCard({ address, kyc, isLoading }: Props) {
  const { deployment } = useDeployment();
  const { send, isPending } = useTx();
  const now = useNowSeconds(1_000);

  const flag = useReadContract({
    address: deployment.ComplianceRegistry,
    abi: complianceRegistryAbi,
    functionName: "testnetSelfAttest",
    chainId: deployment.chainId,
  });
  const selfAttestEnabled = flag.data as boolean | undefined;

  function selfAttest() {
    // Per-click claim hash binds the attestation to this wallet and moment.
    const claimHash = keccak256(toHex(`self-attest:${address}:${Date.now()}`));
    void send({
      label: "Self-attest (testnet)",
      address: deployment.ComplianceRegistry,
      abi: complianceRegistryAbi,
      functionName: "selfAttest",
      args: [claimHash],
    });
  }

  const hasClaim = kyc && kyc.claimHash !== "0x0000000000000000000000000000000000000000000000000000000000000000";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Identity verification</CardTitle>
        <CardDescription>
          Asset tokens can only be held and traded by verified wallets (ComplianceRegistry).
        </CardDescription>
        {kyc && (
          <CardAction>
            <StatusBadge kyc={kyc} />
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {isLoading || !kyc ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <KeyValueGrid columns={2}>
            <KeyValue
              layout="stacked"
              label="Status"
              value={
                kyc.isSystem
                  ? "System address (always verified)"
                  : kyc.isVerified
                    ? "Verified"
                    : kyc.isExpired
                      ? "Expired: renew to keep trading"
                      : "Not verified"
              }
            />
            <KeyValue
              layout="stacked"
              label="Expires"
              value={
                <>
                  {kyc.isSystem ? "Never" : kyc.expiresAt === 0n ? "—" : formatDate(kyc.expiresAt, { time: true })}
                  {!kyc.isSystem && kyc.isVerified && (
                    <span className="block text-sm text-foreground-soft">
                      in {formatDuration(kyc.expiresAt > now ? kyc.expiresAt - now : 0n)}
                    </span>
                  )}
                </>
              }
            />
            {hasClaim && (
              <KeyValue
                layout="stacked"
                label="Claim hash"
                className="col-span-2"
                value={
                  <code className="type-mono rounded-sm bg-secondary px-2 py-1" title={kyc.claimHash}>
                    {shortHash(kyc.claimHash, 8)}
                  </code>
                }
              />
            )}
          </KeyValueGrid>
        )}

        {selfAttestEnabled === false ? (
          <Notice tone="warning" title="Self-attestation is disabled on this deployment">
            An account holding the KYC_ADMIN role must approve your wallet (<code className="type-mono">setKYC</code>,
            via the Admin tab) before you can trade. Share your address with an admin:{" "}
            <code className="type-mono break-all">{address}</code>
          </Notice>
        ) : (
          <Notice
            tone="warning"
            title="Testnet shortcut"
            className="has-[>svg]:grid-cols-[auto_minmax(0,1fr)] [&>*]:min-w-0"
            action={
              <Button
                className="h-auto min-h-11 max-w-full shrink whitespace-normal py-2 max-sm:w-full"
                disabled={isPending || selfAttestEnabled === undefined}
                onClick={selfAttest}
              >
                {isPending
                  ? "Confirming…"
                  : kyc?.isVerified && !kyc.isSystem
                    ? "Renew self-attestation (testnet)"
                    : "Testnet self-attest"}
              </Button>
            }
          >
            Attest to your own identity for 30 days with one transaction. This is a demo convenience only: production
            uses off-chain KYC and approval by a KYC_ADMIN.
          </Notice>
        )}
      </CardContent>
    </Card>
  );
}
