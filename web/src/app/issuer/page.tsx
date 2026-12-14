import type { Metadata } from "next";

import { IssuerWorkspace } from "@/components/issuer/issuer-workspace";

export const metadata: Metadata = { title: "Issuer · RWA Vault" };

export default function IssuerPage() {
  return <IssuerWorkspace />;
}
