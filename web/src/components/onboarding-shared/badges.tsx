import { Badge } from "@/components/ui/badge";
import {
  APP_STATE_LABELS,
  STAGE_TONES,
  type AppState,
  type DebtorStatus,
  type DisplayStage,
  type IssuerStatus,
  type StageTone,
} from "@/lib/onboarding";
import { cn } from "@/lib/utils";

export const TONE_CLASSES: Record<StageTone, string> = {
  neutral: "bg-secondary text-secondary-foreground",
  amber: "bg-amber-500/15 text-amber-400",
  emerald: "bg-emerald-500/15 text-emerald-400",
  red: "bg-red-500/15 text-red-400",
  muted: "bg-muted text-muted-foreground",
};

/** Display stage (spec 6.1) with its colour. */
export function AppStageBadge({ stage, className }: { stage: DisplayStage; className?: string }) {
  return (
    <Badge data-stage={stage} className={cn(TONE_CLASSES[STAGE_TONES[stage]], className)}>
      {stage}
    </Badge>
  );
}

const STATE_TONES: Record<AppState, StageTone> = {
  None: "muted", Submitted: "neutral", InReview: "neutral", ChangesRequested: "amber", Approved: "emerald",
  Rejected: "red", Withdrawn: "muted", Cancelled: "muted", Tokenized: "emerald", Repaid: "emerald",
  WrittenOff: "red", Expired: "muted",
};

/** Raw on-chain state. Stable test hook: `data-testid="app-state"` with the AppState name as text. */
export function AppStateBadge({ state, className }: { state: AppState; className?: string }) {
  return (
    <Badge data-testid="app-state" title={APP_STATE_LABELS[state]} className={cn(TONE_CLASSES[STATE_TONES[state]], className)}>
      {state}
    </Badge>
  );
}

const DEBTOR_TONES: Record<DebtorStatus, StageTone> = { Pending: "neutral", Confirmed: "emerald", Disputed: "red" };

/** Debtor response for the current revision. Stable test hook: `data-testid="debtor-status"`. */
export function DebtorStatusBadge({ status, revision, className }: { status: DebtorStatus; revision: number; className?: string }) {
  const text = status === "Pending" ? `Debtor pending (rev ${revision})` : `${status} (rev ${revision})`;
  return (
    <Badge data-testid="debtor-status" data-status={status} className={cn(TONE_CLASSES[DEBTOR_TONES[status]], className)}>
      {text}
    </Badge>
  );
}

const ISSUER_TONES: Record<IssuerStatus, StageTone> = { None: "muted", Pending: "amber", Approved: "emerald", Rejected: "red", Suspended: "red" };

export function IssuerStatusBadge({ status, className }: { status: IssuerStatus; className?: string }) {
  return (
    <Badge data-testid="issuer-status" className={cn(TONE_CLASSES[ISSUER_TONES[status]], className)}>
      {status === "None" ? "Not an issuer" : `Issuer ${status}`}
    </Badge>
  );
}

/** Amber chip for a pre-tokenization application past its due date (spec 6.1). */
export function PastDueChip({ className }: { className?: string }) {
  return <Badge className={cn(TONE_CLASSES.amber, className)}>Past due date: can be expired</Badge>;
}

/** Small role / persona chip (Acting-as panel, role holders, "Claimer not a validator"). */
export function RoleChip({ label, tone = "neutral", className }: { label: string; tone?: StageTone; className?: string }) {
  return (
    <Badge variant="outline" className={cn("font-normal", tone !== "neutral" && TONE_CLASSES[tone], className)}>
      {label}
    </Badge>
  );
}
