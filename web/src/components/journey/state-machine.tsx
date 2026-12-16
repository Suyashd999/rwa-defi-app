"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Check, ExternalLink, Flag } from "lucide-react";

import { CopyHash } from "@/components/market/copy-hash";
import { useDeployment } from "@/hooks/use-deployment";
import type { TimelineEntry } from "@/hooks/use-onboarding-events";
import { explorerTxUrl } from "@/lib/explorer";
import { formatDate, shortAddr, shortHash } from "@/lib/format";
import { displayStage, type Application, type DisplayStage } from "@/lib/onboarding";
import { allTransitions, type GuardCtx, type Transition } from "@/lib/onboarding-guards";
import { cn } from "@/lib/utils";

import { TERMINAL_NOTES } from "./branch-map";
import { ACTOR_LABELS } from "./journey-logic";
import {
  ACTOR_SHORT,
  EDGE_BY_ID,
  LABEL_H,
  TREE_BOXES,
  TREE_CAPTIONS,
  TREE_EDGES,
  VIEWBOX,
  automaticFrom,
  boxStates as boxStatesOf,
  historyFromEntries,
  isTerminalStage,
  liveEdges,
  nextSteps,
  visitedOf,
  type Actor,
  type BoxState as ModelBoxState,
  type HistoryStep,
  type NextStep,
  type Point,
  type StateEdge,
  type TreeBox,
  type TreeLabel,
  type Visited,
} from "./state-machine-model";

/** Actions the Branch map runs in place on /journey/[id] (no other page to open). */
const RUNS_IN_BRANCH_MAP: readonly Transition["action"][] = ["expire", "reconcile"];

type History = { entries: readonly TimelineEntry[]; isLoading: boolean; error: Error | null };

export type StateMachineProps = {
  app: Application;
  /** undefined while the card's wallet context is loading: the diagram shows the stage only */
  ctx: GuardCtx | undefined;
  /** chain time */
  now: bigint | undefined;
  /** the application's timeline (already fetched by the page); enables visited nodes/edges and transaction links */
  history?: History;
  className?: string;
};

/* ------------------------------------------------------------------ svg helpers */

