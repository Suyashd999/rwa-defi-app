"use client";

import { useId, useMemo, useState } from "react";
import { useAccount, useReadContracts } from "wagmi";
import type { Abi, Address } from "viem";

import { assetOnboardingAbi, complianceRegistryAbi, riskEngineAbi, rWAAssetTokenAbi } from "@/abi";
import { Button } from "@/components/ui/button";
import { DetailsSection, ExpandableRow, ExpandableTable } from "@/components/ui/expandable-table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TableCell, TableHead } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AddressLabel, GuardedButton, RoleChip } from "@/components/onboarding-shared";
import { useDeployment } from "@/hooks/use-deployment";
import { DEFAULT_ADMIN_ROLE, VALIDATOR_ROLE, useOnboardingAddresses } from "@/hooks/use-onboarding";
import { ROLE_HASHES, roleTargetLabel, useOnboardingActions, type RoleTarget } from "@/hooks/use-onboarding-actions";
import { useRoleHolders } from "@/hooks/use-onboarding-events";
import { pick, type CallResult, type ReadCall } from "@/lib/multicall";
import { issuerStatusFromCode, tokenSymbolOf, type Application, type IssuerStatus, type RawIssuerProfile } from "@/lib/onboarding";
import { guards, type GuardCtx } from "@/lib/onboarding-guards";
import { POLL_MS } from "@/lib/query";

import { AdminCard, Col, DangerZone, Subsection, TwoCol, Warn } from "../admin-ui";
import { parseAccount, roleGrantGuard, roleRevokeGuard, roleTargetKey, type RoleCheckInput } from "../onboarding-logic";
import { ConfirmAction } from "./shared";

const BASE_TARGETS: RoleTarget[] = [
  { contract: "AssetOnboarding", role: "VALIDATOR_ROLE" },
  { contract: "AssetOnboarding", role: "DEFAULT_ADMIN_ROLE" },
  { contract: "ComplianceRegistry", role: "KYC_ADMIN" },
  { contract: "RiskEngine", role: "RISK_ADMIN" },
  { contract: "RiskEngine", role: "PRICE_FEEDER" },
];

const abiOf = (t: RoleTarget): Abi =>
  (t.contract === "AssetOnboarding" ? assetOnboardingAbi : t.contract === "ComplianceRegistry" ? complianceRegistryAbi : t.contract === "RiskEngine" ? riskEngineAbi : rWAAssetTokenAbi) as Abi;

/**
 * Roles & participants (spec 6.7 card 1): grant / revoke onboarding, registry, risk and onboarded-token roles with a
 * confirmation, mirroring the separation-of-duties checks before sending; current holders; claims held by
 * addresses that lost VALIDATOR_ROLE, with Release claim.
 * Every contract here uses OpenZeppelin AccessControl with no custom role admins, so DEFAULT_ADMIN_ROLE on the
 * target contract is the admin of each role.
 */
