"use client";

import { useId, useState } from "react";
import { useReadContracts } from "wagmi";
import type { Abi, Address } from "viem";

import { assetOnboardingAbi } from "@/abi";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AddressLabel, GuardedButton } from "@/components/onboarding-shared";
import { useOnboardingAddresses } from "@/hooks/use-onboarding";
import { useOnboardingActions } from "@/hooks/use-onboarding-actions";
import { formatDuration, formatUsdc, parseUsdc } from "@/lib/format";
import { pick, type CallResult } from "@/lib/multicall";
import { issuerStatusFromCode, type OnboardingConfig, type RawIssuerProfile } from "@/lib/onboarding";
import type { BaseGuardCtx, GuardResult } from "@/lib/onboarding-guards";
import { POLL_MS } from "@/lib/query";

import { AdminCard, KV, PreviewBox } from "../admin-ui";
import { DAY, parseAccount, parseDays, systemAddressGuard, tenorGuard } from "../onboarding-logic";

const NEED_ADMIN: GuardResult = { ok: false, reason: "Requires DEFAULT_ADMIN on AssetOnboarding" };

/** Onboarding settings (spec 6.7 card 3): default exposure limit, tenor bounds, servicer, token admin, pause. */
export function SettingsCard({ base, config }: { base: BaseGuardCtx; config: OnboardingConfig | undefined }) {
  const actions = useOnboardingActions();
  const isAdmin = base.isOnboardingAdmin;
  const limitId = useId();
  const minId = useId();
  const maxId = useId();
  const [limitText, setLimitText] = useState("");
  const [minText, setMinText] = useState("");
  const [maxText, setMaxText] = useState("");

  const limit = parseUsdc(limitText);
  const limitGuard: GuardResult = !isAdmin
    ? NEED_ADMIN
    : !config
      ? { ok: false, reason: "Loading…" }
      : limitText.trim() === "" || limit === undefined
        ? { ok: false, reason: "Enter a USDC amount." }
        : limit === 0n
          ? { ok: false, reason: "Default limit must be greater than 0." }
          : limit === config.defaultExposureLimit
            ? { ok: false, reason: "No changes to apply." }
            : { ok: true };

  const min = minText.trim() === "" ? config?.minTenor : parseDays(minText);
  const max = maxText.trim() === "" ? config?.maxTenor : parseDays(maxText);
  const tGuard: GuardResult = !config ? { ok: false, reason: "Loading…" } : tenorGuard(isAdmin, min, max, { min: config.minTenor, max: config.maxTenor });

  const pauseGuard: GuardResult = !isAdmin ? NEED_ADMIN : !config ? { ok: false, reason: "Loading…" } : { ok: true };

  return (
    <AdminCard
      id="onboarding-settings"
      title="Onboarding settings"
      description="Platform-wide limits for new work orders, the addresses that receive roles on future tokens, and the emergency pause."
      roles={[{ label: "DEFAULT_ADMIN (AssetOnboarding)", held: isAdmin }]}
      allowed={isAdmin}
      lockedReason="Requires DEFAULT_ADMIN on AssetOnboarding."
    >
      <PreviewBox>
        <KV
          label="Onboarding"
          value={config ? <Badge className={config.paused ? "bg-red-500/15 text-red-400" : "bg-emerald-500/15 text-emerald-400"}>{config.paused ? "Paused" : "Running"}</Badge> : "…"}
        />
        <KV label="Default exposure limit" value={config ? formatUsdc(config.defaultExposureLimit) : "…"} />
        <KV label="Tenor bounds" value={config ? `${formatDuration(config.minTenor)} – ${formatDuration(config.maxTenor)}` : "…"} />
        <KV label="Servicer (future tokens)" value={config ? <AddressLabel address={config.servicer} /> : "…"} />
        <KV label="Token admin (future tokens)" value={config ? <AddressLabel address={config.tokenAdmin} /> : "…"} />
      </PreviewBox>

      <div className="space-y-1.5">
        <Label htmlFor={limitId}>Default exposure limit (USDC)</Label>
        <div className="flex flex-wrap items-start gap-2">
          <Input id={limitId} className="max-w-48" inputMode="decimal" placeholder={config ? formatUsdc(config.defaultExposureLimit, 0) : ""} value={limitText} onChange={(e) => setLimitText(e.target.value)} />
          <GuardedButton
            guard={limitGuard}
            isPending={actions.isPending}
            onClick={async () => {
              if (limit !== undefined && (await actions.setDefaultExposureLimit(limit))) setLimitText("");
            }}
          >
            Set default limit
          </GuardedButton>
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-sm font-medium">Tenor bounds (days, chain time)</p>
        <div className="flex flex-wrap items-start gap-2">
          <div className="space-y-1">
            <Label htmlFor={minId} className="text-xs text-muted-foreground">Min</Label>
            <Input id={minId} className="w-24" inputMode="numeric" placeholder={config ? String(config.minTenor / DAY) : ""} value={minText} onChange={(e) => setMinText(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor={maxId} className="text-xs text-muted-foreground">Max</Label>
            <Input id={maxId} className="w-24" inputMode="numeric" placeholder={config ? String(config.maxTenor / DAY) : ""} value={maxText} onChange={(e) => setMaxText(e.target.value)} />
          </div>
          <div className="pt-5">
            <GuardedButton
              guard={tGuard}
              isPending={actions.isPending}
              onClick={async () => {
                if (min !== undefined && max !== undefined && (await actions.setTenorBounds(min, max))) {
                  setMinText("");
                  setMaxText("");
                }
              }}
            >
              Set tenor bounds
            </GuardedButton>
          </div>
        </div>
      </div>

      <SystemAddressField
        kind="servicer"
        label="Servicer address"
        note="Receives OPERATOR_ROLE on tokens created from now on."
        current={config?.servicer}
        isAdmin={isAdmin}
        isPending={actions.isPending}
        onSet={(a) => actions.setServicer(a)}
        buttonLabel="Set servicer"
      />
      <SystemAddressField
        kind="tokenAdmin"
        label="Token admin address"
        note="Applies to tokens created from now on; use the Roles card for existing tokens."
        current={config?.tokenAdmin}
        isAdmin={isAdmin}
        isPending={actions.isPending}
        onSet={(a) => actions.setTokenAdmin(a)}
        buttonLabel="Set token admin"
      />

      <div className="space-y-1.5">
        <GuardedButton
          guard={pauseGuard}
          isPending={actions.isPending}
          variant={config?.paused ? "default" : "destructive"}
          onClick={() => config && void actions.setPaused(!config.paused)}
        >
          {config?.paused ? "Unpause onboarding" : "Pause onboarding"}
        </GuardedButton>
        <p className="text-xs text-muted-foreground">
          While paused: withdraw, dispute, pay, release, cancel, expire, reconcile and write-off still work.
        </p>
      </div>
    </AdminCard>
  );
}

function SystemAddressField({
  kind, label, note, current, isAdmin, isPending, onSet, buttonLabel,
}: {
  kind: "servicer" | "tokenAdmin"; label: string; note: string; current: Address | undefined; isAdmin: boolean; isPending: boolean;
  onSet: (a: Address) => Promise<unknown>; buttonLabel: string;
}) {
  const id = useId();
  const { onboarding, chainId } = useOnboardingAddresses();
  const [text, setText] = useState("");
  const account = parseAccount(text);
  const q = useReadContracts({
    contracts: account && onboarding ? [{ address: onboarding, abi: assetOnboardingAbi as Abi, functionName: "getIssuer", args: [account], chainId }] : [],
    allowFailure: true,
    query: { enabled: !!account && !!onboarding, refetchInterval: POLL_MS },
  });
  const raw = pick<RawIssuerProfile>(q.data as readonly CallResult[] | undefined, 0);
  const guard = systemAddressGuard(kind, { isAdmin, account, current, issuerStatus: raw ? issuerStatusFromCode(raw.status) : undefined });
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex flex-wrap items-start gap-2">
        <Input
          id={id}
          className="max-w-md"
          placeholder={current ?? "0x…"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-invalid={text.trim() !== "" && !account ? true : undefined}
          autoComplete="off"
          spellCheck={false}
        />
        <GuardedButton
          guard={guard}
          isPending={isPending}
          onClick={async () => {
            if (account && (await onSet(account))) setText("");
          }}
        >
          {buttonLabel}
        </GuardedButton>
      </div>
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
  );
}
