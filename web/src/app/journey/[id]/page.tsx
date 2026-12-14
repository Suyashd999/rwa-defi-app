import type { Metadata } from "next";

export const metadata: Metadata = { title: "Journey · RWA Vault" };

/** Placeholder: the journey-admin agent replaces this page (ONBOARDING-SPEC 6.6, 9). Linked from notifications. */
export default async function JourneyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const valid = /^[1-9][0-9]{0,18}$/.test(id);
  return (
    <section className="space-y-2">
      <h1 className="text-2xl font-semibold tracking-tight">{valid ? `Journey #${id}` : "Journey"}</h1>
      {!valid && <p className="text-sm text-muted-foreground">Application not found.</p>}
    </section>
  );
}
