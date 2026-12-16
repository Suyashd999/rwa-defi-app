"use client";

import { useId, useMemo, useState } from "react";
import { useReadContracts } from "wagmi";
import type { Abi } from "viem";

import { complianceRegistryAbi } from "@/abi";
import { Button } from "@/components/ui/button";
import { DetailsField, DetailsGrid, DetailsList, DetailsSection, ExpandableRow, ExpandableTable } from "@/components/ui/expandable-table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TableCell, TableHead } from "@/components/ui/table";
import { AddressLabel, DocumentLink, GuardedButton, IssuerStatusBadge, ReasonDialog } from "@/components/onboarding-shared";
import { useDeployment } from "@/hooks/use-deployment";
import { useIssuers } from "@/hooks/use-onboarding";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { formatDate, formatUsdc, parseUsdc } from "@/lib/format";
import { pick, type CallResult } from "@/lib/multicall";
import type { IssuerProfile, IssuerStatus } from "@/lib/onboarding";
import { guards, type BaseGuardCtx, type GuardCtx, type GuardResult } from "@/lib/onboarding-guards";
import { POLL_MS } from "@/lib/query";

import { AdminCard, Warn } from "../admin-ui";
import { ConfirmAction, FilterChips } from "./shared";

const PAGE_SIZE = 25;
type StatusFilter = "all" | Exclude<IssuerStatus, "None">;
const FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "Pending", label: "Pending" },
  { id: "Approved", label: "Approved" },
  { id: "Suspended", label: "Suspended" },
  { id: "Rejected", label: "Rejected" },
];

/** Issuer applications (spec 6.7 card 2): approve / reject / suspend / reinstate with reasons, exposure limits. */
export function IssuersCard({ base }: { base: BaseGuardCtx }) {
  const { deployment } = useDeployment();
  const actions = useOnboardingActions();
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [page, setPage] = useState(0);
  const { issuers, total, isLoading, error } = useIssuers({ page, pageSize: PAGE_SIZE, status: filter === "all" ? undefined : filter });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const kycQ = useReadContracts({
    contracts: issuers.map((p) => ({
      address: deployment.ComplianceRegistry, abi: complianceRegistryAbi as Abi, functionName: "isVerified", args: [p.address], chainId: deployment.chainId,
    })),
    allowFailure: true,
    query: { enabled: issuers.length > 0, refetchInterval: POLL_MS },
  });
  const kyc = useMemo(() => {
    const m = new Map<string, boolean>();
    const d = kycQ.data as readonly CallResult[] | undefined;
    issuers.forEach((p, i) => {
      const v = pick<boolean>(d, i);
      if (v !== undefined) m.set(p.address.toLowerCase(), v);
    });
    return m;
  }, [kycQ.data, issuers]);

  return (
    <AdminCard
      id="onboarding-issuers"
      title="Issuer applications"
      description="Companies that applied to issue work orders. Pending first. Approval needs the applicant's KYC to be valid now (chain time)."
      roles={[{ label: "DEFAULT_ADMIN (AssetOnboarding)", held: base.isOnboardingAdmin }]}
      allowed={base.isOnboardingAdmin}
      lockedReason="Requires DEFAULT_ADMIN on AssetOnboarding."
    >
      <FilterChips
        label="Filter issuers by status"
        options={FILTERS}
        value={filter}
        onChange={(v) => {
          setFilter(v);
          setPage(0);
        }}
      />
      {error && <Warn tone="bad">Could not read issuers: {error.message.split("\n")[0]}</Warn>}
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading issuers…</p>
      ) : issuers.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No issuer applications{filter === "all" ? " yet. Companies appear here once they apply as issuers." : ` with status ${filter}.`}
        </p>
      ) : (
        <ExpandableTable
          aria-label="Issuer applications"
          header={
            <>
              <TableHead className="min-w-[14rem]">Company</TableHead>
              <TableHead>Applied</TableHead>
              <TableHead>KYC</TableHead>
              <TableHead className="text-right">Exposure / limit</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
            </>
          }
        >
          {issuers.map((p) => {
            const verified = kyc.get(p.address.toLowerCase());
            const ctx: GuardCtx = { ...base, issuer: p, issuerVerified: verified };
            const pending = p.status === "Pending";
            return (
              <ExpandableRow
                key={`${p.address}-${pending}`}
                id={p.address}
                label={p.companyName || p.address}
                colSpan={6}
                testId={`issuer-${p.address}`}
                // Pending issuers await an approve / reject decision.
                defaultOpen={pending}
                cells={
                  <>
                    <TableCell className="min-w-[14rem] whitespace-normal">
                      <p className="font-medium">{p.companyName || "—"}</p>
                      <AddressLabel address={p.address} compact />
                    </TableCell>
                    <TableCell className="text-[13px]">{p.appliedAt > 0n ? formatDate(p.appliedAt) : "—"}</TableCell>
                    <TableCell className="text-[13px]">
                      {verified === undefined ? "…" : verified ? <span className="text-positive">Verified</span> : <span className="text-negative">Not verified</span>}
                    </TableCell>
                    <TableCell className="text-right text-[13px] tabular-nums">
                      {formatUsdc(p.exposure)} / {formatUsdc(p.effectiveLimit)}
                      {p.limitOverride > 0n && <span className="block text-muted-foreground">override</span>}
                    </TableCell>
                    <TableCell>
                      <IssuerStatusBadge status={p.status} />
                    </TableCell>
                  </>
                }
                actions={
                  <div className="flex flex-wrap items-start justify-end gap-2">
                    {p.status === "Pending" && (
                      <GuardedButton guard={guards.approveIssuer(undefined, ctx)} isPending={actions.isPending} size="sm" onClick={() => void actions.approveIssuer(p.address)}>
                        Approve
                      </GuardedButton>
                    )}
                    {p.status === "Suspended" && (
                      <GuardedButton guard={guards.reinstateIssuer(undefined, ctx)} isPending={actions.isPending} size="sm" onClick={() => void actions.reinstateIssuer(p.address)}>
                        Reinstate
                      </GuardedButton>
                    )}
                    {p.status === "Pending" && (
                      <ReasonDialog
                        title={`Reject ${p.companyName || "issuer"}`}
                        actionLabel="Reject issuer"
                        triggerLabel="Reject"
                        triggerSize="sm"
                        destructive
                        guard={guards.rejectIssuer(undefined, ctx)}
                        isPending={actions.isPending}
                        onSubmit={(reason) => actions.rejectIssuer(p.address, reason)}
                        description="The applicant can re-apply after 1 day of chain time."
                      />
                    )}
                    {p.status === "Approved" && (
                      <ReasonDialog
                        title={`Suspend ${p.companyName || "issuer"}`}
                        actionLabel="Suspend issuer"
                        triggerLabel="Suspend"
                        triggerSize="sm"
                        destructive
                        guard={guards.suspendIssuer(undefined, ctx)}
                        isPending={actions.isPending}
                        onSubmit={(reason) => actions.suspendIssuer(p.address, reason)}
                        description="Blocks new submissions, resubmissions, tokenization and validator claims / approvals for this issuer. Existing tokens are unaffected."
                      />
                    )}
                  </div>
                }
                details={
                  <DetailsGrid>
                    <DetailsSection title="Profile">
                      <DetailsList>
                        <DetailsField label="Applied">{p.appliedAt > 0n ? formatDate(p.appliedAt, { time: true }) : "—"}</DetailsField>
                        <DetailsField label="Wallet">
                          <span className="font-mono text-xs break-all">{p.address}</span>
                        </DetailsField>
                        <DetailsField label="Profile document">
                          <DocumentLink hash={p.profileHash} label="Profile" />
                        </DetailsField>
                      </DetailsList>
                    </DetailsSection>
                    <DetailsSection title="Exposure">
                      <DetailsList>
                        <DetailsField label="Open exposure">{formatUsdc(p.exposure)}</DetailsField>
                        <DetailsField label="Effective limit">
                          {formatUsdc(p.effectiveLimit)}
                          {p.limitOverride > 0n ? " (override)" : " (default)"}
                        </DetailsField>
                        <DetailsField label="Written off">
                          <span className={p.writtenOff > 0n ? "text-negative" : undefined}>{formatUsdc(p.writtenOff)}</span>
                        </DetailsField>
                      </DetailsList>
                    </DetailsSection>
                    <DetailsSection title="More actions">
                      <SetLimit issuer={p} isAdmin={base.isOnboardingAdmin} isPending={actions.isPending} onSet={(limit) => actions.setIssuerExposureLimit(p.address, limit)} />
                    </DetailsSection>
                  </DetailsGrid>
                }
              />
            );
          })}
        </ExpandableTable>
      )}
      {total > PAGE_SIZE && (
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          Page {page + 1} of {pages}
          <Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      )}
    </AdminCard>
  );
}

