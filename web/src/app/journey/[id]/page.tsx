import type { Metadata } from "next";

import { JourneyDetail } from "@/components/journey/journey-detail";

export const metadata: Metadata = { title: "Journey · RWA Vault" };

/** /journey/<id>: one application's full timeline, branch map and provenance. Linked from notifications. */
export default async function JourneyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const valid = /^[1-9][0-9]{0,18}$/.test(id);
  return (
    <section className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{valid ? `Journey #${id}` : "Journey"}</h1>
        <p className="text-sm text-muted-foreground">Timeline, possible next steps and provenance of one work order.</p>
      </header>
      <JourneyDetail idText={id} />
    </section>
  );
}
