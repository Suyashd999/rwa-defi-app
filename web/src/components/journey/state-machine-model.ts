/**
 * Pure model of the work-order lifecycle as a state machine over DisplayStage (ONBOARDING-SPEC 2.2, 6.1, 6.6;
 * the "How the journey works" legend). No React, no I/O, no chain reads.
 *
 * Only transitions documented in the spec / legend are encoded. Three kinds of edge exist:
 *  - "action": a contract call a role performs (ActionId), e.g. claim, approve, enterGrace;
 *  - "time":   chain time passing (Tokenized -> Overdue once now >= dueDate);
 *  - "external": a change made outside the app (token settled out of band, awaiting Reconcile).
 * Actions that never change the display stage (confirm, dispute, list, buy, borrow, rerate, redeem) are "in-place";
 * issuer-level actions (applyAsIssuer, approveIssuer ...) are outside the work-order lifecycle; `submit` creates it.
 */
import type { DisplayStage } from "@/lib/onboarding";
import type { ActionId, Transition } from "@/lib/onboarding-guards";

export type Actor = Transition["actor"];
export type Point = { x: number; y: number };

export const ACTOR_SHORT: Record<Actor, string> = {
  issuer: "issuer", debtor: "debtor", validator: "validator", admin: "admin", operator: "operator", riskAdmin: "risk admin", anyone: "anyone",
};

export type StateNode = { stage: DisplayStage; terminal: boolean };

export type EdgeKind = "action" | "time" | "external";
export type StateEdge = {
  id: string;
  from: DisplayStage;
  to: DisplayStage;
  kind: EdgeKind;
  /** present when kind === "action" */
  action?: ActionId;
  /** who performs it (static, from the spec); the live Transition's own actor wins at render time */
  actor?: Actor;
  /** short text for the diagram label */
  label: string;
};

const TERMINAL_STAGES: readonly DisplayStage[] = ["Repaid", "Rejected", "Withdrawn", "Cancelled", "Expired", "Written off"];
const STAGE_ORDER: readonly DisplayStage[] = [
  "Submitted", "In review", "Changes requested", "Approved", "Tokenized", "Overdue", "Grace", "Defaulted", "Written off",
  "Settled (reconcile)", "Repaid", "Rejected", "Withdrawn", "Cancelled", "Expired",
];

/** Every stage once (the semantic nodes; the tree below may draw some of them more than once). */
export const NODES: readonly StateNode[] = STAGE_ORDER.map((stage) => ({ stage, terminal: TERMINAL_STAGES.includes(stage) }));

export const NODE_BY_STAGE: Readonly<Record<DisplayStage, StateNode>> = Object.fromEntries(NODES.map((n) => [n.stage, n])) as Record<DisplayStage, StateNode>;

export const isTerminalStage = (stage: DisplayStage): boolean => NODE_BY_STAGE[stage].terminal;

/* ----------------------------------------------------------------- edges */

type EdgeInit = { from: DisplayStage; to: DisplayStage; kind?: EdgeKind; action?: ActionId; actor?: Actor; label: string };

const edge = (e: EdgeInit): StateEdge => ({
  id: `${e.from}>${e.to}:${e.action ?? e.kind ?? "action"}`,
  kind: e.kind ?? "action",
  from: e.from, to: e.to, action: e.action, actor: e.actor, label: e.label,
});

