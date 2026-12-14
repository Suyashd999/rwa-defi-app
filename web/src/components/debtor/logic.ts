import { formatDate, formatDuration, formatFixed, formatUsdc, USDC_DECIMALS } from "@/lib/format";
import type { Application } from "@/lib/onboarding";
import type { TokenState } from "@/lib/onboarding-guards";

/** "Pay 50,000.00 USDC" (spec 6.5 button text). */
export function payLabel(amount: bigint): string {
  return `Pay ${formatFixed(amount, USDC_DECIMALS, 2)} USDC`;
}

export type StatusNote = { tone: "info" | "good" | "warn" | "bad"; text: string };

/**
 * What the debtor should know about this work order right now (spec 6.5), from the application state, the
 * token status and CHAIN time. `now` undefined = chain time not loaded yet.
 */
export function debtorStatusNote(app: Application, token: TokenState | undefined, now: bigint | undefined): StatusNote | undefined {
  switch (app.state) {
    case "Submitted":
    case "InReview":
      if (app.debtorStatus === "Pending")
        return { tone: "warn", text: `Action needed: confirm or dispute revision ${app.revision}. The validation desk cannot approve until you confirm these exact terms.` };
      if (app.debtorStatus === "Confirmed")
        return { tone: "good", text: `You confirmed revision ${app.revision}. The validation desk reviews it next.` };
      return { tone: "warn", text: `You disputed revision ${app.revision}. Approval is blocked until the issuer resubmits.` };
    case "ChangesRequested":
      return { tone: "info", text: "The validation desk asked the issuer for changes. You will be asked to respond again after the resubmission." };
    case "Approved":
      return { tone: "good", text: "Approved by the validation desk. Waiting for the issuer to tokenize it." };
    case "Rejected":
      return { tone: "bad", text: "Rejected by the validation desk. Nothing is owed through this platform." };
    case "Withdrawn":
      return { tone: "info", text: "Withdrawn by the issuer. Nothing is owed through this platform." };
    case "Cancelled":
      return { tone: "info", text: "Cancelled by the platform admin. Nothing is owed through this platform." };
    case "Expired":
      return { tone: "info", text: "Expired: the due date passed before it was tokenized." };
    case "Repaid":
      return {
        tone: "good",
        text: `Paid on ${formatDate(app.repaidAt, { time: true })} (chain time), token settled; holders can redeem at par.`,
      };
    case "WrittenOff":
      return { tone: "bad", text: "Written off by the platform admin after default. On-chain payment is closed." };
    case "Tokenized": {
      if (!token) return undefined;
      if (token.status === 3)
        return { tone: "warn", text: "The token was settled outside the app. Anyone can reconcile the application to close it." };
      if (token.status === 2) return { tone: "bad", text: "The asset was marked defaulted; on-chain payment is closed." };
      if (now === undefined) return { tone: "info", text: "Loading chain time" };
      if (token.status === 1) {
        if (now < token.graceEndsAt)
          return {
            tone: "warn",
            text: `In grace until ${formatDate(token.graceEndsAt, { time: true })} (chain time): pay now to cure.`,
          };
        return { tone: "bad", text: "Grace ended; you can still pay until the servicer marks the asset defaulted." };
      }
      if (now >= app.dueDate)
        return {
          tone: "warn",
          text: `Overdue by ${formatDuration(now - app.dueDate)} (chain time). Pay ${formatUsdc(app.faceAmount)} now; the servicer can start a grace period.`,
        };
      return {
        tone: "info",
        text: `Tokenized and held by investors. ${formatUsdc(app.faceAmount)} is payable from ${formatDate(app.dueDate, { time: true })} (in ${formatDuration(app.dueDate - now)}, chain time).`,
      };
    }
    default:
      return undefined;
  }
}

export type PayStep = "approve" | "pay" | "done";

/** Which of the two payment steps is current: approve USDC to AssetOnboarding, then payOrder. */
export function payStep(app: Pick<Application, "state" | "faceAmount">, allowance: bigint | undefined): PayStep {
  if (app.state === "Repaid") return "done";
  if (allowance === undefined || allowance < app.faceAmount) return "approve";
  return "pay";
}

/** True when the debtor still has something to do on this application (sorts first, "Action needed"). */
export function needsDebtorAction(app: Application, token: TokenState | undefined, now: bigint | undefined): boolean {
  if ((app.state === "Submitted" || app.state === "InReview") && app.debtorStatus === "Pending") return true;
  if (app.state === "Tokenized" && token && (token.status === 0 || token.status === 1) && now !== undefined && now >= app.dueDate)
    return true;
  if (app.state === "Tokenized" && token?.status === 3) return true;
  return false;
}
