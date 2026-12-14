import type { Metadata } from "next";

import { DebtorView } from "@/components/debtor/debtor-view";

export const metadata: Metadata = { title: "Debtor · RWA Vault" };

export default function DebtorPage() {
  return <DebtorView />;
}