export const EDGES: readonly StateEdge[] = [
  /* happy path */
  edge({ from: "Submitted", to: "In review", action: "claim", actor: "validator", label: "Claim review" }),
  edge({ from: "In review", to: "Approved", action: "approve", actor: "validator", label: "Approve" }),
  edge({ from: "Approved", to: "Tokenized", action: "tokenize", actor: "issuer", label: "Tokenize" }),
  edge({ from: "Tokenized", to: "Repaid", action: "pay", actor: "debtor", label: "Pays" }),

  /* review loop: changes requested, resubmit, release */
  edge({ from: "In review", to: "Changes requested", action: "requestChanges", actor: "validator", label: "Request changes" }),
  edge({ from: "Changes requested", to: "Submitted", action: "resubmit", actor: "issuer", label: "Resubmit" }),
  edge({ from: "In review", to: "Submitted", action: "release", actor: "validator", label: "Release claim" }),

  /* open-application outcomes (withdraw is not possible once approved) */
  edge({ from: "Submitted", to: "Withdrawn", action: "withdraw", actor: "issuer", label: "Withdraw" }),
  edge({ from: "In review", to: "Withdrawn", action: "withdraw", actor: "issuer", label: "Withdraw" }),
  edge({ from: "Changes requested", to: "Withdrawn", action: "withdraw", actor: "issuer", label: "Withdraw" }),
  edge({ from: "Submitted", to: "Cancelled", action: "cancel", actor: "admin", label: "Cancel" }),
  edge({ from: "In review", to: "Cancelled", action: "cancel", actor: "admin", label: "Cancel" }),
  edge({ from: "Changes requested", to: "Cancelled", action: "cancel", actor: "admin", label: "Cancel" }),
  edge({ from: "Approved", to: "Cancelled", action: "cancel", actor: "admin", label: "Cancel" }),
  edge({ from: "Submitted", to: "Expired", action: "expire", actor: "anyone", label: "Expire" }),
  edge({ from: "In review", to: "Expired", action: "expire", actor: "anyone", label: "Expire" }),
  edge({ from: "Changes requested", to: "Expired", action: "expire", actor: "anyone", label: "Expire" }),
  edge({ from: "Approved", to: "Expired", action: "expire", actor: "anyone", label: "Expire" }),
  edge({ from: "In review", to: "Rejected", action: "reject", actor: "validator", label: "Reject" }),

  /* servicing: due date, grace, cure, default, write-off */
  edge({ from: "Tokenized", to: "Overdue", kind: "time", label: "Due date passes (automatic)" }),
  edge({ from: "Overdue", to: "Grace", action: "enterGrace", actor: "operator", label: "Enter grace" }),
  edge({ from: "Grace", to: "Overdue", action: "cure", actor: "operator", label: "Cure" }),
  edge({ from: "Grace", to: "Defaulted", action: "markDefaulted", actor: "operator", label: "Mark defaulted" }),
  edge({ from: "Defaulted", to: "Written off", action: "writeOff", actor: "admin", label: "Write off" }),

  /* payment from the servicing stages (cures a grace period) */
  edge({ from: "Overdue", to: "Repaid", action: "pay", actor: "debtor", label: "Pays" }),
  edge({ from: "Grace", to: "Repaid", action: "pay", actor: "debtor", label: "Pays (cures)" }),

  /* settled outside the app, then reconciled */
  edge({ from: "Overdue", to: "Settled (reconcile)", kind: "external", label: "Settled outside the app" }),
  edge({ from: "Settled (reconcile)", to: "Repaid", action: "reconcile", actor: "anyone", label: "Reconcile" }),
];

export const EDGE_BY_ID: ReadonlyMap<string, StateEdge> = new Map(EDGES.map((e) => [e.id, e]));

export const edgesFrom = (stage: DisplayStage): StateEdge[] => EDGES.filter((e) => e.from === stage);
export const edgesInto = (stage: DisplayStage): StateEdge[] => EDGES.filter((e) => e.to === stage);

/* ------------------------------------------------------------------ tree layout */

/**
 * The state machine drawn as a top-down decision tree. Geometry lives here (pure data, unit-tested for overlaps and crossings);
 * the semantic graph above stays the single source of truth for what can happen.
 *
 *  - Main trunk down the centre: Submitted > In review > Approved > Tokenized > Overdue > Grace > Defaulted > Written off.
 *  - Side outcomes fan out left / right of the level where they become possible (Changes requested, Rejected off In review).
 *  - Withdrawn / Cancelled / Expired are reachable from every open stage: ONE bracket (a vertical bus right of the trunk, fed by a
 *    short tick from each open stage) leads to a single leaf each, instead of long crossing arrows.
 *  - Repaid is reachable from Tokenized, Overdue, Grace and Settled (reconcile): one small leaf per parent, all marked "same state".
 *  - Back-edges (Resubmit, Release claim, Cure) end in a short stub "back to <stage>" next to the node they leave, never a loop.
 * Every semantic edge appears exactly once in TREE_EDGES, so highlighting by edge id is exact even where a state is drawn twice.
 */
export const VIEWBOX = { w: 1140, h: 810 } as const;
export const BOX_W = 128;
export const BOX_H = 40;
export const STUB_W = 190;
export const STUB_H = 36;
export const LABEL_H = 18;

export type TreeBox = {
  id: string;
  stage: DisplayStage;
  /** node: the state's own box; leaf: an end state drawn as a leaf; stub: a "back to <stage>" pointer (not a state of its own) */
  kind: "node" | "leaf" | "stub";
  /** centre */
  x: number;
  y: number;
  w: number;
  h: number;
  terminal: boolean;
  /** drawn more than once in the tree ("same state") */
  repeat: boolean;
  /** semantic edge ids that lead into this box */
  via: string[];
  /** stub only: the action that takes the back-edge */
  stubAction?: string;
};

