"use client";

import { useId, useMemo, useState } from "react";
import { ChevronDown, Clock } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { GuardedButton } from "@/components/onboarding-shared";
import { useChainNowTicking, useChainTime, useTimeTravel } from "@/hooks/use-chain-time";
import { formatDate } from "@/lib/format";
import { OPEN_STATES, type Application } from "@/lib/onboarding";
import type { GuardResult } from "@/lib/onboarding-guards";
import { cn } from "@/lib/utils";

import { parseSeconds, secondsToDue } from "./journey-logic";

const OK: GuardResult = { ok: true };
const PRESETS = [
  { label: "+1 hour", seconds: 3_600 },
  { label: "+1 day", seconds: 86_400 },
  { label: "+7 days", seconds: 7 * 86_400 },
];

/** Local anvil time machine (31337 only; hidden elsewhere). Advances chain time for everyone. */
export function TimeMachine({ applications }: { applications: Application[] }) {
  const { canTravel, advance, isPending } = useTimeTravel();
  const { now } = useChainTime();
  const ticking = useChainNowTicking();
  const [open, setOpen] = useState(false);
  const [appId, setAppId] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const customId = useId();
  const panelId = useId();

  // Applications whose due date still lies ahead: open ones and tokenized ones (to test overdue / pay).
  const targets = useMemo(
    () => applications.filter((a) => (OPEN_STATES.includes(a.state) || a.state === "Tokenized") && now !== undefined && a.dueDate > now),
    [applications, now],
  );
  const items = useMemo(() => targets.map((a) => ({ value: a.id.toString(), label: `#${a.id} ${a.workOrderRef} (due ${formatDate(a.dueDate)})` })), [targets]);
  const selected = targets.find((a) => a.id.toString() === appId);
  const jump = selected ? secondsToDue(selected.dueDate, now) : undefined;
  const customSeconds = parseSeconds(custom);

  if (!canTravel) return null;

  const busy: GuardResult | undefined = isPending ? { ok: false, reason: "Advancing chain time…" } : undefined;
  const timeGuard: GuardResult = now === undefined ? { ok: false, reason: "Loading chain time" } : OK;
  const jumpGuard: GuardResult =
    busy ?? (timeGuard.ok ? (!selected ? { ok: false, reason: targets.length ? "Pick an application." : "No application with a future due date." } : jump === undefined ? { ok: false, reason: "Already past its due date." } : OK) : timeGuard);
  const customGuard: GuardResult =
    busy ?? (custom.trim() === "" ? { ok: false, reason: "Enter seconds." } : customSeconds === undefined ? { ok: false, reason: "Whole seconds between 1 and 10 years." } : OK);

  return (
    <Card data-testid="time-machine">
      <CardHeader>
        <button
          type="button"
          className="flex w-full items-center justify-between gap-2 text-left"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
        >
          <CardTitle className="flex items-center gap-2">
            <Clock className="size-4 text-emerald-400" aria-hidden /> Time machine
          </CardTitle>
          <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
        </button>
        <CardDescription>
          Chain time now: {ticking === undefined ? "Loading chain time" : formatDate(ticking, { time: true })}
        </CardDescription>
      </CardHeader>
      {open && (
        <CardContent id={panelId} className="space-y-4">
          <p className="text-xs text-amber-400">
            Local anvil only. Advances chain time for everyone: KYC expires after 30 days, gold price is stale after 24 h, vault
            interest accrues.
          </p>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <GuardedButton key={p.label} guard={busy ?? timeGuard} size="sm" variant="outline" showReason={false} onClick={() => void advance(p.seconds)}>
                {p.label}
              </GuardedButton>
            ))}
          </div>

          <div className="space-y-1.5">
            <Label>Jump to due date of</Label>
            <Select value={appId} items={items} onValueChange={(v) => setAppId(typeof v === "string" ? v : null)}>
              <SelectTrigger className="w-full" aria-label="Application to jump to">
                <SelectValue placeholder="Pick an application" />
              </SelectTrigger>
              <SelectContent>
                {items.map((i) => (
                  <SelectItem key={i.value} value={i.value}>
                    {i.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <GuardedButton guard={jumpGuard} size="sm" onClick={() => jump !== undefined && void advance(jump)}>
              {selected ? `Jump to due date of #${selected.id}` : "Jump to due date"}
            </GuardedButton>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={customId}>Custom seconds</Label>
            <div className="flex items-start gap-2">
              <Input
                id={customId}
                inputMode="numeric"
                placeholder="e.g. 7200"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                aria-invalid={custom.trim() !== "" && customSeconds === undefined ? true : undefined}
                aria-label="Seconds to advance chain time"
              />
              <GuardedButton guard={customGuard} size="default" variant="secondary" onClick={() => customSeconds && void advance(customSeconds)}>
                Advance
              </GuardedButton>
            </div>
          </div>
          {(busy || !timeGuard.ok) && (
            <p className="text-xs text-muted-foreground" data-testid="disabled-reason">{busy ? "Advancing chain time…" : "Loading chain time"}</p>
          )}
        </CardContent>
      )}
    </Card>
  );
}
