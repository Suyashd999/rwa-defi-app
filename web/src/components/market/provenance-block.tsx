"use client";

import type { ReactNode } from "react";
import Link from "next/link";

import { AddressLabel, AppStageBadge, DocumentLink } from "@/components/onboarding-shared";
import { Skeleton } from "@/components/ui/skeleton";
import type { Provenance } from "@/hooks/use-all-assets";
import { useApplication } from "@/hooks/use-onboarding";
import type { AssetStatusCode } from "@/lib/assets";
import { formatDate, formatUsdc } from "@/lib/format";
import { displayStage } from "@/lib/onboarding";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] items-start gap-2">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm">{children}</dd>
    </div>
  );
}

/**
 * Where an onboarded work-order token came from (spec 6.8): issuer, debtor, approving validator, application
 * (link to its journey), approval / tokenization dates (chain time), due date and the work-order document.
 */
export function ProvenanceBlock({
  provenance, tokenStatus, now,
}: { provenance: Provenance; tokenStatus: AssetStatusCode; now: bigint }) {
  const { application: app, isLoading } = useApplication(provenance.applicationId);
  const id = provenance.applicationId.toString();
  const stage = app && now > 0n ? displayStage(app, tokenStatus, now) : undefined;
  // `decidedAt` is the approval time until a write-off overwrites it; payOrder / reconcile only set repaidAt.
  const approvedAt = app && app.state !== "WrittenOff" ? provenance.approvedAt : undefined;

  return (
    <section aria-label="Provenance" data-testid="provenance" className="space-y-2 rounded-lg border border-border/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Provenance</p>
        {stage ? <AppStageBadge stage={stage} /> : isLoading ? <Skeleton className="h-5 w-20" /> : null}
      </div>
      <dl className="space-y-1.5">
        <Row label="Issuer">
          <span className="block truncate font-medium">{provenance.issuerName || "Issuer"}</span>
          <AddressLabel address={provenance.issuer} />
        </Row>
        <Row label="Debtor">
          <span className="block truncate font-medium">{provenance.debtorName || "Debtor"}</span>
          <AddressLabel address={provenance.debtor} />
        </Row>
        <Row label="Approved by">
          <AddressLabel address={provenance.validator} />
        </Row>
        <Row label="Application">
          <Link href={`/journey/${id}`} className="text-emerald-400 hover:underline">
            #{id} · {provenance.workOrderRef}
          </Link>
          {app && <span className="ml-2 text-xs text-muted-foreground">face {formatUsdc(app.faceAmount)}</span>}
        </Row>
        <Row label="Approved">
          {approvedAt !== undefined && approvedAt > 0n ? (
            formatDate(approvedAt, { time: true })
          ) : app?.state === "WrittenOff" ? (
            <Link href={`/journey/${id}`} className="text-muted-foreground underline underline-offset-2">
              see journey timeline
            </Link>
          ) : (
            "—"
          )}
        </Row>
        <Row label="Tokenized">{app && app.tokenizedAt > 0n ? formatDate(app.tokenizedAt, { time: true }) : "—"}</Row>
        <Row label="Due">{formatDate(provenance.dueDate, { time: true })}</Row>
        {app && app.repaidAt > 0n && <Row label="Repaid">{formatDate(app.repaidAt, { time: true })}</Row>}
        <Row label="Work order">
          <DocumentLink hash={provenance.documentHash} showVerify label="Open document" />
        </Row>
      </dl>
      <p className="text-xs text-muted-foreground">Dates are chain time.</p>
    </section>
  );
}