export type TreeLabel = { text: string; at: Point; w: number };
export type TreeEdge = {
  /** semantic edge id */
  edge: string;
  fromBox: string;
  toBox: string;
  /** orthogonal polyline from the source box border to the target box border (arrowhead) */
  route: Point[];
  /** the label is drawn once per group: `labelFor` lists every semantic edge it speaks for (defaults to `edge`) */
  label?: TreeLabel;
  labelFor?: string[];
};
export type TreeCaption = { lines: string[]; at: Point };

export const labelWidth = (text: string): number => Math.ceil(text.length * 6.3 + 14);
export const labelText = (e: StateEdge): string => (e.kind === "action" && e.actor ? `${e.label} · ${ACTOR_SHORT[e.actor]}` : e.label);

const X0 = 470; // trunk
const Y = { S: 40, IR: 140, A: 280, T: 380, O: 480, G: 580, D: 680, W: 780 } as const;
const SPINE_X = 840; // vertical bus of the open-stage bracket
const LEAF_X = 1054;
const LEFT_X = 182;

type BoxInit = Omit<TreeBox, "w" | "h" | "terminal" | "via" | "repeat"> & { w?: number; h?: number; repeat?: boolean; via?: string[] };
const box = (b: BoxInit): TreeBox => ({
  w: b.kind === "stub" ? STUB_W : BOX_W,
  h: b.kind === "stub" ? STUB_H : BOX_H,
  terminal: b.kind !== "stub" && isTerminalStage(b.stage),
  repeat: false,
  via: [],
  ...b,
});

const eid = (from: DisplayStage, to: DisplayStage, key: string) => `${from}>${to}:${key}`;

const REPAID_FROM = { Tokenized: "Repaid@Tokenized", Overdue: "Repaid@Overdue", Grace: "Repaid@Grace", reconcile: "Repaid@Reconcile" } as const;

export const TREE_BOXES: readonly TreeBox[] = [
  box({ id: "Submitted", stage: "Submitted", kind: "node", x: X0, y: Y.S }),
  box({ id: "In review", stage: "In review", kind: "node", x: X0, y: Y.IR, via: [eid("Submitted", "In review", "claim")] }),
  box({ id: "Approved", stage: "Approved", kind: "node", x: X0, y: Y.A, via: [eid("In review", "Approved", "approve")] }),
  box({ id: "Tokenized", stage: "Tokenized", kind: "node", x: X0, y: Y.T, via: [eid("Approved", "Tokenized", "tokenize")] }),
  box({ id: "Overdue", stage: "Overdue", kind: "node", x: X0, y: Y.O, via: [eid("Tokenized", "Overdue", "time")] }),
  box({ id: "Grace", stage: "Grace", kind: "node", x: X0, y: Y.G, via: [eid("Overdue", "Grace", "enterGrace")] }),
  box({ id: "Defaulted", stage: "Defaulted", kind: "node", x: X0, y: Y.D, via: [eid("Grace", "Defaulted", "markDefaulted")] }),
  box({ id: "Written off", stage: "Written off", kind: "node", x: X0, y: Y.W, via: [eid("Defaulted", "Written off", "writeOff")] }),

  box({ id: "Changes requested", stage: "Changes requested", kind: "node", x: 700, y: 205, via: [eid("In review", "Changes requested", "requestChanges")] }),
  box({ id: "Rejected", stage: "Rejected", kind: "leaf", x: LEFT_X, y: 150, via: [eid("In review", "Rejected", "reject")] }),
  box({
    id: "Withdrawn", stage: "Withdrawn", kind: "leaf", x: LEAF_X, y: 85,
    via: [eid("Submitted", "Withdrawn", "withdraw"), eid("In review", "Withdrawn", "withdraw"), eid("Changes requested", "Withdrawn", "withdraw")],
  }),
  box({
    id: "Cancelled", stage: "Cancelled", kind: "leaf", x: LEAF_X, y: 165,
    via: (["Submitted", "In review", "Changes requested", "Approved"] as const).map((f) => eid(f, "Cancelled", "cancel")),
  }),
  box({
    id: "Expired", stage: "Expired", kind: "leaf", x: LEAF_X, y: 255,
    via: (["Submitted", "In review", "Changes requested", "Approved"] as const).map((f) => eid(f, "Expired", "expire")),
  }),

  box({ id: "Settled (reconcile)", stage: "Settled (reconcile)", kind: "node", x: 770, y: Y.O, via: [eid("Overdue", "Settled (reconcile)", "external")] }),
  box({ id: REPAID_FROM.Tokenized, stage: "Repaid", kind: "leaf", x: LEFT_X, y: Y.T, repeat: true, via: [eid("Tokenized", "Repaid", "pay")] }),
  box({ id: REPAID_FROM.Overdue, stage: "Repaid", kind: "leaf", x: LEFT_X, y: Y.O, repeat: true, via: [eid("Overdue", "Repaid", "pay")] }),
  box({ id: REPAID_FROM.Grace, stage: "Repaid", kind: "leaf", x: LEFT_X, y: Y.G, repeat: true, via: [eid("Grace", "Repaid", "pay")] }),
  box({ id: REPAID_FROM.reconcile, stage: "Repaid", kind: "leaf", x: LEAF_X, y: Y.O, repeat: true, via: [eid("Settled (reconcile)", "Repaid", "reconcile")] }),

  box({ id: "stub:release", stage: "Submitted", kind: "stub", x: 271, y: 92, stubAction: "Release claim · validator", via: [eid("In review", "Submitted", "release")] }),
  box({ id: "stub:resubmit", stage: "Submitted", kind: "stub", x: 700, y: 262, stubAction: "Resubmit · issuer", via: [eid("Changes requested", "Submitted", "resubmit")] }),
  box({ id: "stub:cure", stage: "Overdue", kind: "stub", x: 710, y: Y.G, stubAction: "Cure · operator", via: [eid("Grace", "Overdue", "cure")] }),
];

