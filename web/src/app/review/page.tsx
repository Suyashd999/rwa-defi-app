import { Suspense } from "react";
import type { Metadata } from "next";

import { ConnectGate } from "@/components/connect-gate";
import { PageHeader } from "@/components/page-header";
import { ReviewDesk } from "@/components/review/review-desk";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Review · RWA Vault" };

export default function ReviewPage() {
  return (
    <section className="space-y-8">
      <PageHeader
        title="Review: Platform validation desk"
        description="Claim a submitted work order, check the document, debtor and issuer exposure, then approve with risk parameters, request changes or reject. Dates are chain time."
        actions={
          <a href="#queue" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Open queue
          </a>
        }
      />
      <ConnectGate message="Connect the validation desk wallet to review work orders.">
        <Suspense fallback={<Skeleton className="h-64 w-full" />}>
          <ReviewDesk />
        </Suspense>
      </ConnectGate>
    </section>
  );
}
