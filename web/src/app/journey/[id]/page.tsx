import type { Metadata } from "next";

import { JourneyDetail } from "@/components/journey/journey-detail";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Journey · RWA Vault" };

/** /journey/<id>: one application's full timeline, branch map and provenance. Linked from notifications. */
export default async function JourneyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const valid = /^[1-9][0-9]{0,18}$/.test(id);
  return (
    <section className="space-y-6">
      <PageHeader
        title={valid ? `Journey #${id}` : "Journey"}
        description="Timeline, possible next steps and provenance of one work order."
      />
      <JourneyDetail idText={id} />
    </section>
  );
}
