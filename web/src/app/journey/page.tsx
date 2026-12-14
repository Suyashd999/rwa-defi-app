import type { Metadata } from "next";

import { JourneyView } from "@/components/journey/journey-view";

export const metadata: Metadata = { title: "Journey · RWA Vault" };

export default function JourneyPage() {
  return <JourneyView />;
}
