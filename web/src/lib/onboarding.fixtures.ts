import { zeroHash, type Address } from "viem";

import type { Application } from "./onboarding";

export const FX_ISSUER = "0x90F79bf6EB2c4f870365E785982E1f101E93b906" as Address;
export const FX_DEBTOR = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65" as Address;

/** Test fixture (not imported by app code). Demo personas: Harbor Metalworks Ltd / Summit Construction Co (fictitious). */
export function makeApp(over: Partial<Application> = {}): Application {
  return {
    id: 1n, issuer: FX_ISSUER, debtor: FX_DEBTOR, validator: null, approvedBy: null,
    state: "Submitted", debtorStatus: "Pending", revision: 1,
    dueDate: 1_000_000n, submittedAt: 1n, decidedAt: 0n, tokenizedAt: 0n, repaidAt: 0n,
    faceAmount: 50_000_000_000n, documentHash: `0x${"11".repeat(32)}`, refKey: `0x${"22".repeat(32)}`, debtorTermsHash: zeroHash,
    priorDocApp: 0n, priorRefApp: 0n, risk: null, token: null, workOrderRef: "SC-2026-0142", debtorName: "Summit Construction Co",
    debtorCheck: "", termsHash: `0x${"33".repeat(32)}`,
    ...over,
  };
}