export const TREE_BOX_BY_ID: ReadonlyMap<string, TreeBox> = new Map(TREE_BOXES.map((b) => [b.id, b]));

const B = (id: string): TreeBox => {
  const b = TREE_BOX_BY_ID.get(id);
  if (!b) throw new Error(`unknown tree box ${id}`);
  return b;
};
const rightOf = (id: string, dy = 0): Point => ({ x: B(id).x + B(id).w / 2, y: B(id).y + dy });
const leftOf = (id: string, dy = 0): Point => ({ x: B(id).x - B(id).w / 2, y: B(id).y + dy });
const topOf = (id: string, dx = 0): Point => ({ x: B(id).x + dx, y: B(id).y - B(id).h / 2 });
const bottomOf = (id: string, dx = 0): Point => ({ x: B(id).x + dx, y: B(id).y + B(id).h / 2 });

const eFor = (from: DisplayStage, to: DisplayStage, key: string): StateEdge => {
  const e = EDGE_BY_ID.get(eid(from, to, key));
  if (!e) throw new Error(`unknown edge ${eid(from, to, key)}`);
  return e;
};
const label = (e: StateEdge, at: Point): TreeLabel => ({ text: labelText(e), at, w: labelWidth(labelText(e)) });

/** Trunk edge straight down; the label sits to the right of the line, in the gap between the two boxes. */
const trunk = (from: DisplayStage, to: DisplayStage, key: string): TreeEdge => {
  const e = eFor(from, to, key);
  const a = bottomOf(from);
  const b = topOf(to);
  const w = labelWidth(labelText(e));
  return { edge: e.id, fromBox: from, toBox: to, route: [a, b], label: { text: labelText(e), at: { x: X0 + 10 + w / 2, y: (a.y + b.y) / 2 }, w } };
};

/** Horizontal edge to a leaf on the same row; the label sits above (or below) the line, centred between the boxes. */
const sideways = (from: DisplayStage, key: string, toBox: string, to: DisplayStage, below = false): TreeEdge => {
  const e = eFor(from, to, key);
  const toLeft = B(toBox).x < B(from).x;
  const a = toLeft ? leftOf(from, B(toBox).y - B(from).y) : rightOf(from, B(toBox).y - B(from).y);
  const b = toLeft ? rightOf(toBox) : leftOf(toBox);
  return { edge: e.id, fromBox: from, toBox, route: [a, b], label: label(e, { x: (a.x + b.x) / 2, y: a.y + (below ? 15 : -15) }) };
};

/** Open-stage bracket: a tick from the source's right side to the shared vertical bus, then across into the leaf. */
const TICK_Y: Partial<Record<DisplayStage, number>> = { Submitted: 40, "In review": 130, "Changes requested": 205, Approved: 292 };
const bracket = (from: DisplayStage, action: "withdraw" | "cancel" | "expire", to: "Withdrawn" | "Cancelled" | "Expired"): TreeEdge => {
  const e = eFor(from, to, action);
  const y = TICK_Y[from] as number;
  const start = { x: rightOf(from).x, y };
  const end = leftOf(to);
  return { edge: e.id, fromBox: from, toBox: to, route: [start, { x: SPINE_X, y }, { x: SPINE_X, y: end.y }, end] };
};