export function RolesCard({ applications, ctxById }: { applications: Application[]; ctxById: Map<bigint, GuardCtx> }) {
  const { address: me } = useAccount();
  const { deployment } = useDeployment();
  const { onboarding, chainId } = useOnboardingAddresses();
  const actions = useOnboardingActions();
  const { holders, isLoading: holdersLoading, error: holdersError } = useRoleHolders();
  const inputId = useId();

  const tokenApps = useMemo(() => applications.filter((a) => a.token).sort((a, b) => (a.id < b.id ? -1 : 1)), [applications]);
  const targets = useMemo<RoleTarget[]>(
    () => [
      ...BASE_TARGETS,
      ...tokenApps.flatMap((a): RoleTarget[] => [
        { contract: "Token", token: a.token as Address, symbol: tokenSymbolOf(a.id), role: "OPERATOR_ROLE" },
        { contract: "Token", token: a.token as Address, symbol: tokenSymbolOf(a.id), role: "DEFAULT_ADMIN_ROLE" },
      ]),
    ],
    [tokenApps],
  );
  const items = useMemo(() => targets.map((t) => ({ value: roleTargetKey(t), label: roleTargetLabel(t) })), [targets]);

  const [key, setKey] = useState(roleTargetKey(BASE_TARGETS[0]));
  const [accountText, setAccountText] = useState("");
  const target = targets.find((t) => roleTargetKey(t) === key) ?? BASE_TARGETS[0];
  const account = parseAccount(accountText);
  const tokenApp = target.contract === "Token" ? tokenApps.find((a) => a.token?.toLowerCase() === target.token.toLowerCase()) : undefined;

  const contractAddr: Address | undefined =
    target.contract === "Token" ? target.token
      : target.contract === "AssetOnboarding" ? onboarding
        : target.contract === "ComplianceRegistry" ? deployment.ComplianceRegistry : deployment.RiskEngine;

  const calls = useMemo<ReadCall[]>(() => {
    if (!me || !contractAddr || !onboarding) return [];
    const abi = abiOf(target);
    const out: ReadCall[] = [{ address: contractAddr, abi, functionName: "hasRole", args: [DEFAULT_ADMIN_ROLE, me], chainId }];
    if (account) {
      out.push(
        { address: contractAddr, abi, functionName: "hasRole", args: [ROLE_HASHES[target.role], account], chainId },
        { address: onboarding, abi: assetOnboardingAbi as Abi, functionName: "getIssuer", args: [account], chainId },
        { address: onboarding, abi: assetOnboardingAbi as Abi, functionName: "hasRole", args: [VALIDATOR_ROLE, account], chainId },
        { address: onboarding, abi: assetOnboardingAbi as Abi, functionName: "hasRole", args: [DEFAULT_ADMIN_ROLE, account], chainId },
      );
    }
    return out;
  }, [me, contractAddr, onboarding, target, account, chainId]);
  const q = useReadContracts({ contracts: calls, allowFailure: true, query: { enabled: calls.length > 0, refetchInterval: POLL_MS } });
  const d = q.data as readonly CallResult[] | undefined;
  const raw = account ? pick<RawIssuerProfile>(d, 2) : undefined;
  const accountIssuerStatus: IssuerStatus | undefined = raw ? issuerStatusFromCode(raw.status) : undefined;

  const check: RoleCheckInput = {
    target,
    account,
    me,
    callerIsRoleAdmin: pick<boolean>(d, 0),
    accountHasRole: account ? pick<boolean>(d, 1) : undefined,
    accountIssuerStatus,
    accountIsValidator: account ? pick<boolean>(d, 3) : undefined,
    accountIsOnboardingAdmin: account ? pick<boolean>(d, 4) : undefined,
    tokenIssuer: tokenApp?.issuer,
    tokenAppState: tokenApp?.state,
    tokenAppId: tokenApp?.id,
    onboarding,
  };
  const grantGuard = roleGrantGuard(check);
  const revokeGuard = roleRevokeGuard(check);
  const label = roleTargetLabel(target);

  // Claims whose claimer no longer holds VALIDATOR_ROLE (revoked or renounced): only an admin can release them.
  const orphanClaims = applications.filter((a) => a.state === "InReview" && ctxById.get(a.id)?.claimerIsValidator === false);

  return (
    <AdminCard
      id="onboarding-roles"
      title="Roles & participants"
      description="Grant or revoke platform roles. Separation of duties is checked here before sending and enforced on chain for AssetOnboarding."
      roles={[{ label: "DEFAULT_ADMIN on the target contract", held: check.callerIsRoleAdmin === true }]}
      allowed
    >
      {orphanClaims.length > 0 && (
        <div className="space-y-2 rounded-lg border border-negative-border bg-negative-soft p-3" data-testid="orphan-claims">
          <p className="text-sm font-medium text-negative">Claims held by addresses without VALIDATOR_ROLE</p>
          <ul className="grid gap-2">
            {orphanClaims.map((a) => {
              const ctx = ctxById.get(a.id);
              return (
                <li key={a.id.toString()} className="flex flex-wrap items-start justify-between gap-2 text-sm" data-testid={`app-${a.id}`}>
                  <span className="flex flex-wrap items-center gap-1.5">
                    #{a.id.toString()} {a.workOrderRef} claimed by <AddressLabel address={a.validator} />
                    <RoleChip label="Claimer not a validator" tone="red" />
                  </span>
                  <GuardedButton
                    guard={ctx ? guards.release(a, ctx) : { ok: false, reason: "Loading…" }}
                    isPending={actions.isPending}
                    size="sm"
                    variant="outline"
                    onClick={() => void actions.releaseReview(a.id)}
                  >
                    Release claim
                  </GuardedButton>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <TwoCol>
        <Col>
          <div className="space-y-1.5">
            <Label htmlFor={inputId}>Address</Label>
            <Input
              id={inputId}
              placeholder="0x…"
              className="font-mono"
              value={accountText}
              onChange={(e) => setAccountText(e.target.value)}
              aria-invalid={accountText.trim() !== "" && !account ? true : undefined}
              autoComplete="off"
              spellCheck={false}
            />
            {me && (
              <Button type="button" variant="ghost" size="xs" onClick={() => setAccountText(me)}>
                Use my address
              </Button>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Role</Label>
            <Select value={key} items={items} onValueChange={(v) => typeof v === "string" && setKey(v)}>
              <SelectTrigger className="w-full" aria-label="Role to grant or revoke">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {items.map((i) => (
                  <SelectItem key={i.value} value={i.value}>
                    {i.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {target.contract === "Token" && tokenApp && (
              <p className="text-[13px] leading-[18px] text-muted-foreground">
                {target.symbol} is application #{tokenApp.id.toString()} ({tokenApp.state}); its issuer cannot hold roles on it.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-start gap-3">
            <ConfirmAction
              triggerLabel="Grant"
              title={`Grant ${label}`}
              description={<>The address below receives {label}. This is an on-chain role change.</>}
              confirmLabel="Grant role"
              guard={grantGuard}
              isPending={actions.isPending}
              onConfirm={() => (account ? actions.grantRole(target, account) : Promise.resolve(null))}
            >
              <AddressLabel address={account} />
            </ConfirmAction>
          </div>
          <Warn tone="info">
            Four-eyes rule: the platform admin can never hold VALIDATOR_ROLE (C49), so credit approval stays with the Platform
            validation desk wallet. Token roles (WO-n) are governed by the unmodified token contracts; the &quot;issuer cannot service
            its own token&quot; rule is enforced in this card only.
          </Warn>
        </Col>

        <Subsection title="Current holders">
          {holdersError ? (
            <Warn tone="bad">Could not read role holders: {holdersError.message.split("\n")[0]}</Warn>
          ) : holdersLoading ? (
            <p className="text-[13px] leading-[18px] text-muted-foreground">Replaying role events…</p>
          ) : (
            <ExpandableTable
              aria-label="Current role holders"
              header={
                <>
                  <TableHead>Role</TableHead>
                  <TableHead>Holders</TableHead>
                </>
              }
            >
              {holders.map((h) => {
                const hl = roleTargetLabel(h.target);
                return (
                  <ExpandableRow
                    key={roleTargetKey(h.target)}
                    id={roleTargetKey(h.target)}
                    label={hl}
                    colSpan={2}
                    cells={
                      <>
                        <TableCell className="font-mono text-xs whitespace-normal">{hl}</TableCell>
                        <TableCell className="text-[13px] whitespace-normal">
                          {h.accounts.length === 0 ? (
                            <span className="text-muted-foreground">No holders</span>
                          ) : h.accounts.length === 1 ? (
                            <AddressLabel address={h.accounts[0]} compact />
                          ) : (
                            `${h.accounts.length} holders`
                          )}
                        </TableCell>
                      </>
                    }
                    details={
                      h.accounts.length === 0 ? (
                        <p className="text-[13px] text-muted-foreground">Nobody holds {hl}.</p>
                      ) : (
                        <DetailsSection title="Holders">
                          <ul className="space-y-1.5">
                            {h.accounts.map((a) => (
                              <li key={a} className="flex flex-wrap items-center gap-2">
                                <AddressLabel address={a} />
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="ghost"
                                  aria-label={`Select ${a} with ${hl}`}
                                  onClick={() => {
                                    setKey(roleTargetKey(h.target));
                                    setAccountText(a);
                                  }}
                                >
                                  Select
                                </Button>
                              </li>
                            ))}
                          </ul>
                        </DetailsSection>
                      )
                    }
                  />
                );
              })}
            </ExpandableTable>
          )}
        </Subsection>
      </TwoCol>

      <DangerZone description="Removes the role selected above from the address above. A revoked validator keeps its open claims until an admin releases them.">
        <ConfirmAction
          triggerLabel="Revoke"
          title={`Revoke ${label}`}
          description={<>The address below loses {label}. A revoked validator keeps its open claims until an admin releases them.</>}
          confirmLabel="Revoke role"
          guard={revokeGuard}
          isPending={actions.isPending}
          destructive
          onConfirm={() => (account ? actions.revokeRole(target, account) : Promise.resolve(null))}
        >
          <AddressLabel address={account} />
        </ConfirmAction>
      </DangerZone>
    </AdminCard>
  );
}
