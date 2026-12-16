"use client";

import { useState } from "react";
import { useAccount, useReadContracts } from "wagmi";

import { complianceRegistryAbi } from "@/abi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDeployment } from "@/hooks/use-deployment";
import type { UseRoles } from "@/hooks/use-roles";
import { useTx } from "@/hooks/use-tx";
import { formatDate, shortHash } from "@/lib/format";
import { pick, type CallResult } from "@/lib/multicall";
import { POLL_MS } from "@/lib/query";

import { ActionButton, AdminCard, Col, DangerZone, KV, PreviewBox, Subsection, TwoCol } from "./admin-ui";
import { DEFAULT_KYC_DAYS, kycExpiry, parseAddress, resolveClaimHash } from "./logic";
import type { AdminChain } from "./use-admin-chain";

/** KYC_ADMIN: setKYC + identity lookup. DEFAULT_ADMIN: setSystem. */
export function ComplianceCard({ roles, chain }: { roles: UseRoles; chain: AdminChain }) {
  const { address: me } = useAccount();
  const { deployment, isSupported } = useDeployment();
  const { send, isPending } = useTx();
  const [addrText, setAddrText] = useState("");
  const [days, setDays] = useState(String(DEFAULT_KYC_DAYS));
  const [claim, setClaim] = useState("");

  const target = parseAddress(addrText);
  const canKyc = roles.kycAdmin;
  const canSystem = chain.isRegistryAdmin;
  const allowed = canKyc || canSystem;

  const q = useReadContracts({
    contracts: target
      ? [
          { address: deployment.ComplianceRegistry, abi: complianceRegistryAbi, functionName: "identities", args: [target], chainId: deployment.chainId },
          { address: deployment.ComplianceRegistry, abi: complianceRegistryAbi, functionName: "isVerified", args: [target], chainId: deployment.chainId },
        ]
      : [],
    allowFailure: true,
    query: { enabled: isSupported && !!target, refetchInterval: POLL_MS },
  });
  const d = q.data as readonly CallResult[] | undefined;
  const id = pick<readonly [boolean, boolean, bigint | number, `0x${string}`]>(d, 0);
  const isVerified = pick<boolean>(d, 1);

  const expiry = kycExpiry(chain.now, days);
  const claimHash = resolveClaimHash(claim);

  const addrReason = !target && "Enter a valid address.";
  const verifyReason = !canKyc
    ? "Requires KYC_ADMIN on the ComplianceRegistry."
    : addrReason || (expiry === undefined && "Expiry days must be a positive whole number.");
  const revokeReason = !canKyc ? "Requires KYC_ADMIN on the ComplianceRegistry." : addrReason;
  const systemReason = !canSystem ? "Requires DEFAULT_ADMIN on the ComplianceRegistry." : addrReason;

  const setKyc = (ok: boolean) => {
    if (!target) return;
    const expiresAt = ok ? expiry : 0n;
    if (expiresAt === undefined) return;
    void send({
      label: ok ? "Verify KYC" : "Revoke KYC",
      address: deployment.ComplianceRegistry,
      abi: complianceRegistryAbi,
      functionName: "setKYC",
      args: [target, ok, expiresAt, claimHash],
    });
  };
  const setSystem = (ok: boolean) => {
    if (!target) return;
    void send({
      label: ok ? "Mark system address" : "Unmark system address",
      address: deployment.ComplianceRegistry,
      abi: complianceRegistryAbi,
      functionName: "setSystem",
      args: [target, ok],
    });
  };

  return (
    <AdminCard
      id="compliance"
      title="Compliance"
      description="Look up any address's identity, verify or revoke KYC, and flag system addresses (vault, marketplace)."
      roles={[
        { label: "KYC_ADMIN", held: canKyc },
        { label: "DEFAULT_ADMIN (setSystem)", held: canSystem },
      ]}
      allowed={allowed}
      lockedReason="Requires KYC_ADMIN (setKYC) or DEFAULT_ADMIN (setSystem) on the ComplianceRegistry."
    >
      <TwoCol>
        <Col>
          <div className="space-y-1.5">
            <Label htmlFor="kyc-addr">Address</Label>
            <Input
              id="kyc-addr"
              placeholder="0x…"
              spellCheck={false}
              autoComplete="off"
              className="font-mono"
              value={addrText}
              onChange={(e) => setAddrText(e.target.value)}
              aria-invalid={addrText.trim() !== "" && !target ? true : undefined}
            />
            <Button type="button" size="xs" variant="secondary" disabled={!me} onClick={() => me && setAddrText(me)}>
              Use my address
            </Button>
          </div>

          {target && (
            <PreviewBox>
              {!id ? (
                <p className="text-[13px] leading-[18px] text-muted-foreground">{q.isLoading ? "Loading identity…" : "Identity unavailable."}</p>
              ) : (
                <>
                  <KV
                    label="Verified now"
                    value={isVerified ? <Badge variant="positive">Yes</Badge> : <Badge variant="negative">No</Badge>}
                  />
                  <KV label="Verified flag" value={id[0] ? "true" : "false"} />
                  <KV label="System address" value={id[1] ? "true" : "false"} tone={id[1] ? "good" : undefined} />
                  <KV
                    label="Expires"
                    value={
                      BigInt(id[2]) === 0n
                        ? "—"
                        : `${formatDate(BigInt(id[2]), { time: true })}${id[0] && BigInt(id[2]) < chain.now ? " (expired)" : ""}`
                    }
                    tone={id[0] && BigInt(id[2]) < chain.now && !id[1] ? "bad" : undefined}
                  />
                  <KV label="Claim hash" value={id[3] === `0x${"0".repeat(64)}` ? "—" : shortHash(id[3], 8)} />
                </>
              )}
            </PreviewBox>
          )}
        </Col>

        <Col>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="kyc-days">Valid for (days)</Label>
              <Input id="kyc-days" inputMode="numeric" value={days} disabled={!canKyc} onChange={(e) => setDays(e.target.value)} />
              <p className="text-[13px] leading-[18px] text-muted-foreground">
                Expires {expiry !== undefined ? formatDate(expiry, { time: true }) : "—"}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="kyc-claim">Claim hash (optional)</Label>
              <Input
                id="kyc-claim"
                placeholder="0x… (32 bytes) or free text"
                spellCheck={false}
                className="font-mono"
                value={claim}
                disabled={!canKyc}
                onChange={(e) => setClaim(e.target.value)}
              />
              <p className="text-[13px] leading-[18px] text-muted-foreground">Free text is keccak256-hashed. Empty = zero hash.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-start gap-3">
            <ActionButton onClick={() => setKyc(true)} reason={verifyReason} pending={isPending}>
              Verify (setKYC)
            </ActionButton>
          </div>

          <Subsection
            title="System addresses"
            description="System addresses are always treated as verified (the lending vault is one). Applies to the address above."
          >
            <div className="flex flex-wrap items-start gap-3">
              <ActionButton variant="secondary" onClick={() => setSystem(true)} reason={systemReason} pending={isPending}>
                Mark as system
              </ActionButton>
            </div>
          </Subsection>
        </Col>
      </TwoCol>

      <DangerZone description="Both act on the address above.">
        <ActionButton variant="destructive" onClick={() => setKyc(false)} reason={revokeReason} pending={isPending}>
          Revoke KYC
        </ActionButton>
        <ActionButton variant="destructive" onClick={() => setSystem(false)} reason={systemReason} pending={isPending}>
          Remove system flag
        </ActionButton>
      </DangerZone>
    </AdminCard>
  );
}