const bracketLabel = (action: "withdraw" | "cancel" | "expire", to: "Withdrawn" | "Cancelled" | "Expired", froms: readonly DisplayStage[]): TreeLabel => {
  const e = eFor(froms[0], to, action);
  const end = leftOf(to);
  return label(e, { x: (SPINE_X + end.x) / 2, y: end.y - 15 });
};

const withLabel = (t: TreeEdge, lbl: TreeLabel, edges: string[]): TreeEdge => ({ ...t, label: lbl, labelFor: edges });

const OPEN_FOR = {
  withdraw: ["Submitted", "In review", "Changes requested"],
  cancel: ["Submitted", "In review", "Changes requested", "Approved"],
  expire: ["Submitted", "In review", "Changes requested", "Approved"],
} as const satisfies Record<"withdraw" | "cancel" | "expire", readonly DisplayStage[]>;
const OPEN_TO = { withdraw: "Withdrawn", cancel: "Cancelled", expire: "Expired" } as const;

const bracketEdges = (): TreeEdge[] =>
  (["withdraw", "cancel", "expire"] as const).flatMap((action) => {
    const to = OPEN_TO[action];
    const froms = OPEN_FOR[action];
    const ids = froms.map((f) => eid(f, to, action));
    return froms.map((f, i) => {
      const t = bracket(f, action, to);
      return i === 0 ? withLabel(t, bracketLabel(action, to, froms), ids) : t;
    });
  });

/** Edge from a node's side to a stub/leaf placed beside it, with its own two-bend route (no label for stubs: the stub says it). */
const elbow = (from: DisplayStage, to: DisplayStage, key: string, fromBox: string, toBox: string, route: Point[], lbl?: TreeLabel): TreeEdge => {
  const e = eFor(from, to, key);
  return { edge: e.id, fromBox, toBox, route, label: lbl };
};

export const TREE_EDGES: readonly TreeEdge[] = [
  /* trunk */
  trunk("Submitted", "In review", "claim"),
  trunk("In review", "Approved", "approve"),
  trunk("Approved", "Tokenized", "tokenize"),
  trunk("Tokenized", "Overdue", "time"),
  trunk("Overdue", "Grace", "enterGrace"),
  trunk("Grace", "Defaulted", "markDefaulted"),
  trunk("Defaulted", "Written off", "writeOff"),

  /* In review: changes requested (right), reject (left leaf), release (left stub) */
  elbow(
    "In review", "Changes requested", "requestChanges", "In review", "Changes requested",
    [rightOf("In review", 10), { x: 700, y: 150 }, topOf("Changes requested")],
    label(eFor("In review", "Changes requested", "requestChanges"), { x: 598, y: 172 }),
  ),
  sideways("In review", "reject", "Rejected", "Rejected", true),
  elbow("In review", "Submitted", "release", "In review", "stub:release", [leftOf("In review", -10), { x: 386, y: 130 }, { x: 386, y: 92 }, rightOf("stub:release")]),
  elbow("Changes requested", "Submitted", "resubmit", "Changes requested", "stub:resubmit", [bottomOf("Changes requested"), topOf("stub:resubmit")]),

  /* open-stage bracket */
  ...bracketEdges(),

  /* servicing */
  sideways("Tokenized", "pay", REPAID_FROM.Tokenized, "Repaid"),
  sideways("Overdue", "pay", REPAID_FROM.Overdue, "Repaid"),
  sideways("Grace", "pay", REPAID_FROM.Grace, "Repaid"),
  elbow("Grace", "Overdue", "cure", "Grace", "stub:cure", [rightOf("Grace"), leftOf("stub:cure")]),
  sideways("Overdue", "external", "Settled (reconcile)", "Settled (reconcile)"),
  sideways("Settled (reconcile)", "reconcile", REPAID_FROM.reconcile, "Repaid"),
];

export const TREE_CAPTIONS: readonly TreeCaption[] = [
  { lines: ["From any open stage", "Withdraw: not once approved"], at: { x: LEAF_X, y: 28 } },
];

/* --------------------------------------------------------- action classes */

