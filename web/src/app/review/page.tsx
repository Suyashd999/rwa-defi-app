import { Suspense } from "react";
import type { Metadata } from "next";

import { ConnectGate } from "@/components/connect-gate";
import { ReviewDesk } from "@/components/review/review-desk";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Review · RWA Vault" };

export default function ReviewPage() {
  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Review: Platform validation desk</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Claim submitted work orders, check the document, debtor confirmation and issuer exposure, then approve with risk parameters, request
          changes or reject. All dates are chain time.
        </p>
      </div>
      <ConnectGate message="Connect the validation desk wallet to review work orders.">
        <Suspense fallback={<Skeleton className="h-64 w-full" />}>
          <ReviewDesk />
        </Suspense>
      </ConnectGate>
    </section>
  );
}