function SetLimit({
  issuer, isAdmin, isPending, onSet,
}: { issuer: IssuerProfile; isAdmin: boolean; isPending: boolean; onSet: (limit: bigint) => Promise<unknown> }) {
  const id = useId();
  const [text, setText] = useState("");
  const limit = parseUsdc(text);
  const guard: GuardResult = !isAdmin
    ? { ok: false, reason: "Requires DEFAULT_ADMIN on AssetOnboarding" }
    : text.trim() === ""
      ? { ok: false, reason: "Enter a limit in USDC (0 = use the default)." }
      : limit === undefined
        ? { ok: false, reason: "Enter a valid USDC amount." }
        : limit === issuer.limitOverride
          ? { ok: false, reason: "No changes to apply." }
          : { ok: true };
  return (
    <ConfirmAction
      triggerLabel="Set limit"
      triggerVariant="outline"
      title={`Exposure limit for ${issuer.companyName || "issuer"}`}
      description={`Current: ${formatUsdc(issuer.effectiveLimit)}${issuer.limitOverride > 0n ? " (override)" : " (default)"}; exposure ${formatUsdc(issuer.exposure)}. Checked at submit and resubmit only.`}
      confirmLabel="Set exposure limit"
      guard={isAdmin ? { ok: true } : guard}
      confirmGuard={guard}
      isPending={isPending}
      onConfirm={() => (guard.ok && limit !== undefined ? onSet(limit) : Promise.resolve(null))}
    >
      <div className="space-y-1.5">
        <Label htmlFor={id}>Limit (USDC, 0 = default)</Label>
        <Input id={id} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} placeholder="250000" aria-invalid={text.trim() !== "" && limit === undefined ? true : undefined} />
      </div>
    </ConfirmAction>
  );
}
