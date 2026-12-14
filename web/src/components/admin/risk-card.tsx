"use client";

import { useState } from "react";

import { riskEngineAbi } from "@/abi";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/app/field";
import { Input } from "@/components/ui/input";
import { useDeployment } from "@/hooks/use-deployment";
import { useTx } from "@/hooks/use-tx";
import { formatUsdc } from "@/lib/format";
import { cn } from "@/lib/utils";

import { ActionButton, AdminCard, KV, PreviewBox, Warn } from "./admin-ui";
import {
  RISK_FIELD_LABELS,
  configToDraftText,
  parseRiskDraft,
  previewFairValue,
  riskDraftEquals,
  validateRiskDraft,
  type RiskDraftText,
  type RiskField,
} from "./logic";
import type { AssetCardProps } from "./types";

const PERCENT_FIELDS: RiskField[] = ["maxLtv", "liqThreshold", "bonus", "discountRate", "pd", "lgd"];

/** RISK_ADMIN: setConfig(asset, struct) with contract-mirroring validation and a live fair-value preview. */
export function RiskCard({ asset, roles, chain }: AssetCardProps) {
  const { deployment } = useDeployment();
  const { send, isPending } = useTx();
  const [edits, setEdits] = useState<Partial<RiskDraftText>>({});

  const allowed = roles.riskAdmin;
  const cfg = asset.config;
  const text: RiskDraftText = { ...configToDraftText(cfg), ...edits };
  const { draft, fieldErrors } = parseRiskDraft(text);
  const violations = draft ? validateRiskDraft(draft) : [];
  const changed = draft ? !riskDraftEquals(draft, cfg) : false;
  const isCashFlow = cfg.kind === 0;

  const after =
    draft && isCashFlow
      ? previewFairValue({ draft, face: asset.faceValuePerToken, status: asset.status, maturity: asset.maturity, now: chain.now })
      : undefined;
  const now = asset.fairValue;
  const deltaBps = after !== undefined && now !== undefined && now > 0n ? ((after - now) * 10_000n) / now : undefined;

  const reason = !draft
    ? "Fix the highlighted fields."
    : violations.length > 0
      ? violations[0]
      : !changed
        ? "No changes to apply."
        : false;

  const apply = async () => {
    if (!draft) return;
    const res = await send({
      label: `Set ${asset.symbol} risk config`,
      address: deployment.RiskEngine,
      abi: riskEngineAbi,
      functionName: "setConfig",
      args: [
        asset.address,
        {
          kind: cfg.kind,
          listed: cfg.listed,
          maxLtvBps: Number(draft.maxLtvBps),
          liqThresholdBps: Number(draft.liqThresholdBps),
          liqBonusBps: Number(draft.liqBonusBps),
          discountRateBps: Number(draft.discountRateBps),
          pdBps: Number(draft.pdBps),
          lgdBps: Number(draft.lgdBps),
          maxPriceAge: Number(draft.maxPriceAge),
        },
      ],
    });
    if (res) setEdits({});
  };

  const setField = (f: RiskField, v: string) => setEdits((e) => ({ ...e, [f]: v }));
  const presetPd = (pct: string) => setEdits((e) => ({ ...e, pd: pct }));
  const showPresets = asset.key === "INV_ACME";

  return (
    <AdminCard
      id="risk"
      title="Risk config"
      description={`Edit the RiskEngine parameters for ${asset.symbol}. Changes apply to every loan and listing immediately.`}
      roles={[{ label: "Risk admin", held: allowed }]}
      allowed={allowed}
      lockedReason="Requires RISK_ADMIN on the RiskEngine."
    >
      {showPresets && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" size="sm" variant="secondary" disabled={!allowed} onClick={() => presetPd("50")}>
            PD 50%
          </Button>
          <Button type="button" size="sm" variant="secondary" disabled={!allowed} onClick={() => presetPd("2")}>
            Restore PD 2%
          </Button>
          <span className="type-helper">Demo step 6: obligor downgrade. Presets fill the form; review, then Apply.</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {PERCENT_FIELDS.map((f) => (
          <RiskInput
            key={f}
            field={f}
            value={text[f]}
            suffix="%"
            error={fieldErrors[f]}
            dirty={edits[f] !== undefined && edits[f] !== configToDraftText(cfg)[f]}
            current={configToDraftText(cfg)[f]}
            disabled={!allowed}
            onChange={setField}
          />
        ))}
        <RiskInput
          field="maxPriceAge"
          value={text.maxPriceAge}
          suffix="sec"
          error={fieldErrors.maxPriceAge}
          dirty={edits.maxPriceAge !== undefined && edits.maxPriceAge !== configToDraftText(cfg).maxPriceAge}
          current={configToDraftText(cfg).maxPriceAge}
          disabled={!allowed}
          onChange={setField}
        />
      </div>
      <p className="type-helper">
        {isCashFlow
          ? "Cash-flow asset: max price age is unused. Fair value = face × (1 − PD × LGD) / (1 + r × t/365)."
          : "Commodity: PD, LGD and discount rate are unused; fair value is the pushed spot price."}
      </p>

      {violations.map((v) => (
        <Warn key={v} tone="bad">{v}</Warn>
      ))}

      <PreviewBox>
        <KV label="Fair value now (on-chain)" value={now !== undefined ? `${formatUsdc(now, 4)}` : "unavailable (stale)"} />
        {isCashFlow ? (
          <>
            <KV
              label="Fair value after change"
              value={after !== undefined ? formatUsdc(after, 4) : "—"}
              tone={deltaBps !== undefined && deltaBps < 0n ? "bad" : deltaBps !== undefined && deltaBps > 0n ? "good" : undefined}
            />
            <KV
              label="Change"
              value={deltaBps !== undefined ? `${deltaBps > 0n ? "+" : ""}${(Number(deltaBps) / 100).toFixed(2)}%` : "—"}
            />
          </>
        ) : (
          <KV label="Fair value after change" value="unchanged (spot price)" />
        )}
        <p className="pt-3 text-sm text-foreground">
          Preview uses the same formula as RiskEngine.fairValue at the estimated next-block time.
        </p>
      </PreviewBox>

      {changed && cfg.kind === 0 && draft && after !== undefined && now !== undefined && after < now && (
        <Warn>Lower fair value shrinks collateral value: open loans may become liquidatable.</Warn>
      )}

      <div className="flex flex-wrap items-start gap-3">
        <ActionButton onClick={apply} reason={reason} pending={isPending}>
          Apply config
        </ActionButton>
        <Button type="button" variant="secondary" disabled={!allowed || Object.keys(edits).length === 0} onClick={() => setEdits({})}>
          Reset form
        </Button>
      </div>
    </AdminCard>
  );
}

function RiskInput({
  field,
  value,
  suffix,
  error,
  dirty,
  current,
  disabled,
  onChange,
}: {
  field: RiskField;
  value: string;
  suffix: string;
  error?: string;
  dirty: boolean;
  /** the on-chain value as input text, shown when the field was edited */
  current: string;
  disabled: boolean;
  onChange: (f: RiskField, v: string) => void;
}) {
  return (
    <Field label={RISK_FIELD_LABELS[field]} error={error} helper={dirty ? `Changed from ${current} ${suffix}` : undefined}>
      {(p) => (
        <div className="relative">
          <Input
            {...p}
            inputMode="decimal"
            autoComplete="off"
            value={value}
            disabled={disabled}
            className={cn("pr-12 tabular-nums", dirty && "border-primary")}
            onChange={(e) => onChange(field, e.target.value)}
          />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">
            {suffix}
          </span>
        </div>
      )}
    </Field>
  );
}
