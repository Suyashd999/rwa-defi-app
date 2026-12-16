"use client";

import { useId, useState } from "react";
import { getAddress, isAddress, type Address, type Hex } from "viem";

import { DocumentLink, DocumentUploadField, GuardedButton, PUBLIC_NOTE_WARNING } from "@/components/onboarding-shared";
import { TokenAmountInput } from "@/components/token-amount-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useUniquenessCheck } from "@/hooks/use-onboarding";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { formatDate, formatDurationCompact, formatUsdc, toInputString } from "@/lib/format";
import {
  MAX_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_REF_LENGTH,
  byteLength,
  normalizeRef,
  type Application,
  type SubmitInput,
} from "@/lib/onboarding";
import { checkSubmitInput, guards, type BaseGuardCtx, type GuardCtx, type GuardResult } from "@/lib/onboarding-guards";
import { cn } from "@/lib/utils";

import {
  DUE_UNITS,
  dueDateFromDuration,
  dueInError,
  parseWholeNumber,
  showDueUnitSelect,
  tenorBoundsForUnit,
  type DueUnit,
} from "./logic";

/** Values that pre-fill the form ("Submit again" after a terminal state, or a resubmission). */
export type WorkOrderPrefill = {
  debtor?: Address; debtorName?: string; workOrderRef?: string; faceAmount?: bigint; documentHash?: Hex;
};

type Props =
  | { mode: "new"; ctx: BaseGuardCtx; prefill?: WorkOrderPrefill; onDone?: (res: unknown) => void }
  | { mode: "resubmit"; ctx: GuardCtx; app: Application; onDone?: (res: unknown) => void };

/**
 * Work-order form shared by "New work order" (submitApplication) and "Respond to changes" (resubmit).
 * Live checks C11-C21 against chain time and the uniqueness locks; the submit button shows the first failing one.
 */
