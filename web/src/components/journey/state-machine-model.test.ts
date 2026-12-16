import { describe, expect, it } from "vitest";
import type { Address } from "viem";

import { FX_DEBTOR, FX_ISSUER, makeApp } from "@/lib/onboarding.fixtures";
import {
  APP_STATES,
  displayStage,
  type Application,
  type DisplayStage,
  type IssuerProfile,
  type OnboardingConfig,
} from "@/lib/onboarding";
import { allTransitions, guards, type ActionId, type GuardCtx, type TokenState } from "@/lib/onboarding-guards";

import {
  ACTION_CLASS,
  EDGES,
  EDGE_BY_ID,
  FOCUS_PREVIOUS,
  NODES,
  NODE_BY_STAGE,
  BOX_H,
  BOX_W,
  LABEL_H,
  STUB_H,
  STUB_W,
  TREE_BOXES,
  TREE_BOX_BY_ID,
  TREE_CAPTIONS,
  TREE_EDGES,
  VIEWBOX,
  labelText,
  type Point,
  type TreeBox,
  automaticFrom,
  edgesFrom,
  focusedModel,
  historyFromEntries,
  isTerminalStage,
  liveEdges,
  nextSteps,
  stageOfEvent,
  boxStates,
  visitedOf,
  type HistorySource,
  type HistoryStep,
} from "./state-machine-model";

const ADMIN = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" as Address;
const VALIDATOR = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc" as Address;
const TOKEN = "0x00000000000000000000000000000000000000AA" as Address;
const DUE = 1_000_000n;

const config: OnboardingConfig = {
  address: ADMIN, paused: false, minTenor: 86_400n, maxTenor: 365n * 86_400n, defaultExposureLimit: 250_000_000_000n,
  servicer: ADMIN, tokenAdmin: ADMIN, applicationCount: 1n, selfAttestEnabled: true,
};
const profile: IssuerProfile = {
  address: FX_ISSUER, status: "Approved", appliedAt: 1n, decidedAt: 1n, profileHash: `0x${"aa".repeat(32)}`, exposure: 0n,
  limitOverride: 0n, writtenOff: 0n, effectiveLimit: 250_000_000_000n, companyName: "Harbor Metalworks Ltd",
};
const ctx = (over: Partial<GuardCtx> = {}): GuardCtx => ({
  account: FX_ISSUER, chainId: 31337, now: 500_000n, paused: false, kycVerified: true, isOnboardingAdmin: false,
  isValidator: false, isRiskAdmin: false, me: profile, config, usdcBalance: 0n, isDeployed: true,
  issuer: profile, debtorVerified: true, issuerVerified: true, ...over,
});
const token = (over: Partial<TokenState> = {}): TokenState => ({
  status: 0, graceEndsAt: 0n, fairValue: 980_000n, isOperator: false, isTokenAdmin: false, onboardingIsOperator: true, ...over,
});

const STAGES: DisplayStage[] = [
  "Submitted", "In review", "Changes requested", "Approved", "Rejected", "Withdrawn", "Cancelled", "Expired",
  "Tokenized", "Overdue", "Grace", "Defaulted", "Settled (reconcile)", "Repaid", "Written off",
];