export type ActionClass =
  /** moves the display stage along an edge of this model */
  | "edge"
  /** valid in the lifecycle but never changes the display stage (debtor response, market, vault, risk, redeem) */
  | "in-place"
  /** creates the application (Submitted) */
  | "entry"
  /** issuer-level, outside the work-order lifecycle */
  | "issuer-level";

/** Exhaustive over ActionId: adding an action to onboarding-guards fails to compile until it is classified here. */
export const ACTION_CLASS: Record<ActionId, ActionClass> = {
  applyAsIssuer: "issuer-level", approveIssuer: "issuer-level", rejectIssuer: "issuer-level",
  suspendIssuer: "issuer-level", reinstateIssuer: "issuer-level",
  submit: "entry",
  confirm: "in-place", dispute: "in-place", list: "in-place", buy: "in-place", borrow: "in-place", rerate: "in-place", redeem: "in-place",
  resubmit: "edge", withdraw: "edge", tokenize: "edge", pay: "edge", reconcile: "edge", claim: "edge", release: "edge",
  requestChanges: "edge", approve: "edge", reject: "edge", cancel: "edge", expire: "edge", writeOff: "edge",
  enterGrace: "edge", cure: "edge", markDefaulted: "edge",
};

/** Stage the application enters on `submit` (there is no previous stage). */
export const ENTRY_STAGE: DisplayStage = "Submitted";

/** Text shown for in-place actions: they keep the application in the same stage. */
export const IN_PLACE_NOTE = "Does not change the stage";

/* ------------------------------------------------------------ live mapping */

export type NextStep = {
  transition: Transition;
  /** "edge": moves to `target`; "in-place": stays in the current stage */
  kind: "edge" | "in-place";
  edge?: StateEdge;
  target: DisplayStage;
};

/**
 * Maps the live transitions (allTransitions: every action the current AppState lists, with the connected wallet's guard)
 * to this model for the current display stage. allTransitions is keyed by AppState, so in the Tokenized state it also lists
 * actions that only apply to another servicing stage (e.g. Cure while Overdue); those have no edge from `stage` and are dropped
 * here: they cannot happen now. Wallet-actionable steps come first, then model order.
 */
export function nextSteps(stage: DisplayStage, transitions: readonly Transition[]): NextStep[] {
  const out: NextStep[] = [];
  for (const t of transitions) {
    const cls = ACTION_CLASS[t.action];
    if (cls === "in-place") {
      out.push({ transition: t, kind: "in-place", target: stage });
    } else if (cls === "edge") {
      const edge = edgesFrom(stage).find((e) => e.action === t.action);
      if (edge) out.push({ transition: t, kind: "edge", edge, target: edge.to });
    }
  }
  const rank = (s: NextStep) => (s.kind === "edge" ? 0 : 1) * 2 + (s.transition.guard.ok ? 0 : 1);
  return out.map((s, i) => ({ s, i })).sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i).map((x) => x.s);
}

export type LiveEdges = {
  /** edges that exist right now, whoever may take them */
  live: ReadonlySet<string>;
  /** subset the connected wallet can take now */
  mine: ReadonlySet<string>;
  /** targets of the live edges */
  reachable: ReadonlySet<DisplayStage>;
};

export function liveEdges(steps: readonly NextStep[]): LiveEdges {
  const live = new Set<string>();
  const mine = new Set<string>();
  const reachable = new Set<DisplayStage>();
  for (const s of steps) {
    if (s.kind !== "edge" || !s.edge) continue;
    live.add(s.edge.id);
    reachable.add(s.edge.to);
    if (s.transition.guard.ok) mine.add(s.edge.id);
  }
  return { live, mine, reachable };
}

/** Automatic / out-of-band edges leaving `stage` (no wallet action: time passing, settlement outside the app). */
export const automaticFrom = (stage: DisplayStage): StateEdge[] => edgesFrom(stage).filter((e) => e.kind !== "action");

/* ------------------------------------------------------------ history */

/** Structural subset of the timeline entry (hooks/use-onboarding-events TimelineEntry is assignable). */
export type HistorySource = {
  key: string; kind: string; label: string; actor: string; actorPersona?: string;
  blockNumber: bigint; txHash: string; timestamp?: bigint;
};

export type HistoryStep = {
  key: string;
  stage: DisplayStage;
  /** the edge's action, when the event is an ActionId transition */
  action?: ActionId;
  /** true for a stage entered by time passing; there is no transaction */
  implied: boolean;
  actor?: string;
  actorPersona?: string;
  txHash?: string;
  blockNumber?: bigint;
  timestamp?: bigint;
};