export function WorkOrderForm(props: Props) {
  const { ctx } = props;
  const app = props.mode === "resubmit" ? props.app : undefined;
  const pre: WorkOrderPrefill = app
    ? { debtor: app.debtor, debtorName: app.debtorName, workOrderRef: app.workOrderRef, faceAmount: app.faceAmount, documentHash: app.documentHash }
    : (props.mode === "new" ? props.prefill : undefined) ?? {};

  const ids = { name: useId(), wallet: useId(), ref: useId(), days: useId(), keep: useId(), note: useId() };
  const actions = useOnboardingActions();
  // Unit select only when the live on-chain minimum tenor is below 1 day (testnet); otherwise days only, as before.
  const subDay = showDueUnitSelect(ctx.config.minTenor);
  const [unitChoice, setUnitChoice] = useState<DueUnit>("days");
  const unit: DueUnit = subDay ? unitChoice : "days";
  const tenor = tenorBoundsForUnit(unit, ctx.config.minTenor, ctx.config.maxTenor);

  const [debtorName, setDebtorName] = useState(pre.debtorName ?? "");
  const [walletText, setWalletText] = useState<string>(pre.debtor ?? "");
  const [ref, setRef] = useState(pre.workOrderRef ?? "");
  const [amountText, setAmountText] = useState(pre.faceAmount !== undefined ? toInputString(pre.faceAmount, 6) : "");
  const [amount, setAmount] = useState<bigint | undefined>(pre.faceAmount);
  // Default 7 days (demo step 4); out-of-range values are flagged inline against the live tenor limits.
  const [daysText, setDaysText] = useState("7");
  const [keepDue, setKeepDue] = useState(!!app);
  const [documentHash, setDocumentHash] = useState<Hex | undefined>(pre.documentHash);
  const [note, setNote] = useState("");

  // ----- derived inputs
  const walletTrim = walletText.trim();
  const debtor = walletTrim !== "" && isAddress(walletTrim, { strict: false }) ? getAddress(walletTrim) : undefined;
  let walletError: string | undefined;
  if (walletTrim !== "" && !debtor) walletError = "Not a valid address (0x followed by 40 hex characters).";
  else if (debtor && ctx.account && debtor.toLowerCase() === ctx.account.toLowerCase())
    walletError = "This is your own wallet: the debtor must be a different company.";

  const days = parseWholeNumber(daysText);
  const daysError: string | undefined = keepDue
    ? undefined
    : dueInError(daysText, unit, ctx.config.minTenor, ctx.config.maxTenor);
  const dueDate: bigint | undefined = keepDue && app
    ? app.dueDate
    : days !== undefined && ctx.now !== undefined
      ? dueDateFromDuration(ctx.now, days, unit)
      : undefined;

  const normRef = normalizeRef(ref);
  const uniq = useUniquenessCheck({ documentHash, debtor, workOrderRef: normRef || undefined, selfId: app?.id });

  const input: Partial<SubmitInput> = {
    debtor, debtorName, workOrderRef: normRef, faceAmount: amount, dueDate, documentHash,
  };
  const fieldGuard = checkSubmitInput(
    {
      ...input,
      selfId: app?.id,
      oldFaceAmount: app?.faceAmount,
      docOwner: documentHash ? uniq.docOwner : 0n,
      refOwner: debtor && normRef ? uniq.refOwner : 0n,
      docTokenized: documentHash ? (uniq.isLoading ? undefined : uniq.docTokenized) : false,
    },
    ctx,
  );
  const actionGuard: GuardResult = app
    ? guards.resubmit(app, { ...(ctx as GuardCtx), note })
    : guards.submit(undefined, ctx);
  const guard: GuardResult = !actionGuard.ok ? actionGuard : fieldGuard;

  const me = ctx.me;
  const exposureAfter =
    me && amount !== undefined ? me.exposure - (app?.faceAmount ?? 0n) + amount : undefined;
  const noteBytes = byteLength(note);

  async function send() {
    if (!guard.ok || !debtor || amount === undefined || dueDate === undefined || !documentHash) return;
    const full: SubmitInput = { debtor, debtorName, workOrderRef: normRef, faceAmount: amount, dueDate, documentHash };
    const res = app ? await actions.resubmit(app.id, full, note) : await actions.submitApplication(full);
    if (res && !app) {
      setDebtorName("");
      setWalletText("");
      setRef("");
      setAmountText("");
      setAmount(undefined);
      setDocumentHash(undefined);
    }
    if (res) props.onDone?.(res);
  }

  return (
    <div className="@container space-y-4" data-testid={app ? "resubmit-form" : "work-order-form"}>
      <div className="grid gap-4 @md:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={ids.name}>Debtor company name</Label>
          <Input
            id={ids.name}
            value={debtorName}
            maxLength={MAX_NAME_LENGTH}
            placeholder="Summit Construction Co"
            onChange={(e) => setDebtorName(e.target.value)}
            aria-describedby={`${ids.name}-hint`}
          />
          <p id={`${ids.name}-hint`} className="text-[13px] leading-[18px] text-muted-foreground">
            The company that owes this work order. {byteLength(debtorName)}/{MAX_NAME_LENGTH}
          </p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={ids.wallet}>Debtor wallet</Label>
          <Input
            id={ids.wallet}
            value={walletText}
            placeholder="0x…"
            spellCheck={false}
            autoComplete="off"
            className="font-mono"
            onChange={(e) => setWalletText(e.target.value)}
            aria-invalid={walletError ? true : undefined}
            aria-describedby={`${ids.wallet}-hint`}
          />
          <p id={`${ids.wallet}-hint`} className={cn("text-[13px] leading-[18px] [overflow-wrap:anywhere]", walletError ? "text-negative" : "text-muted-foreground")}>
            {walletError ?? (debtor ? `Checksummed: ${debtor}` : "Only this wallet can confirm, dispute and pay.")}
          </p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={ids.ref}>Work-order reference</Label>
          <Input
            id={ids.ref}
            value={ref}
            maxLength={MAX_REF_LENGTH}
            placeholder="SC-2026-0142"
            spellCheck={false}
            autoComplete="off"
            className="font-mono uppercase"
            onChange={(e) => setRef(normalizeRef(e.target.value))}
            aria-describedby={`${ids.ref}-hint`}
          />
          <p id={`${ids.ref}-hint`} className="text-[13px] leading-[18px] text-muted-foreground">
            1-{MAX_REF_LENGTH} characters, A-Z 0-9 - _ / . (auto-uppercased).
          </p>
        </div>
        <TokenAmountInput
          label="Face amount"
          value={amountText}
          decimals={6}
          symbol="USDC"
          onChange={(t, p) => {
            setAmountText(t);
            setAmount(p);
          }}
        />
      </div>

      <div className="grid gap-1.5">
        {app && (
          <label htmlFor={ids.keep} className="flex items-center gap-2 text-sm">
            <input
              id={ids.keep}
              type="checkbox"
              checked={keepDue}
              onChange={(e) => setKeepDue(e.target.checked)}
              className="size-4 accent-primary"
            />
            Keep the current due date ({formatDate(app.dueDate, { time: true })}, chain time)
          </label>
        )}
        {!keepDue && (
          <>
            <Label htmlFor={ids.days}>{`Due in (${unit})`}</Label>
            <div className="flex flex-wrap items-center gap-2">
            <Input
              id={ids.days}
              type="number"
              inputMode="numeric"
              min={tenor.min}
              max={tenor.max}
              step={1}
              value={daysText}
              className="max-w-40 tabular-nums"
              onChange={(e) => setDaysText(e.target.value)}
              aria-invalid={daysError ? true : undefined}
              aria-describedby={`${ids.days}-hint`}
            />
            {subDay && (
              <select
                aria-label="Due in unit"
                value={unit}
                onChange={(e) => setUnitChoice(e.target.value as DueUnit)}
                className="h-9 rounded-lg border border-input bg-card px-2 text-sm shadow-xs outline-none focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-ring"
              >
                {DUE_UNITS.map((u) => (
                  <option key={u.value} value={u.value}>{u.label}</option>
                ))}
              </select>
            )}
            </div>
          </>
        )}
        <p id={`${ids.days}-hint`} className={cn("text-[13px] leading-[18px]", daysError ? "text-negative" : "text-muted-foreground")}>
          {daysError ??
            (dueDate !== undefined
              ? `Due ${formatDate(dueDate, { time: true })} (chain time).`
              : "Loading chain time")}{" "}
          {ctx.config.maxTenor > 0n
            ? subDay
              ? `Tenor limits: ${formatDurationCompact(ctx.config.minTenor)} – ${formatDurationCompact(ctx.config.maxTenor)} from now (chain time).`
              : `Tenor limits: ${tenor.min}-${tenor.max} days from now (chain time).`
            : "Loading tenor limits…"}
        </p>
      </div>

      <div className="grid gap-2">
        {documentHash && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">{app ? "Current document:" : "Document:"}</span>
            <DocumentLink hash={documentHash} />
          </div>
        )}
        <DocumentUploadField
          label={documentHash ? "Replace work-order document (optional)" : "Work-order document"}
          onUploaded={(d) => setDocumentHash(d.hash)}
        />
      </div>

      {app && (
        <div className="grid gap-1.5">
          <Label htmlFor={ids.note}>Note to the validation desk</Label>
          <textarea
            id={ids.note}
            value={note}
            rows={3}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What changed in this revision"
            className="w-full rounded-lg border border-input bg-card px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            aria-describedby={`${ids.note}-hint`}
          />
          <p id={`${ids.note}-hint`} className="flex justify-between gap-3 text-[13px] leading-[18px] text-muted-foreground">
            <span>Required. {PUBLIC_NOTE_WARNING}</span>
            <span className={noteBytes > MAX_NOTE_LENGTH ? "text-negative" : undefined}>
              {noteBytes}/{MAX_NOTE_LENGTH}
            </span>
          </p>
        </div>
      )}

      <div className="space-y-1 rounded-lg bg-muted px-3 py-2.5 text-[13px] leading-[18px] text-muted-foreground" aria-live="polite">
        {me && (
          <p className={exposureAfter !== undefined && exposureAfter > me.effectiveLimit ? "text-negative" : undefined}>
            Exposure after this order:{" "}
            <span className="tabular-nums">
              {exposureAfter !== undefined ? formatUsdc(exposureAfter) : formatUsdc(me.exposure)} of {formatUsdc(me.effectiveLimit)}
            </span>
          </p>
        )}
        <p>
          Document lock:{" "}
          {!documentHash
            ? "upload a document"
            : uniq.isLoading
              ? "checking…"
              : uniq.docTokenized
                ? "already tokenized"
                : uniq.docOwner && uniq.docOwner > 0n
                  ? `attached to application #${uniq.docOwner}`
                  : "free"}
          {" · "}Reference lock:{" "}
          {!debtor || !normRef
            ? "enter debtor wallet and reference"
            : uniq.isLoading
              ? "checking…"
              : uniq.refOwner && uniq.refOwner > 0n
                ? `used by application #${uniq.refOwner}`
                : "free"}
        </p>
        {app && <p>A resubmission creates revision {app.revision + 1}; the debtor must confirm again.</p>}
      </div>

      <GuardedButton guard={guard} isPending={actions.isPending} onClick={() => void send()}>
        {actions.isPending ? "Sending…" : app ? "Resubmit" : "Submit work order"}
      </GuardedButton>
    </div>
  );
}