describe("graph structure", () => {
  it("has exactly one semantic node per DisplayStage and unique edge ids with existing endpoints", () => {
    expect(NODES.map((n) => n.stage).sort()).toEqual([...STAGES].sort());
    expect(EDGE_BY_ID.size).toBe(EDGES.length);
    for (const e of EDGES) {
      expect(NODE_BY_STAGE[e.from]).toBeDefined();
      expect(NODE_BY_STAGE[e.to]).toBeDefined();
      if (e.kind === "action") expect(e.action).toBeDefined();
    }
  });

  it("keeps the happy path and the servicing branch as documented", () => {
    const spine = ["Submitted", "In review", "Approved", "Tokenized", "Repaid"] as const;
    for (let i = 0; i < spine.length - 1; i++) expect(EDGES.some((e) => e.from === spine[i] && e.to === spine[i + 1])).toBe(true);
    const pairs = (from: DisplayStage) => edgesFrom(from).map((e) => `${e.action ?? e.kind}>${e.to}`).sort();
    expect(pairs("Tokenized")).toEqual(["pay>Repaid", "time>Overdue"]);
    expect(pairs("Overdue")).toEqual(["enterGrace>Grace", "external>Settled (reconcile)", "pay>Repaid"]);
    expect(pairs("Grace")).toEqual(["cure>Overdue", "markDefaulted>Defaulted", "pay>Repaid"]);
    expect(pairs("Defaulted")).toEqual(["writeOff>Written off"]);
    expect(pairs("Settled (reconcile)")).toEqual(["reconcile>Repaid"]);
    expect(pairs("Changes requested")).toEqual(["cancel>Cancelled", "expire>Expired", "resubmit>Submitted", "withdraw>Withdrawn"]);
    expect(pairs("Approved")).toEqual(["cancel>Cancelled", "expire>Expired", "tokenize>Tokenized"]); // approved cannot be withdrawn
    expect(pairs("In review")).toEqual([
      "approve>Approved", "cancel>Cancelled", "expire>Expired", "reject>Rejected", "release>Submitted", "requestChanges>Changes requested", "withdraw>Withdrawn",
    ]);
  });

  it("has at most one edge per (stage, action) so a live transition resolves to one edge", () => {
    const keys = EDGES.filter((e) => e.kind === "action").map((e) => `${e.from}:${e.action}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("marks terminal nodes and gives them no outgoing edges", () => {
    const terminal = NODES.filter((n) => n.terminal).map((n) => n.stage).sort();
    expect(terminal).toEqual(["Cancelled", "Expired", "Rejected", "Repaid", "Withdrawn", "Written off"]);
    for (const s of terminal) expect(edgesFrom(s)).toEqual([]);
    expect(isTerminalStage("Repaid")).toBe(true);
    expect(isTerminalStage("Defaulted")).toBe(false);
  });
});

describe("every ActionId is classified and mapped", () => {
  const all = Object.keys(guards) as ActionId[]; // guards is Record<ActionId, ...>: the runtime enumeration of the union

  it("classifies every ActionId", () => {
    expect(Object.keys(ACTION_CLASS).sort()).toEqual([...all].sort());
  });

  it("maps every edge-class action to at least one edge, and only edge-class actions to edges", () => {
    for (const a of all) {
      const edges = EDGES.filter((e) => e.action === a);
      if (ACTION_CLASS[a] === "edge") expect(edges.length, a).toBeGreaterThan(0);
      else expect(edges.length, a).toBe(0);
    }
  });

  it("maps every action allTransitions can return, in every application state and servicing stage", () => {
    const apps: Application[] = APP_STATES.filter((s) => s !== "None").flatMap((state) =>
      [true, false].map((pending) => makeApp({ state, debtorStatus: pending ? "Pending" : "Confirmed", validator: VALIDATOR, token: TOKEN })),
    );
    const returned = new Set<ActionId>();
    for (const app of apps) for (const t of allTransitions(app, ctx({ token: token() }))) returned.add(t.action);
    expect(returned.size).toBeGreaterThan(15);
    for (const a of returned) expect(["edge", "in-place"], a).toContain(ACTION_CLASS[a]);
    // and each edge-class action is reachable from a stage that actually lists it
    for (const a of returned)
      if (ACTION_CLASS[a] === "edge") expect(EDGES.some((e) => e.action === a), a).toBe(true);
  });

  it("every edge lines up with a stage that allTransitions lists for the matching AppState", () => {
    const stateOf = (s: DisplayStage): Application["state"] =>
      ({ "In review": "InReview", "Changes requested": "ChangesRequested", "Written off": "WrittenOff" } as Partial<Record<DisplayStage, Application["state"]>>)[s]
      ?? (["Overdue", "Grace", "Defaulted", "Settled (reconcile)"].includes(s) ? "Tokenized" : (s as Application["state"]));
    for (const e of EDGES.filter((x) => x.kind === "action")) {
      const listed = allTransitions(makeApp({ state: stateOf(e.from), validator: VALIDATOR, token: TOKEN }), ctx({ token: token() })).map((t) => t.action);
      expect(listed, `${e.from} -> ${e.to} via ${e.action}`).toContain(e.action);
    }
  });
});

describe("displayStage maps to an existing node", () => {
  const cases: Array<[Partial<Application>, TokenState["status"] | undefined, bigint, DisplayStage]> = [
    [{ state: "Submitted" }, undefined, 10n, "Submitted"],
    [{ state: "InReview" }, undefined, 10n, "In review"],
    [{ state: "ChangesRequested" }, undefined, 10n, "Changes requested"],
    [{ state: "Approved" }, undefined, 10n, "Approved"],
    [{ state: "Rejected" }, undefined, 10n, "Rejected"],
    [{ state: "Tokenized", dueDate: DUE }, 0, 10n, "Tokenized"],
    [{ state: "Tokenized", dueDate: DUE }, 0, DUE, "Overdue"],
    [{ state: "Tokenized", dueDate: DUE }, 1, DUE, "Grace"],
    [{ state: "Tokenized", dueDate: DUE }, 2, DUE, "Defaulted"],
    [{ state: "Tokenized", dueDate: DUE }, 3, DUE, "Settled (reconcile)"],
    [{ state: "Repaid" }, 3, DUE, "Repaid"],
    [{ state: "WrittenOff" }, 2, DUE, "Written off"],
    [{ state: "Expired" }, undefined, DUE, "Expired"],
    [{ state: "Withdrawn" }, undefined, 10n, "Withdrawn"],
    [{ state: "Cancelled" }, undefined, 10n, "Cancelled"],
  ];
  it.each(cases)("case %#", (over, status, now, expected) => {
    const stage = displayStage(makeApp(over), status, now);
    expect(stage).toBe(expected);
    expect(NODE_BY_STAGE[stage]).toBeDefined();
  });
});

describe("live transitions -> highlighted edges and targets", () => {
  it("In review, connected wallet = validator: approve / request changes / reject / release are mine, issuer and admin edges are live", () => {
    const hash = `0x${"33".repeat(32)}` as const;
    const app = makeApp({ state: "InReview", validator: VALIDATOR, debtorStatus: "Confirmed", termsHash: hash, debtorTermsHash: hash });
    const steps = nextSteps("In review", allTransitions(app, ctx({ account: VALIDATOR, isValidator: true })));
    const live = liveEdges(steps);
    expect([...live.reachable].sort()).toEqual(["Approved", "Cancelled", "Changes requested", "Expired", "Rejected", "Submitted", "Withdrawn"]);
    expect([...live.live].sort()).toEqual([
      "In review>Approved:approve", "In review>Cancelled:cancel", "In review>Changes requested:requestChanges", "In review>Expired:expire",
      "In review>Rejected:reject", "In review>Submitted:release", "In review>Withdrawn:withdraw",
    ]);
    // the validator can approve, reject, request changes, release; it cannot withdraw (issuer) or cancel (admin)
    expect(live.mine.has("In review>Approved:approve")).toBe(true);
    expect(live.mine.has("In review>Rejected:reject")).toBe(true);
    expect(live.mine.has("In review>Withdrawn:withdraw")).toBe(false);
    expect(live.mine.has("In review>Cancelled:cancel")).toBe(false);
    // debtor already responded: confirm/dispute are not listed at all
    expect(steps.some((s) => s.transition.action === "confirm")).toBe(false);
  });

  it("Submitted with debtor pending: confirm/dispute are in-place (stay in Submitted), claim leads to In review; mine come first", () => {
    const app = makeApp({ state: "Submitted", debtorStatus: "Pending" });
    const steps = nextSteps("Submitted", allTransitions(app, ctx({ account: FX_ISSUER })));
    const confirm = steps.find((s) => s.transition.action === "confirm");
    expect(confirm).toMatchObject({ kind: "in-place", target: "Submitted" });
    const claim = steps.find((s) => s.transition.action === "claim");
    expect(claim).toMatchObject({ kind: "edge", target: "In review" });
    expect(steps.findIndex((s) => s.transition.action === "claim")).toBeLessThan(steps.findIndex((s) => s.transition.action === "confirm"));
    const live = liveEdges(steps);
    expect(live.mine.has("Submitted>Withdrawn:withdraw")).toBe(true); // wallet is the issuer
    expect(live.reachable.has("Submitted")).toBe(false); // in-place steps do not highlight a node
    expect([...live.reachable].sort()).toEqual(["Cancelled", "Expired", "In review", "Withdrawn"]);
  });

  it("Overdue: only edges that start at Overdue; actions of other servicing stages (cure, markDefaulted) are dropped", () => {
    const app = makeApp({ state: "Tokenized", dueDate: DUE, token: TOKEN });
    const transitions = allTransitions(app, ctx({ account: FX_DEBTOR, token: token() }));
    expect(transitions.map((t) => t.action)).toContain("cure");
    const steps = nextSteps("Overdue", transitions);
    const edgeActions = steps.filter((s) => s.kind === "edge").map((s) => s.transition.action).sort();
    expect(edgeActions).toEqual(["enterGrace", "pay"]);
    expect(liveEdges(steps).reachable).toEqual(new Set(["Grace", "Repaid"]));
    expect(automaticFrom("Overdue").map((e) => e.to)).toEqual(["Settled (reconcile)"]);
    expect(automaticFrom("Tokenized").map((e) => e.to)).toEqual(["Overdue"]);
  });

  it("Grace -> cure returns to Overdue, markDefaulted to Defaulted, pay to Repaid", () => {
    const app = makeApp({ state: "Tokenized", dueDate: DUE, token: TOKEN });
    const steps = nextSteps("Grace", allTransitions(app, ctx({ token: token({ status: 1 }) })));
    const to = Object.fromEntries(steps.filter((s) => s.kind === "edge").map((s) => [s.transition.action, s.target]));
    expect(to).toEqual({ pay: "Repaid", cure: "Overdue", markDefaulted: "Defaulted" });
  });

  it("Settled (reconcile): reconcile leads to Repaid; Defaulted: write-off leads to Written off", () => {
    const app = makeApp({ state: "Tokenized", dueDate: DUE, token: TOKEN });
    const settled = nextSteps("Settled (reconcile)", allTransitions(app, ctx({ token: token({ status: 3 }) })));
    expect(settled.filter((s) => s.kind === "edge").map((s) => [s.transition.action, s.target])).toEqual([["reconcile", "Repaid"]]);
    const defaulted = nextSteps("Defaulted", allTransitions(app, ctx({ token: token({ status: 2 }) })));
    expect(defaulted.filter((s) => s.kind === "edge").map((s) => [s.transition.action, s.target])).toEqual([["writeOff", "Written off"]]);
  });

  it("terminal stages: no edge steps (Repaid keeps the in-place redeem)", () => {
    for (const state of ["Rejected", "Withdrawn", "Cancelled", "Expired", "WrittenOff"] as const)
      expect(nextSteps(displayStage(makeApp({ state }), undefined, 1n), allTransitions(makeApp({ state }), ctx()))).toEqual([]);
    const repaid = nextSteps("Repaid", allTransitions(makeApp({ state: "Repaid", token: TOKEN }), ctx({ token: token({ status: 3 }) })));
    expect(repaid.every((s) => s.kind === "in-place")).toBe(true);
    expect(repaid.map((s) => s.transition.action)).toEqual(["redeem"]);
  });
});

describe("event -> stage mapping", () => {
  const ev = (kind: string, label = "", over: Partial<HistorySource> = {}): HistorySource => ({
    key: `${kind}-${label}-${over.txHash ?? "tx"}`, kind, label, actor: "0xabc", blockNumber: 1n, txHash: `0x${kind.length.toString(16).padStart(64, "0")}`, ...over,
  });

  it.each([
    ["ApplicationSubmitted", "", "Submitted", "submit"],
    ["ApplicationResubmitted", "", "Submitted", "resubmit"],
    ["ReviewReleased", "Review released", "Submitted", "release"],
    ["ReviewClaimed", "Review claimed", "In review", "claim"],
    ["ChangesRequested", "Changes requested", "Changes requested", "requestChanges"],
    ["ApplicationApproved", "Approved: PD 3%", "Approved", "approve"],
    ["ApplicationRejected", "Rejected", "Rejected", "reject"],
    ["ApplicationWithdrawn", "Withdrawn by issuer", "Withdrawn", "withdraw"],
    ["ApplicationCancelled", "Cancelled by platform admin", "Cancelled", "cancel"],
    ["ApplicationExpired", "Expired (due date passed before tokenization)", "Expired", "expire"],
    ["ApplicationTokenized", "Tokenized as WO-1", "Tokenized", "tokenize"],
    ["StatusChanged", "Entered grace (ends 1 Jan)", "Grace", "enterGrace"],
    ["StatusChanged", "Cured (back to Active)", "Overdue", "cure"],
    ["StatusChanged", "Defaulted", "Defaulted", "markDefaulted"],
    ["StatusChanged", "Settled", "Settled (reconcile)", undefined],
    ["OrderPaid", "Debtor paid", "Repaid", "pay"],
    ["OrderSettledExternally", "Settlement reconciled", "Repaid", "reconcile"],
    ["ApplicationWrittenOff", "Written off $1", "Written off", "writeOff"],
  ] as const)("%s %s -> %s", (kind, label, stage, action) => {
    expect(stageOfEvent({ kind, label })).toEqual(action ? { stage, action } : { stage });
  });

  it("ignores events that do not change the stage", () => {
    for (const kind of ["DebtorConfirmed", "DebtorDisputed", "Listed", "Filled", "Borrowed", "Redeemed", "ConfigSet", "Liquidated"])
      expect(stageOfEvent({ kind, label: "x" })).toBeUndefined();
    expect(stageOfEvent({ kind: "StatusChanged", label: "something else" })).toBeUndefined();
  });

  it("every mapped action is a real edge action from the previous stage in the documented flows", () => {
    for (const k of ["ApplicationSubmitted", "ReviewClaimed", "ChangesRequested", "ApplicationApproved", "ApplicationTokenized"]) {
      const m = stageOfEvent({ kind: k, label: "" });
      expect(m && NODE_BY_STAGE[m.stage]).toBeTruthy();
    }
  });

  it("builds the path with a tx per step, repeated stages each with their own tx, and marks the edges travelled", () => {
    const h = historyFromEntries([
      ev("ApplicationSubmitted", "", { txHash: "0x01", key: "a" }),
      ev("DebtorConfirmed", "", { txHash: "0x02", key: "b" }),
      ev("ReviewClaimed", "", { txHash: "0x03", key: "c" }),
      ev("ChangesRequested", "", { txHash: "0x04", key: "d" }),
      ev("ApplicationResubmitted", "", { txHash: "0x05", key: "e" }),
      ev("ReviewClaimed", "", { txHash: "0x06", key: "f" }),
      ev("ApplicationApproved", "", { txHash: "0x07", key: "g", timestamp: 100n }),
    ]);
    expect(h.map((s) => [s.stage, s.txHash])).toEqual([
      ["Submitted", "0x01"], ["In review", "0x03"], ["Changes requested", "0x04"], ["Submitted", "0x05"], ["In review", "0x06"], ["Approved", "0x07"],
    ]);
    const v = visitedOf(h);
    expect([...v.stages].sort()).toEqual(["Approved", "Changes requested", "In review", "Submitted"]);
    expect([...v.edges].sort()).toEqual([
      "Changes requested>Submitted:resubmit", "In review>Approved:approve", "In review>Changes requested:requestChanges", "Submitted>In review:claim",
    ]);
    expect(v.latest.get("Submitted")?.txHash).toBe("0x05");
    expect(v.latest.get("In review")?.txHash).toBe("0x06");
  });

  it("servicing path: Overdue is implied (no tx) before grace; cure and default follow; payment side effects are not separate steps", () => {
    const h = historyFromEntries([
      ev("ApplicationTokenized", "", { txHash: "0x10", key: "t" }),
      ev("StatusChanged", "Entered grace (ends x)", { txHash: "0x11", key: "g" }),
      ev("StatusChanged", "Cured (back to Active)", { txHash: "0x12", key: "c" }),
      ev("StatusChanged", "Entered grace (ends y)", { txHash: "0x13", key: "g2" }),
      ev("StatusChanged", "Defaulted", { txHash: "0x14", key: "d" }),
      ev("ApplicationWrittenOff", "", { txHash: "0x15", key: "w" }),
    ]);
    expect(h.map((s) => [s.stage, s.implied, s.txHash])).toEqual([
      ["Tokenized", false, "0x10"], ["Overdue", true, undefined], ["Grace", false, "0x11"], ["Overdue", false, "0x12"],
      ["Grace", false, "0x13"], ["Defaulted", false, "0x14"], ["Written off", false, "0x15"],
    ]);
    const v = visitedOf(h);
    expect([...v.edges].sort()).toEqual([
      "Defaulted>Written off:writeOff", "Grace>Defaulted:markDefaulted", "Grace>Overdue:cure", "Overdue>Grace:enterGrace", "Tokenized>Overdue:time",
    ]);

    const paid = historyFromEntries([
      ev("ApplicationTokenized", "", { txHash: "0x20", key: "t" }),
      ev("StatusChanged", "Entered grace (ends x)", { txHash: "0x21", key: "g" }),
      ev("StatusChanged", "Cured (back to Active)", { txHash: "0x22", key: "c" }),
      ev("StatusChanged", "Settled", { txHash: "0x22", key: "s" }),
      ev("OrderPaid", "", { txHash: "0x22", key: "p" }),
    ]);
    expect(paid.map((s) => s.stage)).toEqual(["Tokenized", "Overdue", "Grace", "Repaid"]);
    expect([...visitedOf(paid).edges].sort()).toContain("Grace>Repaid:pay");
  });

  it("out-of-band settlement: Overdue (implied) -> Settled (reconcile) -> Repaid; pay after tokenize goes through Overdue", () => {
    const h = historyFromEntries([
      ev("ApplicationTokenized", "", { txHash: "0x30", key: "t" }),
      ev("StatusChanged", "Settled", { txHash: "0x31", key: "s" }),
      ev("OrderSettledExternally", "", { txHash: "0x32", key: "r" }),
    ]);
    expect(h.map((s) => s.stage)).toEqual(["Tokenized", "Overdue", "Settled (reconcile)", "Repaid"]);
    expect([...visitedOf(h).edges].sort()).toEqual(["Overdue>Settled (reconcile):external", "Settled (reconcile)>Repaid:reconcile", "Tokenized>Overdue:time"]);

    const direct = historyFromEntries([
      ev("ApplicationTokenized", "", { txHash: "0x40", key: "t" }),
      ev("OrderPaid", "", { txHash: "0x41", key: "p" }),
    ]);
    expect(direct.map((s) => s.stage)).toEqual(["Tokenized", "Overdue", "Repaid"]);
    expect([...visitedOf(direct).edges]).toContain("Overdue>Repaid:pay");
  });

  it("does not invent history for an empty timeline", () => {
    const v = visitedOf(historyFromEntries([]));
    expect(v.stages.size).toBe(0);
    expect(v.edges.size).toBe(0);
  });
});

describe("focused model", () => {
  const step = (stage: DisplayStage, over: Partial<HistoryStep> = {}): HistoryStep => ({
    key: `${stage}-${over.txHash ?? "k"}`, stage, implied: false, txHash: `0x${stage.length.toString(16)}`, timestamp: 100n, ...over,
  });
  const hash = `0x${"33".repeat(32)}` as const;

  it("shows only the last two previous stages and counts the rest as +N earlier", () => {
    const history = [step("Submitted", { key: "a" }), step("In review", { key: "b" }), step("Changes requested", { key: "c" }), step("Submitted", { key: "d" }), step("In review", { key: "e" })];
    const m = focusedModel("In review", history, []);
    expect(FOCUS_PREVIOUS).toBe(2);
    expect(m.current.stage).toBe("In review");
    expect(m.current.step?.key).toBe("e"); // the step that entered the current stage
    expect(m.previous.map((h) => h.key)).toEqual(["c", "d"]); // oldest first, current excluded
    expect(m.earlier).toBe(2);
  });

  it("has no earlier chip when the whole path fits, and none at all for a fresh application", () => {
    const two = focusedModel("Approved", [step("Submitted", { key: "a" }), step("In review", { key: "b" }), step("Approved", { key: "c" })], []);
    expect(two.previous.map((h) => h.stage)).toEqual(["Submitted", "In review"]);
    expect(two.earlier).toBe(0);
    const fresh = focusedModel("Submitted", [step("Submitted", { key: "a" })], []);
    expect(fresh.previous).toEqual([]);
    expect(fresh.earlier).toBe(0);
    expect(fresh.current.step?.key).toBe("a");
    const noHistory = focusedModel("Submitted", [], []);
    expect(noHistory.previous).toEqual([]);
    expect(noHistory.current.step).toBeUndefined();
  });

  it("keeps the whole path as previous when the current stage was reached by time (Overdue has no entering step)", () => {
    const m = focusedModel("Overdue", [step("Submitted", { key: "a" }), step("In review", { key: "b" }), step("Approved", { key: "c" }), step("Tokenized", { key: "d" })], []);
    expect(m.current.step).toBeUndefined();
    expect(m.previous.map((h) => h.key)).toEqual(["c", "d"]);
    expect(m.earlier).toBe(2);
  });

  it("honours a custom previous window", () => {
    const history = [step("Submitted", { key: "a" }), step("In review", { key: "b" }), step("Approved", { key: "c" })];
    expect(focusedModel("Approved", history, [], { previous: 1 }).previous.map((h) => h.key)).toEqual(["b"]);
    expect(focusedModel("Approved", history, [], { previous: 1 }).earlier).toBe(1);
    expect(focusedModel("Approved", history, [], { previous: 0 })).toMatchObject({ previous: [], earlier: 2 });
  });

  it("open work order: one branch per stage-changing transition, mine first with no reason, the others with the guard reason; in-place actions are not branches", () => {
    const app = makeApp({ state: "Submitted", debtorStatus: "Pending" });
    const steps = nextSteps("Submitted", allTransitions(app, ctx({ account: FX_ISSUER })));
    const m = focusedModel("Submitted", [step("Submitted", { key: "a" })], steps);
    expect(m.terminal).toBe(false);
    expect(m.branches.map((b) => b.action)).not.toContain("confirm");
    expect(m.branches.map((b) => b.target).sort()).toEqual(["Cancelled", "Expired", "In review", "Withdrawn"]);
    const withdraw = m.branches.find((b) => b.action === "withdraw");
    expect(withdraw).toMatchObject({ mine: true, reason: undefined, actor: "issuer", target: "Withdrawn" });
    const claim = m.branches.find((b) => b.action === "claim");
    expect(claim?.mine).toBe(false);
    expect(claim?.reason).toEqual(expect.any(String));
    expect(claim?.reason?.length).toBeGreaterThan(0);
    // mine come first (nextSteps ordering is kept)
    const firstBlocked = m.branches.findIndex((b) => !b.mine);
    expect(firstBlocked === -1 || m.branches.slice(firstBlocked).every((b) => !b.mine)).toBe(true);
    expect(m.branches.every((b) => b.href.length > 0)).toBe(true);
  });

  it("limits the branches and reports how many are left out", () => {
    const app = makeApp({ state: "InReview", validator: VALIDATOR, debtorStatus: "Confirmed", termsHash: hash, debtorTermsHash: hash });
    const steps = nextSteps("In review", allTransitions(app, ctx({ account: VALIDATOR, isValidator: true })));
    const all = focusedModel("In review", [], steps);
    expect(all.branches.length).toBe(7);
    expect(all.hiddenBranches).toBe(0);
    const three = focusedModel("In review", [], steps, { maxBranches: 3 });
    expect(three.branches.map((b) => b.key)).toEqual(all.branches.slice(0, 3).map((b) => b.key));
    expect(three.hiddenBranches).toBe(4);
    expect(three.branches.every((b) => b.mine)).toBe(true); // the validator's own steps are ranked first
  });

  it("tokenized and overdue: Overdue lists only its own edges (enter grace, pay); the debtor can pay, the others are blocked with a reason", () => {
    const app = makeApp({ state: "Tokenized", dueDate: DUE, token: TOKEN });
    const steps = nextSteps("Overdue", allTransitions(app, ctx({ account: FX_DEBTOR, now: DUE + 10n, usdcBalance: 10_000_000_000_000n, token: token() })));
    const m = focusedModel("Overdue", [step("Tokenized", { key: "t" })], steps);
    expect(m.current.step).toBeUndefined();
    expect(m.previous.map((h) => h.stage)).toEqual(["Tokenized"]);
    expect(m.branches.map((b) => b.action).sort()).toEqual(["enterGrace", "pay"]);
    expect(m.branches.find((b) => b.action === "pay")).toMatchObject({ target: "Repaid", mine: true, actor: "debtor" });
    const grace = m.branches.find((b) => b.action === "enterGrace");
    expect(grace).toMatchObject({ target: "Grace", mine: false });
    expect(grace?.reason).toBeTruthy();
  });

  it("terminal stages: final state, no branches, even if in-place actions remain (Repaid keeps redeem)", () => {
    const app = makeApp({ state: "Repaid", token: TOKEN });
    const steps = nextSteps("Repaid", allTransitions(app, ctx({ token: token({ status: 3 }) })));
    expect(steps.length).toBeGreaterThan(0);
    const m = focusedModel("Repaid", [step("Tokenized", { key: "t" }), step("Repaid", { key: "r" })], steps);
    expect(m.terminal).toBe(true);
    expect(m.branches).toEqual([]);
    expect(m.hiddenBranches).toBe(0);
    expect(m.current.step?.key).toBe("r");
    expect(m.previous.map((h) => h.stage)).toEqual(["Tokenized"]);
    const rejected = focusedModel("Rejected", [], []);
    expect(rejected).toMatchObject({ terminal: true, branches: [], hiddenBranches: 0 });
  });
});

/* ------------------------------------------------------------------ tree layout */

type Rect = { x0: number; y0: number; x1: number; y1: number };
const rectOf = (b: TreeBox): Rect => ({ x0: b.x - b.w / 2, y0: b.y - b.h / 2, x1: b.x + b.w / 2, y1: b.y + b.h / 2 });
const pill = (l: { at: Point; w: number }): Rect => ({ x0: l.at.x - l.w / 2, y0: l.at.y - LABEL_H / 2, x1: l.at.x + l.w / 2, y1: l.at.y + LABEL_H / 2 });
const overlap = (a: Rect, b: Rect, pad = 0) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;
type Seg = { a: Point; b: Point };
const segs = (route: Point[]): Seg[] => route.slice(1).map((p, i) => ({ a: route[i], b: p }));
/** axis-aligned segment vs rectangle (strict interior) */
const segHitsRect = (s: Seg, r: Rect): boolean => {
  const x0 = Math.min(s.a.x, s.b.x), x1 = Math.max(s.a.x, s.b.x), y0 = Math.min(s.a.y, s.b.y), y1 = Math.max(s.a.y, s.b.y);
  return x0 < r.x1 && x1 > r.x0 && y0 < r.y1 && y1 > r.y0;
};
/** two axis-aligned segments cross at a point interior to both (touching ends and collinear overlaps are not crossings) */
const cross = (p: Seg, q: Seg): boolean => {
  const pv = p.a.x === p.b.x, qv = q.a.x === q.b.x;
  if (pv === qv) return false;
  const [v, h] = pv ? [p, q] : [q, p];
  const x = v.a.x, y = h.a.y;
  const inV = y > Math.min(v.a.y, v.b.y) && y < Math.max(v.a.y, v.b.y);
  const inH = x > Math.min(h.a.x, h.b.x) && x < Math.max(h.a.x, h.b.x);
  return inV && inH;
};

describe("tree layout", () => {
  it("draws every state at least once; only Repaid is repeated as leaves; back-edges end in stubs", () => {
    for (const n of NODES) expect(TREE_BOXES.some((b) => b.stage === n.stage && b.kind !== "stub"), n.stage).toBe(true);
    const repeated = new Set(TREE_BOXES.filter((b) => b.repeat).map((b) => b.stage));
    expect([...repeated]).toEqual(["Repaid"]);
    expect(TREE_BOXES.filter((b) => b.stage === "Repaid").length).toBe(4); // Tokenized, Overdue, Grace, Settled (reconcile)
    for (const stage of STAGES) {
      if (stage === "Repaid") continue;
      expect(TREE_BOXES.filter((b) => b.stage === stage && b.kind !== "stub").length, stage).toBe(1);
    }
    expect(TREE_BOXES.filter((b) => b.kind === "stub").map((b) => [b.id, b.stage, b.via[0]])).toEqual([
      ["stub:release", "Submitted", "In review>Submitted:release"],
      ["stub:resubmit", "Submitted", "Changes requested>Submitted:resubmit"],
      ["stub:cure", "Overdue", "Grace>Overdue:cure"],
    ]);
  });

  it("places every semantic edge exactly once and every edge leads into the box that lists it", () => {
    expect(TREE_EDGES.map((t) => t.edge).sort()).toEqual(EDGES.map((e) => e.id).sort());
    for (const t of TREE_EDGES) {
      const e = EDGE_BY_ID.get(t.edge);
      expect(e, t.edge).toBeDefined();
      expect(TREE_BOX_BY_ID.get(t.toBox)?.via, t.edge).toContain(t.edge);
      expect(TREE_BOX_BY_ID.get(t.toBox)?.stage, t.edge).toBe(e?.to);
      expect(TREE_BOX_BY_ID.get(t.fromBox)?.stage, t.edge).toBe(e?.from);
    }
    for (const b of TREE_BOXES) for (const v of b.via) expect(TREE_EDGES.find((t) => t.edge === v)?.toBox, v).toBe(b.id);
  });

  it("marks terminal leaves and keeps the trunk straight down the centre", () => {
    for (const b of TREE_BOXES.filter((x) => x.kind === "leaf" || x.stage === "Written off")) expect(b.terminal, b.id).toBe(isTerminalStage(b.stage));
    const trunk = ["Submitted", "In review", "Approved", "Tokenized", "Overdue", "Grace", "Defaulted", "Written off"];
    const ys = trunk.map((s) => TREE_BOX_BY_ID.get(s)!.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys); // top-down order
    expect(new Set(trunk.map((s) => TREE_BOX_BY_ID.get(s)!.x)).size).toBe(1);
  });

  it("fits the viewBox: boxes, routes, labels and captions", () => {
    const inside = (r: Rect) => r.x0 >= 0 && r.y0 >= 0 && r.x1 <= VIEWBOX.w && r.y1 <= VIEWBOX.h;
    for (const b of TREE_BOXES) expect(inside(rectOf(b)), b.id).toBe(true);
    for (const t of TREE_EDGES) {
      expect(t.route.length, t.edge).toBeGreaterThanOrEqual(2);
      for (const p of t.route) expect(inside({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }), t.edge).toBe(true);
      if (t.label) expect(inside(pill(t.label)), `${t.edge} label`).toBe(true);
    }
    for (const c of TREE_CAPTIONS) expect(c.at.x - 80 >= 0 && c.at.x + 80 <= VIEWBOX.w && c.at.y >= 0).toBe(true);
    expect(BOX_W).toBeGreaterThan(0);
    expect(BOX_H).toBeGreaterThan(0);
    expect(STUB_W).toBeGreaterThan(BOX_W);
    expect(STUB_H).toBeLessThanOrEqual(BOX_H);
  });

  it("has no overlapping boxes", () => {
    for (let i = 0; i < TREE_BOXES.length; i++)
      for (let j = i + 1; j < TREE_BOXES.length; j++)
        expect(overlap(rectOf(TREE_BOXES[i]), rectOf(TREE_BOXES[j]), 6), `${TREE_BOXES[i].id} / ${TREE_BOXES[j].id}`).toBe(false);
  });

  it("routes start on the source border and end on the target border, and never pass through another box", () => {
    for (const t of TREE_EDGES) {
      const from = TREE_BOX_BY_ID.get(t.fromBox)!;
      const to = TREE_BOX_BY_ID.get(t.toBox)!;
      const a = t.route[0];
      const z = t.route[t.route.length - 1];
      const onBorder = (b: TreeBox, p: Point) => {
        const r = rectOf(b);
        const onX = (p.x === r.x0 || p.x === r.x1) && p.y > r.y0 && p.y < r.y1;
        const onY = (p.y === r.y0 || p.y === r.y1) && p.x > r.x0 && p.x < r.x1;
        return onX || onY;
      };
      expect(onBorder(from, a), `${t.edge} start`).toBe(true);
      expect(onBorder(to, z), `${t.edge} end`).toBe(true);
      for (const p of t.route.slice(1)) {
        const q = t.route[t.route.indexOf(p) - 1];
        expect(p.x === q.x || p.y === q.y, `${t.edge} orthogonal`).toBe(true);
      }
      for (const b of TREE_BOXES) {
        if (b.id === t.fromBox || b.id === t.toBox) continue;
        for (const s of segs(t.route)) expect(segHitsRect(s, rectOf(b)), `${t.edge} crosses box ${b.id}`).toBe(false);
      }
    }
  });

  it("has no crossing lines between different edges", () => {
    for (let i = 0; i < TREE_EDGES.length; i++)
      for (let j = i + 1; j < TREE_EDGES.length; j++)
        for (const p of segs(TREE_EDGES[i].route))
          for (const q of segs(TREE_EDGES[j].route)) expect(cross(p, q), `${TREE_EDGES[i].edge} x ${TREE_EDGES[j].edge}`).toBe(false);
  });

  it("keeps labels clear of boxes, captions' boxes, other labels and other edges' lines", () => {
    const labelled = TREE_EDGES.filter((t) => t.label);
    for (const t of labelled) {
      const r = pill(t.label!);
      for (const b of TREE_BOXES) expect(overlap(r, rectOf(b), 2), `${t.edge} label vs ${b.id}`).toBe(false);
      for (const o of TREE_EDGES) {
        const own = o === t || (t.labelFor ?? [t.edge]).includes(o.edge);
        if (own) continue;
        for (const s of segs(o.route)) expect(segHitsRect(s, { x0: r.x0 - 2, y0: r.y0 - 2, x1: r.x1 + 2, y1: r.y1 + 2 }), `${t.edge} label vs line of ${o.edge}`).toBe(false);
      }
      for (const u of labelled) if (u !== t) expect(overlap(r, pill(u.label!), 2), `${t.edge} / ${u.edge}`).toBe(false);
    }
  });

  it("labels the open-stage exits once on the bracket and says who acts", () => {
    const groups = TREE_EDGES.filter((t) => t.labelFor);
    expect(groups.map((t) => t.label!.text).sort()).toEqual(["Cancel · admin", "Expire · anyone", "Withdraw · issuer"]);
    expect(groups.map((t) => t.labelFor!.length).sort()).toEqual([3, 4, 4]);
    for (const e of EDGES) expect(labelText(e).length).toBeGreaterThan(0);
  });
});

describe("box instances (repeated Repaid leaves, back-edge stubs)", () => {
  const ev = (kind: string, label: string, n: number): HistorySource => ({
    key: `${n}`, kind, label, actor: "0xabc", blockNumber: BigInt(n), txHash: `0x${n.toString(16).padStart(64, "0")}`,
  });
  const idsWhere = (m: ReturnType<typeof boxStates>, f: (s: { isCurrent: boolean; isReachable: boolean; isVisited: boolean }) => boolean) =>
    [...m].filter(([, s]) => f(s)).map(([id]) => id).sort();

  it("marks only the Repaid leaf whose edge was traversed (pay from Grace) as current and visited", () => {
    const h = historyFromEntries([
      ev("ApplicationTokenized", "", 1), ev("StatusChanged", "Entered grace (ends x)", 2), ev("OrderPaid", "Paid", 3),
    ]);
    const m = boxStates("Repaid", liveEdges([]), visitedOf(h));
    expect(idsWhere(m, (s) => s.isCurrent)).toEqual(["Repaid@Grace"]);
    expect(m.get("Repaid@Grace")).toMatchObject({ isCurrent: true, isVisited: true });
    expect(m.get("Repaid@Overdue")).toMatchObject({ isCurrent: false, isVisited: false });
    expect(m.get("Repaid@Tokenized")).toMatchObject({ isCurrent: false, isVisited: false });
    expect(m.get("Repaid@Reconcile")).toMatchObject({ isCurrent: false, isVisited: false });
  });

  it("reconciled settlement marks the reconcile leaf, not the pay leaves", () => {
    const h = historyFromEntries([ev("ApplicationTokenized", "", 1), ev("StatusChanged", "Settled", 2), ev("OrderSettledExternally", "", 3)]);
    const m = boxStates("Repaid", liveEdges([]), visitedOf(h));
    expect(idsWhere(m, (s) => s.isCurrent)).toEqual(["Repaid@Reconcile"]);
    expect(m.get("Settled (reconcile)")).toMatchObject({ isVisited: true, isCurrent: false });
  });

  it("without history every Repaid instance is current (same state); stubs are never current", () => {
    const m = boxStates("Repaid", liveEdges([]), visitedOf([]));
    expect(idsWhere(m, (s) => s.isCurrent)).toEqual(["Repaid@Grace", "Repaid@Overdue", "Repaid@Reconcile", "Repaid@Tokenized"]);
    const sub = boxStates("Submitted", liveEdges([]), visitedOf([]));
    expect(idsWhere(sub, (s) => s.isCurrent)).toEqual(["Submitted"]);
  });

  it("a resubmission marks the resubmit stub as taken; an unused stub stays idle", () => {
    const h = historyFromEntries([
      ev("ApplicationSubmitted", "", 1), ev("ReviewClaimed", "", 2), ev("ChangesRequested", "", 3), ev("ApplicationResubmitted", "", 4),
    ]);
    const m = boxStates("Submitted", liveEdges([]), visitedOf(h));
    expect(m.get("stub:resubmit")).toMatchObject({ isVisited: true, isCurrent: false });
    expect(m.get("stub:release")).toMatchObject({ isVisited: false });
    expect(m.get("stub:cure")).toMatchObject({ isVisited: false });
    expect(m.get("Submitted")).toMatchObject({ isCurrent: true, isVisited: true });
  });

  it("cure: the stub is taken and Overdue is current again; as a live edge from Grace it is the reachable box", () => {
    const h = historyFromEntries([
      ev("ApplicationTokenized", "", 1), ev("StatusChanged", "Entered grace (ends x)", 2), ev("StatusChanged", "Cured (back to Active)", 3),
    ]);
    const m = boxStates("Overdue", liveEdges([]), visitedOf(h));
    expect(m.get("stub:cure")).toMatchObject({ isVisited: true });
    expect(m.get("Overdue")).toMatchObject({ isCurrent: true });

    const app = makeApp({ state: "Tokenized", dueDate: DUE, token: TOKEN });
    const steps = nextSteps("Grace", allTransitions(app, ctx({ token: token({ status: 1 }) })));
    const live = boxStates("Grace", liveEdges(steps), visitedOf([]));
    expect(idsWhere(live, (s) => s.isReachable)).toEqual(["Defaulted", "Repaid@Grace", "stub:cure"]);
    expect(live.get("Overdue")).toMatchObject({ isReachable: false });
  });

  it("In review: a reachable Withdrawn / Cancelled / Expired leaf is shared by every open stage's edge; Approved cannot reach Withdrawn", () => {
    const app = makeApp({ state: "Approved" });
    const m = boxStates("Approved", liveEdges(nextSteps("Approved", allTransitions(app, ctx()))), visitedOf([]));
    expect(idsWhere(m, (s) => s.isReachable)).toEqual(["Cancelled", "Expired", "Tokenized"]);
  });
});

describe("the diagram always shows every state", () => {
  const ALL_STAGES: readonly DisplayStage[] = [
    "Submitted", "In review", "Changes requested", "Approved", "Rejected", "Withdrawn", "Cancelled", "Expired",
    "Tokenized", "Overdue", "Grace", "Defaulted", "Settled (reconcile)", "Repaid", "Written off",
  ];

  it("the drawn boxes cover all 15 display stages", () => {
    expect(ALL_STAGES.length).toBe(15);
    expect(new Set(TREE_BOXES.filter((b) => b.kind !== "stub").map((b) => b.stage))).toEqual(new Set(ALL_STAGES));
  });

  it.each(ALL_STAGES)("with %s as the current stage every box still has a state (muted when neither visited nor reachable)", (stage) => {
    const m = boxStates(stage, liveEdges([]), visitedOf([]));
    expect([...m.keys()].sort()).toEqual(TREE_BOXES.map((b) => b.id).sort());
    expect(TREE_BOXES.filter((b) => b.kind !== "stub" && b.stage !== stage).every((b) => {
      const st = m.get(b.id);
      return st !== undefined && !st.isCurrent && !st.isReachable && !st.isVisited;
    })).toBe(true);
  });
});