/**
 * Event -> stage it produced. Token StatusChanged entries carry their meaning in the label written by describeEvent
 * (use-onboarding-events), the same convention application-timeline.tsx already relies on.
 */
export function stageOfEvent(e: Pick<HistorySource, "kind" | "label">): { stage: DisplayStage; action?: ActionId } | undefined {
  switch (e.kind) {
    case "ApplicationSubmitted": return { stage: "Submitted", action: "submit" };
    case "ApplicationResubmitted": return { stage: "Submitted", action: "resubmit" };
    case "ReviewReleased": return { stage: "Submitted", action: "release" };
    case "ReviewClaimed": return { stage: "In review", action: "claim" };
    case "ChangesRequested": return { stage: "Changes requested", action: "requestChanges" };
    case "ApplicationApproved": return { stage: "Approved", action: "approve" };
    case "ApplicationRejected": return { stage: "Rejected", action: "reject" };
    case "ApplicationWithdrawn": return { stage: "Withdrawn", action: "withdraw" };
    case "ApplicationCancelled": return { stage: "Cancelled", action: "cancel" };
    case "ApplicationExpired": return { stage: "Expired", action: "expire" };
    case "ApplicationTokenized": return { stage: "Tokenized", action: "tokenize" };
    case "OrderPaid": return { stage: "Repaid", action: "pay" };
    case "OrderSettledExternally": return { stage: "Repaid", action: "reconcile" };
    case "ApplicationWrittenOff": return { stage: "Written off", action: "writeOff" };
    case "StatusChanged":
      if (e.label.startsWith("Entered grace")) return { stage: "Grace", action: "enterGrace" };
      if (e.label.startsWith("Cured")) return { stage: "Overdue", action: "cure" };
      if (e.label === "Defaulted") return { stage: "Defaulted", action: "markDefaulted" };
      if (e.label === "Settled") return { stage: "Settled (reconcile)" };
      return undefined;
    default:
      return undefined;
  }
}

/** Steps that can only happen once the due date passed (enterGrace, payOrder: "not due yet"; markSettled needs maturity). */
const NEEDS_OVERDUE: readonly DisplayStage[] = ["Grace", "Repaid", "Settled (reconcile)"];

/**
 * Chronological stage history of one application from its timeline entries (already in chain order).
 * - Events that do not change the stage (debtor confirm/dispute, listings, loans ...) are skipped.
 * - A token StatusChanged in the same transaction as OrderPaid is the payment's own side effect (cure, settle): skipped.
 * - "Overdue" has no event. It is inserted (implied, no tx) only when the next stage cannot be reached before the due date
 *   (Grace, Repaid by payOrder, out-of-band settlement) and the previous stage is Tokenized. Never guessed otherwise.
 */
export function historyFromEntries(entries: readonly HistorySource[]): HistoryStep[] {
  const paidTx = new Set(entries.filter((e) => e.kind === "OrderPaid").map((e) => e.txHash));
  const out: HistoryStep[] = [];
  for (const e of entries) {
    if (e.kind === "StatusChanged" && paidTx.has(e.txHash)) continue;
    const m = stageOfEvent(e);
    if (!m) continue;
    const prev = out[out.length - 1];
    const viaPay = m.action === "pay";
    const overdueFirst = prev?.stage === "Tokenized" && (NEEDS_OVERDUE.includes(m.stage) && (m.stage !== "Repaid" || viaPay));
    if (overdueFirst) out.push({ key: `${e.key}-overdue`, stage: "Overdue", implied: true, timestamp: undefined });
    out.push({
      key: e.key, stage: m.stage, action: m.action, implied: false, actor: e.actor, actorPersona: e.actorPersona,
      txHash: e.txHash, blockNumber: e.blockNumber, timestamp: e.timestamp,
    });
  }
  return out;
}

export type Visited = {
  stages: ReadonlySet<DisplayStage>;
  edges: ReadonlySet<string>;
  /** latest step per stage (the one a node links to) */
  latest: ReadonlyMap<DisplayStage, HistoryStep>;
};

/** Visited nodes and the edges travelled between consecutive history steps. */
export function visitedOf(history: readonly HistoryStep[]): Visited {
  const stages = new Set<DisplayStage>();
  const edges = new Set<string>();
  const latest = new Map<DisplayStage, HistoryStep>();
  history.forEach((h, i) => {
    stages.add(h.stage);
    latest.set(h.stage, h);
    const prev = history[i - 1];
    if (!prev) return;
    const edge = edgesFrom(prev.stage).find((e) =>
      e.to === h.stage && (h.implied ? e.kind === "time" : h.action ? e.action === h.action : e.kind === "external"),
    );
    if (edge) edges.add(edge.id);
  });
  return { stages, edges, latest };
}

