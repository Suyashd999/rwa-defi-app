"use client";

import { useReadContract } from "wagmi";
import { keccak256, toHex } from "viem";
import { FlaskConical, ShieldCheck } from "lucide-react";

import { complianceRegistryAbi } from "@/abi";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  if (kyc.isSystem) return <Badge className="bg-sky-500/15 text-sky-300">System address</Badge>;
  if (kyc.isVerified) return <Badge className="bg-emerald-500/15 text-emerald-400">Verified</Badge>;
  if (kyc.isExpired) return <Badge variant="destructive">Expired</Badge>;
  return <Badge variant="destructive">Not verified</Badge>;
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
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-5 text-muted-foreground" /> Identity verification
          {kyc && <span className="ml-auto"><StatusBadge kyc={kyc} /></span>}
        </CardTitle>
        <CardDescription>
          Asset tokens can only be held and traded by verified wallets (ComplianceRegistry).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading || !kyc ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Status</dt>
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
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Expires</dt>
              <dd className="font-medium">
                {kyc.isSystem ? "Never" : kyc.expiresAt === 0n ? "—" : formatDate(kyc.expiresAt, { time: true })}
                {!kyc.isSystem && kyc.isVerified && (
                  <span className="block text-xs font-normal text-muted-foreground">
                    in {formatDuration(kyc.expiresAt > now ? kyc.expiresAt - now : 0n)}
                  </span>
                )}
              </dd>
            </div>
            {hasClaim && (
              <div className="col-span-2">
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">Claim hash</dt>
                <dd>
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs" title={kyc.claimHash}>
                    {shortHash(kyc.claimHash, 8)}
                  </code>
                </dd>
              </div>
            )}
          </dl>
        )}

        <div className="space-y-3 rounded-lg border border-dashed border-amber-500/40 bg-amber-500/5 p-3">
          <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-amber-400">
            <FlaskConical className="size-3.5" /> Testnet shortcut
          </p>
          {selfAttestEnabled === false ? (
            <Alert>
              <AlertTitle>Self-attestation is disabled on this deployment</AlertTitle>
              <AlertDescription>
                An account holding the KYC_ADMIN role must approve your wallet (<code>setKYC</code>, via the Admin tab)
                before you can trade. Share your address with an admin: <code className="break-all">{address}</code>
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Attest to your own identity for 30 days with one transaction. This is a demo convenience only:
                production uses off-chain KYC and approval by a KYC_ADMIN.
              </p>
              <Button
                variant={kyc?.isVerified ? "outline" : "default"}
                disabled={isPending || selfAttestEnabled === undefined}
                onClick={selfAttest}
              >
                {isPending ? "Confirming…" : kyc?.isVerified && !kyc.isSystem ? "Renew self-attestation (testnet)" : "Testnet self-attest"}
              </Button>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
