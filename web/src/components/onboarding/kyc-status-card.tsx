"use client";

import { useReadContract } from "wagmi";
import { keccak256, toHex } from "viem";
import { FlaskConical } from "lucide-react";

import { complianceRegistryAbi } from "@/abi";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { KycInfo } from "@/hooks/use-account-data";
import { useDeployment } from "@/hooks/use-deployment";
import { useTx } from "@/hooks/use-tx";
import { formatDate, formatDuration, shortHash } from "@/lib/format";

import { useNowSeconds } from "../market/use-now";
import type { StepState } from "./checklist";

type Props = {
  address: `0x${string}`;
  kyc: KycInfo | undefined;
  isLoading: boolean;
  /** setup-flow state; only the current step gets the primary button (defaults to current until verified) */
  state?: StepState;
};

function StatusBadge({ kyc }: { kyc: KycInfo }) {
  if (kyc.isSystem) return <Badge variant="info">System address</Badge>;
  if (kyc.isVerified) return <Badge variant="positive">Verified</Badge>;
  if (kyc.isExpired) return <Badge variant="negative">Expired</Badge>;
  return <Badge variant="caution">Not verified</Badge>;
}

/** KYC status + the clearly labelled testnet self-attest shortcut. */
export function KycStatusCard({ address, kyc, isLoading, state }: Props) {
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

  const primary = (state ?? (kyc?.isVerified ? "done" : "current")) === "current";
  const hasClaim = kyc && kyc.claimHash !== "0x0000000000000000000000000000000000000000000000000000000000000000";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Identity verification</CardTitle>
        <CardDescription className="max-w-[70ch]">
          Asset tokens can only be held and traded by verified wallets (ComplianceRegistry).
        </CardDescription>
        {kyc && (
          <CardAction>
            <StatusBadge kyc={kyc} />
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading || !kyc ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Status</dt>
              <dd className="font-medium">
                {kyc.isSystem
                  ? "System address (always verified)"
                  : kyc.isVerified
                    ? "Verified"
                    : kyc.isExpired
                      ? "Expired: renew to keep trading"
                      : "Not verified"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">Expires</dt>
              <dd className="font-medium">
                {kyc.isSystem ? "Never" : kyc.expiresAt === 0n ? "—" : formatDate(kyc.expiresAt, { time: true })}
                {!kyc.isSystem && kyc.isVerified && (
                  <span className="block text-[13px] font-normal text-muted-foreground">
                    in {formatDuration(kyc.expiresAt > now ? kyc.expiresAt - now : 0n)}
                  </span>
                )}
              </dd>
            </div>
            {hasClaim && (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-muted-foreground">Claim hash</dt>
                <dd>
                  <code className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[13px]" title={kyc.claimHash}>
                    {shortHash(kyc.claimHash, 8)}
                  </code>
                </dd>
              </div>
            )}
          </dl>
        )}

        {selfAttestEnabled === false ? (
          <Alert variant="caution">
            <AlertTitle>Self-attestation is disabled on this deployment</AlertTitle>
            <AlertDescription>
              An account holding the KYC_ADMIN role must approve your wallet (<code>setKYC</code>, via the Admin tab)
              before you can trade. Share your address with an admin: <code className="font-mono break-all">{address}</code>
            </AlertDescription>
          </Alert>
        ) : (
          <div className="space-y-3 rounded-lg bg-muted p-4">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <FlaskConical className="size-3.5" aria-hidden /> Testnet shortcut
            </p>
            <p className="max-w-[70ch] text-[13px] leading-[18px] text-muted-foreground">
              Attest to your own identity for 30 days with one transaction. This is a demo convenience only:
              production uses off-chain KYC and approval by a KYC_ADMIN.
            </p>
            <Button
              variant={primary ? "default" : "outline"}
              className="w-full sm:w-auto"
              disabled={isPending || selfAttestEnabled === undefined}
              onClick={selfAttest}
            >
              {isPending ? "Confirming…" : kyc?.isVerified && !kyc.isSystem ? "Renew self-attestation (testnet)" : "Testnet self-attest"}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