/* ------------------------------------------------------------ focused view */

/** How many earlier stages the focused view shows before folding the rest into "+N earlier". */
export const FOCUS_PREVIOUS = 2;

export type FocusedBranch = {
  /** stable key: actor + action */
  key: string;
  step: NextStep;
  target: DisplayStage;
  /** the wallet-facing action name (Transition.label) */
  label: string;
  actor: Actor;
  /** the connected wallet can take it now */
  mine: boolean;
  /** why the wallet cannot (guard reason); undefined when `mine` */
  reason: string | undefined;
  href: string;
  action: ActionId;
};

export type FocusedModel = {
  stage: DisplayStage;
  terminal: boolean;
  /** the last visited stages before the current one, oldest first (at most FOCUS_PREVIOUS) */
  previous: HistoryStep[];
  /** visited steps folded into the "+N earlier" chip */
  earlier: number;
  current: {
    stage: DisplayStage;
    /** the history step that entered the current stage; undefined when none is recorded (e.g. Overdue is reached by time) */
    step: HistoryStep | undefined;
  };
  /** the branches to show (at most `maxBranches`) */
  branches: FocusedBranch[];
  /** branches left out because of `maxBranches` */
  hiddenBranches: number;
};

/**
 * Pure model of the focused view: where the work order is, the last stage(s) it came from, and what can happen next.
 * `history` is the chronological stage history (historyFromEntries), `steps` the live mapping (nextSteps). Only stage-changing
 * steps become branches (in-place actions keep the stage and live in the detailed list); a terminal stage has none.
 */
export function focusedModel(
  stage: DisplayStage,
  history: readonly HistoryStep[],
  steps: readonly NextStep[],
  opts: { previous?: number; maxBranches?: number } = {},
): FocusedModel {
  const keep = Math.max(0, opts.previous ?? FOCUS_PREVIOUS);
  const last = history[history.length - 1];
  const entered = last && last.stage === stage ? last : undefined;
  const prior = entered ? history.slice(0, -1) : history;
  const previous = keep === 0 ? [] : prior.slice(-keep);

  const terminal = isTerminalStage(stage);
  const all: FocusedBranch[] = terminal
    ? []
    : steps
        .filter((s) => s.kind === "edge")
        .map((s) => ({
          key: `${s.transition.actor}-${s.transition.action}`,
          step: s,
          target: s.target,
          label: s.transition.label,
          actor: s.transition.actor,
          mine: s.transition.guard.ok,
          reason: s.transition.guard.ok ? undefined : s.transition.guard.reason,
          href: s.transition.href,
          action: s.transition.action,
        }));
  const max = opts.maxBranches === undefined ? all.length : Math.max(0, opts.maxBranches);
  return {
    stage,
    terminal,
    previous,
    earlier: prior.length - previous.length,
    current: { stage, step: entered },
    branches: all.slice(0, max),
    hiddenBranches: all.length - Math.min(all.length, max),
  };
}

/* ------------------------------------------------------------ per-instance state */

export type BoxState = { isCurrent: boolean; isReachable: boolean; isVisited: boolean };

/**
 * State of every tree box for the current stage, live edges and travelled path. Boxes are instances: a stage drawn more than once
 * (Repaid) is visited only where the traversed edge led into that very box, and "current" there too. With no traversed edge known
 * (history not loaded) every instance of the current stage is current: they are the same state. Stubs are pointers, never current;
 * they are "visited" only when their own back-edge was taken.
 */
export function boxStates(stage: DisplayStage | undefined, live: LiveEdges, visited: Visited): Map<string, BoxState> {
  const traversed = (b: TreeBox) => b.via.some((v) => visited.edges.has(v));
  const current = new Set<string>();
  if (stage) {
    const instances = TREE_BOXES.filter((b) => b.stage === stage && b.kind !== "stub");
    const taken = instances.filter((b) => b.repeat && traversed(b));
    for (const b of taken.length > 0 ? taken : instances) current.add(b.id);
  }
  return new Map(
    TREE_BOXES.map((b) => [
      b.id,
      {
        isCurrent: current.has(b.id),
        isReachable: b.via.some((v) => live.live.has(v)),
        isVisited: b.repeat || b.kind === "stub" ? traversed(b) : visited.stages.has(b.stage),
      },
    ]),
  );
}