/** Polyline with rounded corners (quadratic through each corner). */
function pathOf(points: readonly Point[], radius = 8): string {
  const toward = (from: Point, to: Point, d: number): Point => {
    const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    return { x: from.x + ((to.x - from.x) / len) * d, y: from.y + ((to.y - from.y) / len) * d };
  };
  let d = `M${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const r = Math.min(radius, Math.hypot(points[i - 1].x - p.x, points[i - 1].y - p.y) / 2, Math.hypot(points[i + 1].x - p.x, points[i + 1].y - p.y) / 2);
    const a = toward(p, points[i - 1], r);
    const b = toward(p, points[i + 1], r);
    d += ` L${a.x} ${a.y} Q${p.x} ${p.y} ${b.x} ${b.y}`;
  }
  const last = points[points.length - 1];
  return `${d} L${last.x} ${last.y}`;
}

type EdgeTone = "mine" | "live" | "visited" | "muted";

const EDGE_STROKE: Record<EdgeTone, string> = {
  mine: "stroke-primary",
  live: "stroke-foreground",
  visited: "stroke-positive",
  muted: "stroke-muted-foreground/40",
};
const EDGE_ARROW: Record<EdgeTone, string> = { mine: "sm-arrow-mine", live: "sm-arrow-live", visited: "sm-arrow-visited", muted: "sm-arrow-muted" };
const EDGE_WIDTH: Record<EdgeTone, number> = { mine: 2.5, live: 2, visited: 2, muted: 1.5 };
const EDGE_ORDER: EdgeTone[] = ["muted", "visited", "live", "mine"];

function edgeSentence(e: StateEdge, actor: Actor | undefined): string {
  const who = actor ? ` (${ACTOR_SHORT[actor]})` : "";
  return `${e.label}${who}: ${e.from} to ${e.to}`;
}

function Label({ label, tone }: { label: TreeLabel; tone: "mine" | "live" | "muted" }) {
  const { at, w, text } = label;
  return (
    <g pointerEvents="none">
      <rect
        x={at.x - w / 2} y={at.y - LABEL_H / 2} width={w} height={LABEL_H} rx={6}
        className={cn("fill-card transition-[stroke] duration-200 ease-out motion-reduce:transition-none", tone === "mine" ? "stroke-primary" : tone === "live" ? "stroke-foreground" : "stroke-border")}
        strokeWidth={tone === "muted" ? 1 : 1.5}
      />
      <text x={at.x} y={at.y} textAnchor="middle" dominantBaseline="central" fontSize={11} className={tone === "muted" ? "fill-muted-foreground" : "fill-foreground font-medium"}>
        {text}
      </text>
    </g>
  );
}

const MOVE = "transition-[fill,stroke,stroke-width] duration-200 ease-out motion-reduce:transition-none";
const MOVE_FILL = "transition-[fill] duration-200 ease-out motion-reduce:transition-none";

function Badge({ x, y, w, text }: { x: number; y: number; w: number; text: string }) {
  return (
    <g pointerEvents="none">
      <rect x={x} y={y - 7} width={w} height={14} rx={7} strokeWidth={1} className="fill-card stroke-border" />
      <text x={x + w / 2} y={y} textAnchor="middle" dominantBaseline="central" fontSize={10} className="fill-muted-foreground">{text}</text>
    </g>
  );
}

type BoxState = { isCurrent: boolean; isReachable: boolean; isVisited: boolean; sub: string | undefined };

/** A state box (node or leaf): current = indigo fill, next = ink outline, visited = positive tint, final = double border + "Final". */
function StateBox({ box, st, linked }: { box: TreeBox; st: BoxState; linked: boolean }) {
  const { isCurrent, isReachable, isVisited, sub } = st;
  const x = box.x - box.w / 2;
  const y = box.y - box.h / 2;
  const fill = isCurrent ? "fill-primary" : isVisited ? "fill-positive-soft" : "fill-card";
  const stroke = isCurrent ? "stroke-primary" : isReachable ? "stroke-foreground" : isVisited ? "stroke-positive-border" : "stroke-border";
  const text = isCurrent ? "fill-primary-foreground" : isReachable ? "fill-foreground" : isVisited ? "fill-positive" : "fill-muted-foreground";
  return (
    <>
      <rect x={x} y={y} width={box.w} height={box.h} rx={10} strokeWidth={isCurrent || isReachable ? 2 : 1} className={cn(fill, stroke, MOVE)} />
      {box.terminal && (
        <rect x={x + 4} y={y + 4} width={box.w - 8} height={box.h - 8} rx={7} strokeWidth={1} className={cn("fill-none", isCurrent ? "stroke-primary-foreground" : stroke, MOVE)} />
      )}
      <text
        x={box.x} y={sub ? box.y - 6 : box.y} textAnchor="middle" dominantBaseline="central" fontSize={12}
        className={cn("font-semibold", text, MOVE_FILL, linked && "group-hover:underline")}
      >
        {box.stage}
      </text>
      {sub && (
        <text x={box.x} y={box.y + 9} textAnchor="middle" dominantBaseline="central" fontSize={11} className={cn(text, MOVE_FILL)}>
          {sub}
        </text>
      )}
      {box.repeat && <Badge x={x + 6} y={y} w={72} text="↺ same state" />}
      {box.terminal && <Badge x={x + box.w - 44} y={y} w={38} text="Final" />}
    </>
  );
}

/** A back-edge drawn as a short stub next to the node it leaves; it takes the colour of the edge it stands for. */
function StubBox({ box, tone }: { box: TreeBox; tone: EdgeTone }) {
  const x = box.x - box.w / 2;
  const y = box.y - box.h / 2;
  const active = tone === "mine" || tone === "live";
  const stroke = tone === "mine" ? "stroke-primary" : tone === "live" ? "stroke-foreground" : tone === "visited" ? "stroke-positive-border" : "stroke-border";
  const text = active ? "fill-foreground" : tone === "visited" ? "fill-positive" : "fill-muted-foreground";
  return (
    <>
      <rect
        x={x} y={y} width={box.w} height={box.h} rx={8} strokeWidth={tone === "mine" ? 2.5 : active ? 2 : 1} strokeDasharray={active ? undefined : "4 3"}
        className={cn(tone === "visited" ? "fill-positive-soft" : "fill-card", stroke, MOVE)}
      />
      <text x={box.x} y={box.y - 7} textAnchor="middle" dominantBaseline="central" fontSize={12} className={cn("font-semibold", text, MOVE_FILL)}>
        {`↩ back to ${box.stage}`}
      </text>
      <text x={box.x} y={box.y + 8} textAnchor="middle" dominantBaseline="central" fontSize={11} className={cn(text, MOVE_FILL)}>
        {tone === "visited" ? `${box.stubAction ?? ""} · taken` : box.stubAction}
      </text>
    </>
  );
}

/* ----------------------------------------------------------------- tx reference */

function TxRef({ hash, chainId }: { hash: string; chainId: number }) {
  const url = explorerTxUrl(chainId, hash);
  if (!url) return <CopyHash value={hash} chars={6} />;
  return (
    <a
      href={url} target="_blank" rel="noopener noreferrer"
      className="inline-flex items-center gap-1 rounded-sm font-mono text-xs text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      aria-label={`Transaction ${shortHash(hash)}, opens in a new tab`}
    >
      {shortHash(hash)} <ExternalLink className="size-3" aria-hidden />
    </a>
  );
}

/* --------------------------------------------------------------------- steps */

function StepRow({ step, app }: { step: NextStep; app: Application }) {
  const t = step.transition;
  const here = RUNS_IN_BRANCH_MAP.includes(t.action);
  return (
    <li data-testid={`sm-step-${t.action}`} className="grid gap-1.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-4">
      <div className="min-w-0 space-y-0.5">
        <p className="flex flex-wrap items-center gap-x-1.5 text-sm font-medium">
          <span>{t.label}</span>
          {step.kind === "edge" && (
            <span className="inline-flex items-center gap-1 font-normal text-muted-foreground">
              <ArrowRight className="size-3.5" aria-hidden /> {step.target}
            </span>
          )}
        </p>
        <p className="text-[13px] leading-[18px] text-muted-foreground">{ACTOR_LABELS[t.actor]}</p>
        {t.guard.ok ? (
          <p className="flex items-center gap-1 text-[13px] leading-[18px] text-positive">
            <Check className="size-3.5" aria-hidden /> You can do this now
          </p>
        ) : (
          <p className="text-[13px] leading-[18px] text-muted-foreground">You cannot: {t.guard.reason}</p>
        )}
      </div>
      {t.guard.ok && (
        <div className="sm:justify-self-end">
          {here ? (
            <a href="#branch-map" aria-label={`${t.label}: use the branch map`} className="rounded-sm text-sm font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
              Use the branch map
            </a>
          ) : (
            <Link href={t.href} aria-label={`${t.label}: open page for application ${app.id.toString()}`} className="inline-flex items-center gap-1 rounded-sm text-sm font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
              Open <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          )}
        </div>
      )}
    </li>
  );
}

function Swatch({ className }: { className: string }) {
  return <span aria-hidden className={cn("inline-block size-3 shrink-0 rounded-[3px] border", className)} />;
}

function Legend() {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] leading-[18px] text-muted-foreground">
      <li className="inline-flex items-center gap-1.5"><Swatch className="border-primary bg-primary" /> You are here</li>
      <li className="inline-flex items-center gap-1.5"><Swatch className="border-foreground bg-card" /> Next step</li>
      <li className="inline-flex items-center gap-1.5"><Swatch className="border-positive-border bg-positive-soft" /> Visited</li>
      <li className="inline-flex items-center gap-1.5"><Swatch className="border-border bg-card outline outline-1 -outline-offset-4 outline-border" /> Final state</li>
      <li>Thick indigo arrow: you can take it now</li>
    </ul>
  );
}

/* ------------------------------------------------------------- status line */

const LINK_FOCUS = "rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

function enteredText(step: HistoryStep | undefined): string | undefined {
  if (!step) return undefined;
  if (step.implied) return "Reached when chain time passed the due date";
  if (step.timestamp) return `${formatDate(step.timestamp, { time: true })} (chain time)`;
  return step.blockNumber !== undefined ? `Block ${step.blockNumber.toString()}` : undefined;
}

type StatusLineProps = {
  app: Application;
  stage: DisplayStage;
  chainId: number;
  /** the history step that entered the current stage, when the timeline is loaded */
  current: HistoryStep | undefined;
  historyState: "loading" | "error" | "ready";
  terminal: boolean;
  edgeSteps: readonly NextStep[];
};

/** One short line: where the work order is now (since when, which transaction) and what can come next, or that it is final. */
function StatusLine({ app, stage, chainId, current, historyState, terminal, edgeSteps }: StatusLineProps) {
  const entered = enteredText(current);
  const impliedByTime = !current && historyState === "ready" && stage === "Overdue";
  const enteredLine =
    entered ?? (impliedByTime ? "Reached when chain time passed the due date" : historyState === "loading" ? "Loading journey events…" : historyState === "error" ? "Journey events unavailable" : undefined);

  return (
    <div data-testid="state-machine-status" className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span data-testid="sm-focus-current" data-stage={stage} className="inline-flex h-7 items-center rounded-md bg-primary px-2.5 text-[13px] leading-[18px] font-medium text-primary-foreground">
          Now: {stage}
        </span>
        {enteredLine && (
          <span className="text-[13px] leading-[18px] text-muted-foreground">{current && !current.implied ? `Entered ${enteredLine}` : enteredLine}</span>
        )}
        {current?.txHash && <TxRef hash={current.txHash} chainId={chainId} />}
      </div>

      {terminal ? (
        <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
          <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border-[3px] border-double bg-card px-2 text-[13px] leading-[18px] font-medium">
            <Flag className="size-3.5 text-muted-foreground" aria-hidden /> Final state
          </span>
          <p data-testid="state-machine-final" className="max-w-[70ch] text-[13px] leading-6 text-muted-foreground">
            No further transitions. {TERMINAL_NOTES[app.state] ?? ""}
          </p>
        </div>
      ) : edgeSteps.length === 0 ? (
        <p className="text-[13px] leading-[18px] text-muted-foreground">Next: no wallet can change the state right now.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className="text-[13px] leading-[18px] font-medium">Next:</span>
          <ul aria-label="Next steps" className="flex min-w-0 flex-wrap items-center gap-1.5">
            {edgeSteps.map((s) => (
              <li
                key={`${s.transition.actor}-${s.transition.action}`}
                title={s.transition.guard.ok ? `You can do this: ${s.transition.label}` : s.transition.guard.reason}
                className={cn(
                  "inline-flex min-h-6 max-w-full flex-wrap items-center gap-x-1 rounded-md border bg-card px-2 text-[13px] leading-[18px]",
                  s.transition.guard.ok ? "border-primary" : "border-dashed text-muted-foreground",
                )}
              >
                <span className={cn("font-medium", s.transition.guard.ok && "text-foreground")}>{s.transition.label}</span>
                <ArrowRight className="size-3.5" aria-hidden />
                <span>{s.target}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- component */

/**
 * Live state machine of the work-order lifecycle (spec 2.2 / 6.1 / 6.6). One level, everything visible at once:
 * a status line (now, next or final), the legend, the full diagram of all 15 states and their branches, the "Next possible steps"
 * list and the "Path so far" history.
 * Everything is derived from the props the page already has (application, guard context, chain time, timeline), which refetch after
 * every transaction and on contract events, so it updates by itself; no polling or queries here.
 */
export function StateMachine({ app, ctx, now, history, className }: StateMachineProps) {
  const { chainId } = useDeployment();
  const stage: DisplayStage | undefined = now === undefined ? undefined : displayStage(app, ctx?.token?.status, now);

  const transitions = useMemo(() => (ctx ? allTransitions(app, ctx) : []), [app, ctx]);
  const steps = useMemo(() => (stage ? nextSteps(stage, transitions) : []), [stage, transitions]);
  const live = useMemo(() => liveEdges(steps), [steps]);
  const historySteps = useMemo(() => (history && !history.error && !history.isLoading ? historyFromEntries(history.entries) : []), [history]);
  const visited: Visited = useMemo(() => visitedOf(historySteps), [historySteps]);
  const historyState: "loading" | "error" | "ready" = !history || history.isLoading ? "loading" : history.error ? "error" : "ready";

  /* announce a change of stage (adjust state while rendering, React's pattern for reacting to a changed prop) */
  const [shownStage, setShownStage] = useState<DisplayStage | undefined>(stage);
  const [announcement, setAnnouncement] = useState("");
  if (stage !== shownStage) {
    setShownStage(stage);
    if (stage && shownStage) setAnnouncement(`State changed to ${stage}`);
  }

  const automatic = stage ? automaticFrom(stage) : [];
  const edgeSteps = steps.filter((s) => s.kind === "edge");
  const inPlace = steps.filter((s) => s.kind === "in-place");
  const terminal = stage ? isTerminalStage(stage) : false;

  const toneOf = (id: string): EdgeTone => (live.mine.has(id) ? "mine" : live.live.has(id) ? "live" : visited.edges.has(id) ? "visited" : "muted");
  const stepOf = (id: string) => edgeSteps.find((s) => s.edge?.id === id);
  const sortedEdges = TREE_EDGES.map((t) => ({ t, tone: toneOf(t.edge) })).sort((a, b) => EDGE_ORDER.indexOf(a.tone) - EDGE_ORDER.indexOf(b.tone));

  /* instances: a state drawn more than once (Repaid) is "current" / "visited" only where the traversed edge led into it */
  const states = boxStatesOf(stage, live, visited);
  const boxState = (b: TreeBox): BoxState => {
    const st = states.get(b.id) as ModelBoxState;
    return { ...st, sub: st.isCurrent ? "You are here" : st.isReachable ? "Next step" : st.isVisited ? "Visited" : undefined };
  };
  const stepFor = (b: TreeBox, st: BoxState): HistoryStep | undefined =>
    b.kind === "stub" || !st.isVisited ? undefined : visited.latest.get(b.stage);

  const txLinkFor = (s: HistoryStep | undefined) => (s?.txHash ? explorerTxUrl(chainId, s.txHash) : undefined);
  const hasLinks = TREE_BOXES.some((b) => b.kind !== "stub" && txLinkFor(stepFor(b, boxState(b))));
  const labelTone = (ids: readonly string[]): "mine" | "live" | "muted" =>
    ids.some((i) => live.mine.has(i)) ? "mine" : ids.some((i) => live.live.has(i)) ? "live" : "muted";

  const summary = !stage
    ? "State machine of the work-order lifecycle. Loading chain time."
    : `State machine of work order ${app.id.toString()}. Current state: ${stage}. ${
        terminal
          ? "Final state, no further transitions."
          : edgeSteps.length === 0
            ? "No state-changing steps right now."
            : `Next possible steps: ${edgeSteps.map((s) => `${s.transition.label} by ${ACTOR_SHORT[s.transition.actor]} to ${s.target}${s.transition.guard.ok ? " (you can)" : ""}`).join("; ")}.`
      }`;

  const diagram = (
    <div className="space-y-1.5">
      <p data-testid="state-machine-scroll-hint" className="text-[13px] leading-[18px] text-muted-foreground md:hidden">Scroll to see all states →</p>
      <div
        data-testid="state-machine-diagram" role="region" aria-label="State machine diagram, all states" tabIndex={0}
        className={cn("overflow-x-auto rounded-lg bg-muted/50", LINK_FOCUS)}
      >
      <svg
        viewBox={`0 0 ${VIEWBOX.w} ${VIEWBOX.h}`}
        role={hasLinks ? "group" : "img"}
        aria-label={summary}
        data-stage={stage}
        data-layout="tree"
        className="block h-auto w-full min-w-[960px]"
      >
        <defs>
          {(["mine", "live", "visited", "muted"] as const).map((t) => (
            <marker key={t} id={`${EDGE_ARROW[t]}-${app.id.toString()}`} viewBox="0 0 8 8" refX={8} refY={4} markerWidth={8} markerHeight={8} markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0 L8 4 L0 8 z" className={{ mine: "fill-primary", live: "fill-foreground", visited: "fill-positive", muted: "fill-muted-foreground/40" }[t]} />
            </marker>
          ))}
        </defs>

        {TREE_CAPTIONS.map((c) => (
          <text key={c.lines[0]} textAnchor="middle" fontSize={11} className="fill-muted-foreground" pointerEvents="none">
            {c.lines.map((l, i) => (
              <tspan key={l} x={c.at.x} y={c.at.y + i * 14} className={i === 0 ? "font-medium" : undefined}>{l}</tspan>
            ))}
          </text>
        ))}

        {sortedEdges.map(({ t, tone }) => {
          const e = EDGE_BY_ID.get(t.edge) as StateEdge;
          const actor = stepOf(t.edge)?.transition.actor ?? e.actor;
          return (
            <g key={t.edge} data-edge={t.edge} data-edge-state={tone}>
              <title>{edgeSentence(e, actor)}</title>
              <path
                d={pathOf(t.route)} fill="none" strokeWidth={EDGE_WIDTH[tone]} strokeLinecap="round" strokeLinejoin="round"
                strokeDasharray={e.kind === "action" ? undefined : "5 4"}
                markerEnd={`url(#${EDGE_ARROW[tone]}-${app.id.toString()})`}
                className={cn(EDGE_STROKE[tone], "transition-[stroke,stroke-width] duration-200 ease-out motion-reduce:transition-none")}
              />
            </g>
          );
        })}

        {TREE_BOXES.map((b) => {
          if (b.kind === "stub") {
            const t = toneOf(b.via[0]);
            const e = EDGE_BY_ID.get(b.via[0]) as StateEdge;
            return (
              <g key={b.id} data-box={b.id} data-box-state={t === "mine" || t === "live" ? "next" : t === "visited" ? "visited" : "idle"}>
                <title>{`${edgeSentence(e, stepOf(b.via[0])?.transition.actor ?? e.actor)}: back-edge, not a new state`}</title>
                <StubBox box={b} tone={t} />
              </g>
            );
          }
          const st = boxState(b);
          const step = stepFor(b, st);
          const url = txLinkFor(step);
          const name = `${b.stage}${st.isCurrent ? ", you are here" : st.isReachable ? ", next step" : st.isVisited ? ", visited" : ""}${b.terminal ? ", final state" : ""}${b.repeat ? ", same state as the other Repaid boxes" : ""}`;
          const inner = <StateBox box={b} st={st} linked={!!url} />;
          return (
            <g key={b.id} data-box={b.id} data-node={b.stage} data-node-state={st.isCurrent ? "current" : st.isReachable ? "next" : st.isVisited ? "visited" : "idle"}>
              {url && step?.txHash ? (
                <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`${b.stage}, transaction ${shortHash(step.txHash)}, opens in a new tab`} className="group cursor-pointer outline-none">
                  <title>{`${name}. Transaction ${step.txHash}`}</title>
                  {inner}
                  <rect
                    x={b.x - b.w / 2 - 3} y={b.y - b.h / 2 - 3} width={b.w + 6} height={b.h + 6} rx={12} strokeWidth={2.5}
                    className="fill-none stroke-primary opacity-0 group-focus-visible:opacity-100"
                  />
                </a>
              ) : (
                <>
                  <title>{step?.txHash ? `${name}. Transaction ${step.txHash}` : name}</title>
                  {inner}
                </>
              )}
            </g>
          );
        })}

        {/* labels last so they sit above every line */}
        {TREE_EDGES.filter((t) => t.label).map((t) => (
          <Label key={`l-${t.edge}`} label={t.label as TreeLabel} tone={labelTone(t.labelFor ?? [t.edge])} />
        ))}
      </svg>
      </div>
    </div>
  );

  const liveRegion = (
    <p role="status" aria-live="polite" className="sr-only" data-testid="state-machine-announcer">
      {announcement}
    </p>
  );

  const current = stage ? visited.latest.get(stage) : undefined;
  const showNextSection = !!stage && (!terminal || automatic.length > 0 || inPlace.length > 0);

  return (
    <div data-testid="state-machine" data-stage={stage} className={cn("@container space-y-4", className)}>
      {liveRegion}

      {stage ? (
        <StatusLine app={app} stage={stage} chainId={chainId} current={current} historyState={historyState} terminal={terminal} edgeSteps={edgeSteps} />
      ) : (
        <p className="text-[13px] leading-[18px] text-muted-foreground">Loading chain time…</p>
      )}

      <Legend />
      {diagram}

      {showNextSection && stage && (
        <section aria-labelledby={terminal ? undefined : `sm-next-${app.id.toString()}`} className="space-y-2">
          {!terminal && (
            <>
              <h3 id={`sm-next-${app.id.toString()}`} className="text-sm leading-5 font-medium">Next possible steps</h3>
              {edgeSteps.length === 0 ? (
                <p className="text-[13px] leading-[18px] text-muted-foreground">No wallet can change the state right now.</p>
              ) : (
                <ul className="divide-y border-y" data-testid="state-machine-steps">
                  {edgeSteps.map((s) => (
                    <StepRow key={`${s.transition.actor}-${s.transition.action}`} step={s} app={app} />
                  ))}
                </ul>
              )}
            </>
          )}
          {automatic.length > 0 && (
            <ul className="space-y-0.5 text-[13px] leading-[18px] text-muted-foreground">
              {automatic.map((e) => (
                <li key={e.id}>
                  Without a wallet action: {e.kind === "time" ? "becomes" : "moves to"} <span className="font-medium text-foreground">{e.to}</span>{" "}
                  {e.kind === "time" ? "once chain time reaches the due date." : "when the token is settled outside the app (then anyone can reconcile it)."}
                </li>
              ))}
            </ul>
          )}
          {inPlace.length > 0 && (
            <div className="space-y-1 pt-1">
              <h3 className="text-xs leading-4 font-medium text-muted-foreground">
                {terminal ? "Still possible" : "Also possible here"} (the stage stays {stage})
              </h3>
              <ul className="divide-y border-y">
                {inPlace.map((s) => (
                  <StepRow key={`${s.transition.actor}-${s.transition.action}`} step={s} app={app} />
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <section aria-labelledby={`sm-path-${app.id.toString()}`} className="space-y-2">
        <h3 id={`sm-path-${app.id.toString()}`} className="text-sm leading-5 font-medium">Path so far</h3>
        {!history || history.isLoading ? (
          <p className="text-[13px] leading-[18px] text-muted-foreground">Loading journey events…</p>
        ) : history.error ? (
          <p className="text-[13px] leading-[18px] text-negative" role="alert">Could not load events: {history.error.message.split("\n")[0]}</p>
        ) : historySteps.length === 0 ? (
          <p className="text-[13px] leading-[18px] text-muted-foreground">No state changes recorded yet.</p>
        ) : (
          <ol className="divide-y border-y" data-testid="state-machine-path">
            {historySteps.map((h, i) => (
              <li key={h.key} data-stage={h.stage} className="grid gap-x-4 gap-y-1 py-2.5 text-[13px] leading-[18px] sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-center">
                <span className="text-sm font-medium">
                  {h.stage}
                  {i === historySteps.length - 1 && stage === h.stage && <span className="ml-1.5 font-normal text-muted-foreground">(now)</span>}
                </span>
                <span className="min-w-0 text-muted-foreground">
                  {h.implied ? (
                    "Reached when chain time passed the due date (no transaction)"
                  ) : (
                    <>
                      {h.actorPersona ?? shortAddr(h.actor)}
                      {h.actorPersona && h.actor && <span className="font-mono"> ({shortAddr(h.actor)})</span>}
                      {" · "}
                      {h.timestamp ? `${formatDate(h.timestamp, { time: true })} (chain time)` : `block ${h.blockNumber?.toString() ?? "?"}`}
                    </>
                  )}
                </span>
                <span className="sm:justify-self-end">{h.txHash ? <TxRef hash={h.txHash} chainId={chainId} /> : null}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
