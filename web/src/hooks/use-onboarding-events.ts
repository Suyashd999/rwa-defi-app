"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAccount, usePublicClient, useReadContracts } from "wagmi";
import {
  encodeEventTopics,
  getAddress,
  parseEventLogs,
  zeroAddress,
  type Abi,
  type Address,
  type Hex,
  type Log,
  type PublicClient,
} from "viem";

import {
  assetOnboardingAbi,
  complianceRegistryAbi,
  defiLendingVaultAbi,
  riskEngineAbi,
  rWAAssetTokenAbi,
  rWAMarketplaceAbi,
} from "@/abi";
import { useChainTime } from "@/hooks/use-chain-time";
import { useDeployment } from "@/hooks/use-deployment";
import {
  VALIDATOR_ROLE,
  useApplication,
  useApplications,
  useOnboardingAddresses,
  useOnboardingRoles,
} from "@/hooks/use-onboarding";
import { ROLE_HASHES, type RoleTarget } from "@/hooks/use-onboarding-actions";
import type { Deployment } from "@/config/contracts";
import { personaOf } from "@/lib/demo-wallets";
import { formatBps, formatDate, formatToken, formatUsdc, shortAddr } from "@/lib/format";
import {
  blockTimestamps,
  byBlockAndIndex,
  chunk,
  currentRevisionStartTimestamp,
  firstSubmissionLowerBound,
  getLogsChunked,
  scanStartBlock,
  topicOf,
  txSenders,
  type TopicFilter,
} from "@/lib/logs";
import { pick, type CallResult, type ReadCall } from "@/lib/multicall";
import { ISSUER_STATUSES, OPEN_STATES, tokenSymbolOf, type Application } from "@/lib/onboarding";
import { POLL_MS } from "@/lib/query";

export type TimelineEntry = {
  key: string; applicationId?: bigint; kind: string; label: string; actor: Address; actorPersona?: string; note?: string;
  blockNumber: bigint; logIndex: number; txHash: Hex; timestamp?: bigint; tone: "neutral" | "good" | "warn" | "bad";
};

export type Notification = {
  key: string; applicationId?: bigint; label: string; href: string; blockNumber: bigint; timestamp?: bigint;
  unread: boolean; actionNeeded: boolean;
};

const EVENTS_POLL_MS = POLL_MS * 2;
const ID_BATCH = 50;

/* ------------------------------------------------------------ parsing */

export type ParsedEvent = {
  source: "onboarding" | "token" | "risk" | "market" | "vault" | "registry";
  eventName: string;
  args: Record<string, unknown>;
  address: Address;
  blockNumber: bigint;
  blockHash: Hex;
  logIndex: number;
  txHash: Hex;
};

function parse(source: ParsedEvent["source"], abi: Abi, logs: Log[]): ParsedEvent[] {
  const out: ParsedEvent[] = [];
  for (const ev of parseEventLogs({ abi, logs, strict: false })) {
    if (ev.blockNumber === null || ev.logIndex === null || ev.transactionHash === null || ev.blockHash === null) continue;
    out.push({
      source,
      eventName: ev.eventName as string,
      args: (ev.args ?? {}) as Record<string, unknown>,
      address: getAddress(ev.address),
      blockNumber: ev.blockNumber,
      blockHash: ev.blockHash,
      logIndex: ev.logIndex,
      txHash: ev.transactionHash,
    });
  }
  return out;
}

const topic0 = (abi: Abi, eventName: string): Hex => encodeEventTopics({ abi, eventName } as never)[0] as Hex;

const APP_EVENTS = new Set([
  "ApplicationSubmitted", "ApplicationResubmitted", "DebtorConfirmed", "DebtorDisputed", "ReviewClaimed", "ReviewReleased",
  "ChangesRequested", "ApplicationApproved", "ApplicationRejected", "ApplicationWithdrawn", "ApplicationCancelled",
  "ApplicationTokenized", "OrderPaid", "OrderSettledExternally", "ApplicationWrittenOff", "ApplicationExpired",
]);

/** Onboarding logs whose first indexed topic is one of `ids` (OR-batched in groups of 50). */
async function fetchAppEvents(client: PublicClient, onboarding: Address, ids: bigint[], from: bigint, to: bigint): Promise<ParsedEvent[]> {
  const out: ParsedEvent[] = [];
  for (const group of chunk(ids, ID_BATCH)) {
    const logs = await getLogsChunked(client, { address: onboarding, topics: [null, group.map((id) => topicOf(id))], fromBlock: from, toBlock: to });
    out.push(...parse("onboarding", assetOnboardingAbi as Abi, logs).filter((e) => APP_EVENTS.has(e.eventName)));
  }
  return out;
}

/** Token, risk, marketplace and vault events joined into the journey of one onboarded token (spec 4.2). */
async function fetchTokenEvents(client: PublicClient, d: Deployment, token: Address, from: bigint, to: bigint): Promise<ParsedEvent[]> {
  const tTopic = topicOf(token);
  const [tokenLogs, riskLogs, listedLogs, vaultLogs] = await Promise.all([
    getLogsChunked(client, { address: token, topics: [[topic0(rWAAssetTokenAbi as Abi, "StatusChanged"), topic0(rWAAssetTokenAbi as Abi, "Redeemed")]], fromBlock: from, toBlock: to }),
    getLogsChunked(client, { address: d.RiskEngine, topics: [topic0(riskEngineAbi as Abi, "ConfigSet"), tTopic], fromBlock: from, toBlock: to }),
    getLogsChunked(client, { address: d.RWAMarketplace, topics: [topic0(rWAMarketplaceAbi as Abi, "Listed"), null, null, tTopic], fromBlock: from, toBlock: to }),
    getLogsChunked(client, { address: d.DefiLendingVault, topics: [null, tTopic], fromBlock: from, toBlock: to }),
  ]);
  const listed = parse("market", rWAMarketplaceAbi as Abi, listedLogs);
  const ids = listed.map((e) => e.args.id as bigint);
  const fillsAndCancels: ParsedEvent[] = [];
  for (const group of chunk(ids, ID_BATCH)) {
    const logs = await getLogsChunked(client, {
      address: d.RWAMarketplace,
      topics: [[topic0(rWAMarketplaceAbi as Abi, "Filled"), topic0(rWAMarketplaceAbi as Abi, "Cancelled")], group.map((id) => topicOf(id))],
      fromBlock: from,
      toBlock: to,
    });
    fillsAndCancels.push(...parse("market", rWAMarketplaceAbi as Abi, logs));
  }
  const vaultWanted = new Set(["Borrowed", "Repaid", "AutoRepaid", "Liquidated", "BadDebt", "CollateralSettled", "CollateralWithdrawn"]);
  return [
    ...parse("token", rWAAssetTokenAbi as Abi, tokenLogs),
    ...parse("risk", riskEngineAbi as Abi, riskLogs),
    ...listed,
    ...fillsAndCancels,
    ...parse("vault", defiLendingVaultAbi as Abi, vaultLogs).filter((e) => vaultWanted.has(e.eventName)),
  ];
}

/** Actor carried by the event itself (the caller), or undefined when it must come from tx.from. */
export function eventActor(e: ParsedEvent): Address | undefined {
  const a = e.args;
  const addr = (v: unknown) => (typeof v === "string" ? getAddress(v) : undefined);
  switch (e.eventName) {
    case "ApplicationSubmitted": case "ApplicationResubmitted": case "ApplicationWithdrawn": return addr(a.issuer);
    case "DebtorConfirmed": case "DebtorDisputed": case "OrderPaid": return addr(a.debtor);
    case "ReviewClaimed": case "ChangesRequested": case "ApplicationApproved": case "ApplicationRejected": return addr(a.validator);
    case "ReviewReleased": case "OrderSettledExternally": case "ApplicationExpired": return addr(a.by);
    case "ApplicationCancelled": case "ApplicationWrittenOff": return addr(a.admin);
    case "Redeemed": return addr(a.holder);
    case "Listed": return addr(a.seller);
    case "Filled": return addr(a.buyer);
    case "Liquidated": return addr(a.liquidator);
    case "Borrowed": case "CollateralWithdrawn": return addr(a.user);
    default: return undefined;
  }
}

/** Label, note and tone for one event (pure; `who` renders an address with its persona). */
export function describeEvent(
  e: ParsedEvent,
  who: (a: unknown) => string,
  opts: { firstConfig?: boolean } = {},
): { label: string; note?: string; tone: TimelineEntry["tone"] } | undefined {
  const a = e.args;
  const usd = (v: unknown) => formatUsdc(v as bigint);
  const tok = (v: unknown) => formatToken(v as bigint);
  switch (e.eventName) {
    case "ApplicationSubmitted":
      return { label: `Submitted ${String(a.workOrderRef)} for ${usd(a.faceAmount)} (due ${formatDate(a.dueDate as bigint)})`, tone: "neutral" };
    case "ApplicationResubmitted":
      return { label: `Resubmitted revision ${String(a.revision)}: ${String(a.workOrderRef)}, ${usd(a.faceAmount)}, due ${formatDate(a.dueDate as bigint)}`, note: String(a.note ?? ""), tone: "neutral" };
    case "DebtorConfirmed":
      return { label: `Debtor confirmed revision ${String(a.revision)}`, tone: "good" };
    case "DebtorDisputed":
      return { label: `Debtor disputed revision ${String(a.revision)}`, note: String(a.reason ?? ""), tone: "bad" };
    case "ReviewClaimed":
      return { label: "Review claimed", tone: "neutral" };
    case "ReviewReleased":
      return { label: String(a.by).toLowerCase() === String(a.validator).toLowerCase() ? "Review released" : `Claim of ${who(a.validator)} released by admin`, tone: "neutral" };
    case "ChangesRequested":
      return { label: "Changes requested", note: String(a.note ?? ""), tone: "warn" };
    case "ApplicationApproved": {
      const p = (a.params ?? {}) as Record<string, number>;
      return {
        label: `Approved: PD ${formatBps(p.pdBps)}, LGD ${formatBps(p.lgdBps)}, max LTV ${formatBps(p.maxLtvBps)}`,
        note: a.debtorCheck ? `Debtor check: ${String(a.debtorCheck)}` : undefined,
        tone: "good",
      };
    }
    case "ApplicationRejected":
      return { label: "Rejected", note: String(a.reason ?? ""), tone: "bad" };
    case "ApplicationWithdrawn":
      return { label: "Withdrawn by issuer", tone: "warn" };
    case "ApplicationCancelled":
      return { label: "Cancelled by platform admin", note: String(a.reason ?? ""), tone: "bad" };
    case "ApplicationTokenized":
      return { label: `Tokenized as ${String(a.symbol)}: minted ${tok(a.supply)} to ${who(a.issuer)}`, tone: "good" };
    case "OrderPaid":
      return { label: a.curedFromGrace ? `Paid ${usd(a.amount)} during grace (cured); token settled` : `Debtor paid ${usd(a.amount)}; token settled`, tone: "good" };
    case "OrderSettledExternally":
      return { label: "Settlement reconciled (token settled outside the app)", tone: "good" };
    case "ApplicationWrittenOff":
      return { label: `Written off ${usd(a.faceAmount)}`, note: String(a.reason ?? ""), tone: "bad" };
    case "ApplicationExpired":
      return { label: "Expired (due date passed before tokenization)", tone: "warn" };
    case "StatusChanged": {
      const s = Number(a.status);
      if (s === 1) return { label: `Entered grace (ends ${formatDate(a.graceEndsAt as bigint, { time: true })})`, tone: "warn" };
      if (s === 0) return { label: "Cured (back to Active)", tone: "good" };
      if (s === 2) return { label: "Defaulted", tone: "bad" };
      if (s === 3) return { label: "Settled", tone: "good" };
      return undefined;
    }
    case "Redeemed":
      return { label: `${who(a.holder)} redeemed ${tok(a.tokens)} for ${usd(a.usdcPaid)}`, tone: "neutral" };
    case "ConfigSet": {
      const c = (a.cfg ?? {}) as Record<string, number>;
      return opts.firstConfig
        ? { label: `Risk params set: PD ${formatBps(c.pdBps)}, LGD ${formatBps(c.lgdBps)}`, tone: "neutral" }
        : { label: `Risk re-rated: PD ${formatBps(c.pdBps)}`, tone: "warn" };
    }
    case "Listed":
      return { label: `Listed ${tok(a.amount)} at ${formatUsdc(a.pricePerToken as bigint, 4)} by ${who(a.seller)} (#${String(a.id)})`, tone: "neutral" };
    case "Filled":
      return { label: `${who(a.buyer)} bought ${tok(a.amount)} for ${usd(a.usdcPaid)} (fair ${formatUsdc(a.fairValueAtFill as bigint, 4)})`, tone: "good" };
    case "Cancelled":
      return { label: `Listing #${String(a.id)} cancelled`, tone: "neutral" };
    case "Borrowed":
      return { label: `${who(a.user)} borrowed ${usd(a.usdc)} against ${tok(a.collateralAdded)} collateral`, tone: "neutral" };
    case "Repaid":
      return { label: `Loan of ${who(a.user)} repaid ${usd(a.usdc)}`, tone: "neutral" };
    case "AutoRepaid":
      return { label: `Dividends auto-repaid ${usd(a.usdc)} of ${who(a.user)}'s loan`, tone: "neutral" };
    case "Liquidated":
      return { label: `${who(a.liquidator)} liquidated ${who(a.user)}: repaid ${usd(a.repaid)}, seized ${tok(a.seized)}`, tone: "bad" };
    case "BadDebt":
      return { label: `Bad debt ${usd(a.amount)} on ${who(a.user)} (reserve covered ${usd(a.coveredByReserve)})`, tone: "bad" };
    case "CollateralSettled":
      return { label: `${who(a.user)} settled collateral: ${usd(a.paid)} redeemed, ${usd(a.debtRepaid)} repaid`, tone: "good" };
    case "CollateralWithdrawn":
      return { label: `${who(a.user)} withdrew ${tok(a.amount)} collateral`, tone: "neutral" };
    default:
      return undefined;
  }
}

/* ------------------------------------------------------------ timeline */

async function buildTimeline(
  client: PublicClient, chainId: number, d: Deployment, onboarding: Address, app: Application, all: readonly Application[],
): Promise<TimelineEntry[]> {
  const head = await client.getBlockNumber();
  // Public RPCs cap eth_getLogs at 200 blocks: start at the application's first submission when it is known.
  const from = await scanStartBlock(client, chainId, BigInt(d.deployBlock), head, firstSubmissionLowerBound(app, all));
  const events = await fetchAppEvents(client, onboarding, [app.id], from, head);
  if (app.token) events.push(...(await fetchTokenEvents(client, d, app.token, from, head)));
  events.sort(byBlockAndIndex);

  const needSender = events.filter((e) => !eventActor(e)).map((e) => e.txHash);
  const [senders, times] = await Promise.all([
    txSenders(client, chainId, needSender),
    blockTimestamps(client, events.map((e) => e.blockHash)),
  ]);
  const who = (v: unknown) => (typeof v === "string" ? personaOf(v, chainId) ?? shortAddr(v) : "?");
  let seenConfig = false;
  const out: TimelineEntry[] = [];
  for (const e of events) {
    const firstConfig = e.eventName === "ConfigSet" && !seenConfig;
    if (e.eventName === "ConfigSet") seenConfig = true;
    const desc = describeEvent(e, who, { firstConfig });
    if (!desc) continue;
    const actor = eventActor(e) ?? senders.get(e.txHash) ?? zeroAddress;
    out.push({
      key: `${e.txHash}-${e.logIndex}`,
      applicationId: app.id,
      kind: e.eventName,
      label: desc.label,
      note: desc.note || undefined,
      actor,
      actorPersona: personaOf(actor, chainId),
      blockNumber: e.blockNumber,
      logIndex: e.logIndex,
      txHash: e.txHash,
      timestamp: times.get(e.blockHash),
      tone: desc.tone,
    });
  }
  return out;
}

/** Full timeline of one application: onboarding events + joined token / risk / market / vault events, chain time. */
export function useApplicationTimeline(id: bigint | undefined): {
  entries: TimelineEntry[]; isLoading: boolean; error: Error | null; refetch: () => void;
} {
  const { deployment } = useDeployment();
  const { onboarding, chainId, isDeployed } = useOnboardingAddresses();
  const client = usePublicClient({ chainId });
  const { application: app } = useApplication(id);
  const { applications } = useApplications();
  const q = useQuery({
    queryKey: ["onboarding-timeline", chainId, onboarding, String(id), app?.state, app?.revision, app?.token],
    enabled: isDeployed && !!client && !!app,
    refetchInterval: EVENTS_POLL_MS,
    queryFn: () => buildTimeline(client as PublicClient, chainId, deployment, onboarding as Address, app as Application, applications),
  });
  return {
    entries: q.data ?? [],
    isLoading: isDeployed && id !== undefined && (q.isLoading || !app),
    error: q.error,
    refetch: () => void q.refetch(),
  };
}

/** Final outcome of prior applications (for the re-shopping history): terminal event, actor, reason, state before. */
export type PriorOutcome = { id: bigint; eventName?: string; actor?: Address; reason?: string; stateBefore?: "Submitted" | "InReview" | "ChangesRequested" | "Approved" };

export function usePriorOutcomes(ids: bigint[]): { outcomes: Map<bigint, PriorOutcome>; isLoading: boolean } {
  const { deployment } = useDeployment();
  const { onboarding, chainId, isDeployed } = useOnboardingAddresses();
  const client = usePublicClient({ chainId });
  const { byId, applications } = useApplications();
  const key = ids.map(String).join(",");
  const q = useQuery({
    queryKey: ["onboarding-prior-outcomes", chainId, onboarding, key],
    enabled: isDeployed && !!client && ids.length > 0,
    refetchInterval: EVENTS_POLL_MS,
    queryFn: async () => {
      const c = client as PublicClient;
      const head = await c.getBlockNumber();
      // Earliest first-submission bound across the ids; any unknown id means we cannot narrow.
      const bounds = ids.map((i) => {
        const a = byId.get(i);
        return a ? firstSubmissionLowerBound(a, applications) : undefined;
      });
      const earliest = bounds.every((b) => b !== undefined)
        ? bounds.reduce<bigint | undefined>((m, b) => (m === undefined || (b as bigint) < m ? (b as bigint) : m), undefined)
        : undefined;
      const from = await scanStartBlock(c, chainId, BigInt(deployment.deployBlock), head, earliest);
      const events = (await fetchAppEvents(c, onboarding as Address, ids, from, head)).sort(byBlockAndIndex);
      const out = new Map<bigint, PriorOutcome>();
      for (const id of ids) {
        const mine = events.filter((e) => e.args.id === id);
        let state: PriorOutcome["stateBefore"] = "Submitted";
        const o: PriorOutcome = { id };
        for (const e of mine) {
          switch (e.eventName) {
            case "ApplicationSubmitted": case "ApplicationResubmitted": case "ReviewReleased": state = "Submitted"; break;
            case "ReviewClaimed": state = "InReview"; break;
            case "ChangesRequested": state = "ChangesRequested"; break;
            case "ApplicationApproved": state = "Approved"; break;
            case "ApplicationRejected": case "ApplicationWithdrawn": case "ApplicationCancelled": case "ApplicationExpired":
              o.eventName = e.eventName;
              o.actor = eventActor(e);
              o.reason = typeof e.args.reason === "string" ? e.args.reason : undefined;
              o.stateBefore = state;
              break;
          }
        }
        out.set(id, o);
      }
      return out;
    },
  });
  return { outcomes: q.data ?? new Map(), isLoading: ids.length > 0 && isDeployed && q.isLoading };
}

/** Latest dispute reason for an application's current revision (C32 message on the Approve button). */
export function useDisputeReason(app: Application | undefined): string | undefined {
  const { deployment } = useDeployment();
  const { onboarding, chainId, isDeployed } = useOnboardingAddresses();
  const client = usePublicClient({ chainId });
  const enabled = isDeployed && !!client && app?.debtorStatus === "Disputed";
  const q = useQuery({
    queryKey: ["onboarding-dispute", chainId, onboarding, String(app?.id), app?.revision],
    enabled,
    queryFn: async () => {
      const c = client as PublicClient;
      const head = await c.getBlockNumber();
      // The dispute of the current revision can only follow the latest submit of that revision.
      const from = await scanStartBlock(c, chainId, BigInt(deployment.deployBlock), head, currentRevisionStartTimestamp(app as Application));
      const events = await fetchAppEvents(c, onboarding as Address, [(app as Application).id], from, head);
      const hit = events
        .filter((e) => e.eventName === "DebtorDisputed" && Number(e.args.revision) === (app as Application).revision)
        .sort(byBlockAndIndex)
        .pop();
      return typeof hit?.args.reason === "string" ? hit.args.reason : "";
    },
  });
  return enabled ? q.data || undefined : undefined;
}

/* ------------------------------------------------------- notifications */

const storageKey = (chainId: number, address: string) => `rwa:notif:${chainId}:${address.toLowerCase()}`;

/** Per-viewer read marker in localStorage; falls back to memory when storage is unavailable (private mode). */
function readSeen(key: string): bigint {
  try {
    const v = window.localStorage.getItem(key);
    return v && /^\d+$/.test(v) ? BigInt(v) : 0n;
  } catch {
    // Storage blocked: everything shows as unread, which is the documented fallback (spec 4.3).
    return 0n;
  }
}
function writeSeen(key: string, value: bigint): boolean {
  try {
    window.localStorage.setItem(key, value.toString());
    return true;
  } catch {
    // Storage blocked: the caller keeps the marker in memory for this session.
    return false;
  }
}

type NotifPlan = {
  me: Address; ids: bigint[]; isAdmin: boolean; isValidator: boolean;
  myIssuerApps: Set<bigint>; myDebtorApps: Set<bigint>; tokens: Address[];
};

async function fetchNotificationEvents(client: PublicClient, d: Deployment, onboarding: Address, plan: NotifPlan): Promise<ParsedEvent[]> {
  const head = await client.getBlockNumber();
  const from = BigInt(d.deployBlock);
  const obAbi = assetOnboardingAbi as Abi;
  const out = await fetchAppEvents(client, onboarding, plan.ids, from, head);
  const issuerTopics: TopicFilter[] = [[topic0(obAbi, "IssuerStatusChanged"), topicOf(plan.me)]];
  if (plan.isAdmin) issuerTopics.push([topic0(obAbi, "IssuerApplied")]);
  issuerTopics.push([topic0(obAbi, "RoleRevoked"), VALIDATOR_ROLE, topicOf(plan.me)]);
  for (const topics of issuerTopics) {
    out.push(...parse("onboarding", obAbi, await getLogsChunked(client, { address: onboarding, topics, fromBlock: from, toBlock: head })));
  }
  // Fills on my listings of onboarded tokens.
  if (plan.tokens.length > 0) {
    const mAbi = rWAMarketplaceAbi as Abi;
    const listed = parse("market", mAbi, await getLogsChunked(client, {
      address: d.RWAMarketplace, topics: [topic0(mAbi, "Listed"), null, topicOf(plan.me), plan.tokens.map((t) => topicOf(t))], fromBlock: from, toBlock: head,
    }));
    for (const group of chunk(listed.map((e) => e.args.id as bigint), ID_BATCH)) {
      out.push(...parse("market", mAbi, await getLogsChunked(client, {
        address: d.RWAMarketplace, topics: [topic0(mAbi, "Filled"), group.map((id) => topicOf(id))], fromBlock: from, toBlock: head,
      })));
    }
  }
  const times = await blockTimestamps(client, out.map((e) => e.blockHash));
  return out.map((e) => ({ ...e, timestamp: times.get(e.blockHash) })) as ParsedEvent[];
}

/** Recipient rules of spec 4.3 for one event; undefined = not for this wallet. */
function notificationFor(e: ParsedEvent & { timestamp?: bigint }, plan: NotifPlan, claimedByMe: Set<bigint>, chainId: number): Omit<Notification, "unread"> | undefined {
  const actor = eventActor(e);
  if (actor && actor.toLowerCase() === plan.me.toLowerCase()) return undefined; // never notify my own actions
  const who = (v: unknown) => (typeof v === "string" ? personaOf(v, chainId) ?? shortAddr(v) : "?");
  const id = typeof e.args.id === "bigint" ? e.args.id : undefined;
  const base = { key: `${e.txHash}-${e.logIndex}`, blockNumber: e.blockNumber, timestamp: (e as { timestamp?: bigint }).timestamp };
  const appHref = id !== undefined ? `/journey/${id}` : "/journey";
  const isIssuerApp = id !== undefined && plan.myIssuerApps.has(id);
  const isDebtorApp = id !== undefined && plan.myDebtorApps.has(id);
  const mine = id !== undefined && claimedByMe.has(id);
  const n = (label: string, actionNeeded = false, href = appHref) => ({ ...base, applicationId: id, label, href, actionNeeded });

  switch (e.eventName) {
    case "IssuerStatusChanged": {
      const status = ISSUER_STATUSES[Number(e.args.status)] ?? "None";
      return { ...base, label: `Your issuer status is now ${status}${e.args.reason ? `: ${String(e.args.reason)}` : ""}`, href: "/issuer", actionNeeded: false };
    }
    case "IssuerApplied":
      return plan.isAdmin ? { ...base, label: `${String(e.args.companyName)} applied as issuer`, href: "/admin#onboarding", actionNeeded: true } : undefined;
    case "RoleRevoked":
      return { ...base, label: "Your VALIDATOR_ROLE was revoked", href: "/review", actionNeeded: false };
    case "Filled":
      return { ...base, label: `${who(e.args.buyer)} bought ${formatToken(e.args.amount as bigint)} from your listing #${String(e.args.id)} for ${formatUsdc(e.args.usdcPaid as bigint)}`, href: "/issuer", actionNeeded: false };
  }
  if (id === undefined) return undefined;
  const ref = `#${id}`;
  switch (e.eventName) {
    case "ApplicationSubmitted":
      if (isDebtorApp) return n(`${ref}: work order submitted naming you as debtor; confirm or dispute`, true, `/debtor?app=${id}`);
      if (plan.isValidator) return n(`${ref}: new application in the review queue`, true, `/review?app=${id}`);
      return undefined;
    case "ApplicationResubmitted":
      if (isDebtorApp) return n(`${ref}: revision ${String(e.args.revision)} needs your response`, true, `/debtor?app=${id}`);
      if (plan.isValidator) return n(`${ref}: resubmitted (revision ${String(e.args.revision)})`, true, `/review?app=${id}`);
      return undefined;
    case "DebtorConfirmed":
    case "DebtorDisputed": {
      const verb = e.eventName === "DebtorConfirmed" ? "confirmed" : "disputed";
      if (isIssuerApp || (plan.isValidator && mine)) return n(`${ref}: debtor ${verb} revision ${String(e.args.revision)}`);
      return undefined;
    }
    case "ReviewClaimed":
      return isIssuerApp ? n(`${ref}: claimed for review by ${who(e.args.validator)}`) : undefined;
    case "ReviewReleased":
      return plan.isValidator && String(e.args.validator).toLowerCase() === plan.me.toLowerCase()
        ? n(`${ref}: your claim was released by an admin`) : undefined;
    case "ChangesRequested":
      return isIssuerApp ? n(`${ref}: changes requested: ${String(e.args.note)}`, true, `/issuer?app=${id}`) : undefined;
    case "ApplicationApproved":
      if (isIssuerApp) return n(`${ref}: approved; ready to tokenize`, true, `/issuer?app=${id}`);
      if (isDebtorApp) return n(`${ref}: approved by the validation desk`);
      if (plan.isAdmin) return n(`${ref}: approved; ready to tokenize`);
      return undefined;
    case "ApplicationRejected":
      return isIssuerApp ? n(`${ref}: rejected: ${String(e.args.reason)}`) : undefined;
    case "ApplicationWithdrawn":
      return plan.isValidator && mine ? n(`${ref}: withdrawn by the issuer`) : undefined;
    case "ApplicationCancelled":
      return isIssuerApp || (plan.isValidator && mine) ? n(`${ref}: cancelled by the platform admin: ${String(e.args.reason)}`) : undefined;
    case "ApplicationExpired":
      return isIssuerApp ? n(`${ref}: expired`) : undefined;
    case "ApplicationTokenized":
      return isIssuerApp || isDebtorApp ? n(`${ref}: tokenized as ${String(e.args.symbol)}`) : undefined;
    case "OrderPaid":
      return isIssuerApp ? n(`${ref}: debtor paid ${formatUsdc(e.args.amount as bigint)}; token settled`) : undefined;
    case "OrderSettledExternally":
      return isIssuerApp ? n(`${ref}: settlement reconciled`) : undefined;
    case "ApplicationWrittenOff":
      return isIssuerApp ? n(`${ref}: written off`) : undefined;
    default:
      return undefined;
  }
}

/** Notifications for the connected wallet (spec 4.3), newest first; derived "action needed" items on top. */
export function useNotifications(): { items: Notification[]; unreadCount: number; markAllRead: () => void; isLoading: boolean } {
  const { address } = useAccount();
  const { deployment } = useDeployment();
  const { onboarding, chainId, isDeployed } = useOnboardingAddresses();
  const client = usePublicClient({ chainId });
  const roles = useOnboardingRoles();
  const { applications } = useApplications();
  const { now } = useChainTime();

  const plan = useMemo<NotifPlan | undefined>(() => {
    if (!address) return undefined;
    const me = address.toLowerCase();
    const all = roles.isValidator || roles.isOnboardingAdmin;
    const myIssuerApps = new Set(applications.filter((a) => a.issuer.toLowerCase() === me).map((a) => a.id));
    const myDebtorApps = new Set(applications.filter((a) => a.debtor.toLowerCase() === me).map((a) => a.id));
    const ids = applications
      .filter((a) => all || myIssuerApps.has(a.id) || myDebtorApps.has(a.id) || a.validator?.toLowerCase() === me || a.approvedBy?.toLowerCase() === me)
      .map((a) => a.id);
    const tokens = applications.filter((a) => myIssuerApps.has(a.id) && a.token).map((a) => a.token as Address);
    return { me: address, ids, isAdmin: roles.isOnboardingAdmin, isValidator: roles.isValidator, myIssuerApps, myDebtorApps, tokens };
  }, [address, applications, roles.isOnboardingAdmin, roles.isValidator]);

  const q = useQuery({
    queryKey: ["onboarding-notifications", chainId, onboarding, address, plan?.ids.join(","), plan?.isAdmin, plan?.isValidator, plan?.tokens.join(",")],
    enabled: isDeployed && !!client && !!plan,
    refetchInterval: EVENTS_POLL_MS,
    queryFn: () => fetchNotificationEvents(client as PublicClient, deployment, onboarding as Address, plan as NotifPlan),
  });

  // Derived (state-based) items need token statuses and claimer roles.
  const tokenApps = useMemo(() => applications.filter((a) => a.state === "Tokenized" && a.token), [applications]);
  const claimed = useMemo(() => applications.filter((a) => a.state === "InReview" && a.validator), [applications]);
  const calls = useMemo<ReadCall[]>(() => [
    ...tokenApps.map((a) => ({ address: a.token as Address, abi: rWAAssetTokenAbi as Abi, functionName: "status", chainId })),
    ...claimed.map((a) => ({ address: onboarding ?? zeroAddress, abi: assetOnboardingAbi as Abi, functionName: "hasRole", args: [VALIDATOR_ROLE, a.validator], chainId })),
  ], [tokenApps, claimed, onboarding, chainId]);
  const reads = useReadContracts({ contracts: calls, allowFailure: true, query: { enabled: isDeployed && !!address && calls.length > 0, refetchInterval: POLL_MS } });

  const [seen, setSeen] = useState<bigint>(0n);
  const key = address ? storageKey(chainId, address) : undefined;
  useEffect(() => {
    setSeen(key ? readSeen(key) : 0n);
  }, [key]);

  const items = useMemo<Notification[]>(() => {
    if (!plan) return [];
    const claimedByMe = new Set<bigint>();
    for (const e of q.data ?? []) {
      if (e.eventName === "ReviewClaimed" && String(e.args.validator).toLowerCase() === plan.me.toLowerCase()) claimedByMe.add(e.args.id as bigint);
    }
    const events: Notification[] = [];
    for (const e of q.data ?? []) {
      const n = notificationFor(e, plan, claimedByMe, chainId);
      if (n) events.push({ ...n, unread: n.blockNumber > seen });
    }
    events.sort((x, y) => (x.blockNumber === y.blockNumber ? 0 : x.blockNumber > y.blockNumber ? -1 : 1));

    const derived: Notification[] = [];
    const d = (reads.data ?? []) as readonly CallResult[];
    const me = plan.me.toLowerCase();
    const push = (k: string, id: bigint, label: string, href: string) =>
      derived.push({ key: `derived:${k}:${id}`, applicationId: id, label, href, blockNumber: 0n, unread: false, actionNeeded: true });
    tokenApps.forEach((a, i) => {
      const status = pick<number>(d, i);
      if (status === undefined || now === undefined) return;
      const s = Number(status);
      const sym = tokenSymbolOf(a.id);
      if (a.debtor.toLowerCase() === me && (s === 0 || s === 1) && now >= a.dueDate)
        push("due", a.id, s === 1 ? `${sym} is in grace: pay now to cure` : `${sym} is due: pay ${formatUsdc(a.faceAmount)}`, `/debtor?app=${a.id}`);
      if (plan.isAdmin) {
        if (s === 0 && now >= a.dueDate) push("overdue", a.id, `${sym} is overdue and unpaid`, "/admin#onboarding");
        if (s === 3) push("reconcile", a.id, `${sym} settled outside the app: reconcile`, `/journey/${a.id}`);
        if (s === 2) push("writeoff", a.id, `${sym} defaulted, not written off`, "/admin#onboarding");
      }
    });
    if (plan.isAdmin && now !== undefined) {
      for (const a of applications) if (OPEN_STATES.includes(a.state) && now >= a.dueDate) push("expirable", a.id, `#${a.id} is past its due date: can be expired`, `/journey/${a.id}`);
      claimed.forEach((a, i) => {
        if (pick<boolean>(d, tokenApps.length + i) === false) push("stale-claim", a.id, `#${a.id} is claimed by a non-validator: release the claim`, "/admin#onboarding");
      });
    }
    return [...derived, ...events];
  }, [plan, q.data, seen, chainId, reads.data, tokenApps, claimed, applications, now]);

  const unreadCount = items.filter((i) => i.unread).length;
  const markAllRead = useCallback(() => {
    const max = items.reduce((m, i) => (i.blockNumber > m ? i.blockNumber : m), seen);
    if (key) writeSeen(key, max);
    setSeen(max);
  }, [items, key, seen]);

  return { items, unreadCount, markAllRead, isLoading: isDeployed && !!address && q.isLoading };
}

/* ------------------------------------------------------------- role holders */

/**
 * Current holders per role target, replayed from RoleGranted / RoleRevoked logs (AccessControl is not enumerable).
 * Targets: onboarding VALIDATOR / DEFAULT_ADMIN, registry KYC_ADMIN, risk RISK_ADMIN / PRICE_FEEDER, and
 * OPERATOR / DEFAULT_ADMIN on every onboarded token.
 */
export function useRoleHolders(): { holders: { target: RoleTarget; accounts: Address[] }[]; isLoading: boolean; error: Error | null } {
  const { deployment } = useDeployment();
  const { onboarding, chainId, isDeployed } = useOnboardingAddresses();
  const client = usePublicClient({ chainId });
  const { applications } = useApplications();
  const tokens = useMemo(
    () => applications.filter((a) => a.token).map((a) => ({ token: a.token as Address, symbol: tokenSymbolOf(a.id) })).reverse(),
    [applications],
  );

  const q = useQuery({
    queryKey: ["onboarding-role-holders", chainId, onboarding, tokens.map((t) => t.token).join(",")],
    enabled: isDeployed && !!client,
    refetchInterval: EVENTS_POLL_MS,
    queryFn: async () => {
      const c = client as PublicClient;
      const head = await c.getBlockNumber();
      const from = BigInt(deployment.deployBlock);
      const targets: { target: RoleTarget; address: Address; abi: Abi }[] = [
        { target: { contract: "AssetOnboarding", role: "VALIDATOR_ROLE" }, address: onboarding as Address, abi: assetOnboardingAbi as Abi },
        { target: { contract: "AssetOnboarding", role: "DEFAULT_ADMIN_ROLE" }, address: onboarding as Address, abi: assetOnboardingAbi as Abi },
        { target: { contract: "ComplianceRegistry", role: "KYC_ADMIN" }, address: deployment.ComplianceRegistry, abi: complianceRegistryAbi as Abi },
        { target: { contract: "RiskEngine", role: "RISK_ADMIN" }, address: deployment.RiskEngine, abi: riskEngineAbi as Abi },
        { target: { contract: "RiskEngine", role: "PRICE_FEEDER" }, address: deployment.RiskEngine, abi: riskEngineAbi as Abi },
        ...tokens.flatMap((t) => [
          { target: { contract: "Token", token: t.token, symbol: t.symbol, role: "OPERATOR_ROLE" } as RoleTarget, address: t.token, abi: rWAAssetTokenAbi as Abi },
          { target: { contract: "Token", token: t.token, symbol: t.symbol, role: "DEFAULT_ADMIN_ROLE" } as RoleTarget, address: t.token, abi: rWAAssetTokenAbi as Abi },
        ]),
      ];
      const granted = topic0(assetOnboardingAbi as Abi, "RoleGranted");
      const revoked = topic0(assetOnboardingAbi as Abi, "RoleRevoked");
      return Promise.all(
        targets.map(async ({ target, address, abi }) => {
          const role = ROLE_HASHES[target.role];
          const logs = await getLogsChunked(c, { address, topics: [[granted, revoked], role], fromBlock: from, toBlock: head });
          const holders = new Map<string, Address>();
          for (const e of parse("onboarding", abi, logs).sort(byBlockAndIndex)) {
            const acct = getAddress(String(e.args.account));
            if (e.eventName === "RoleGranted") holders.set(acct.toLowerCase(), acct);
            else if (e.eventName === "RoleRevoked") holders.delete(acct.toLowerCase());
          }
          return { target, accounts: [...holders.values()] };
        }),
      );
    },
  });

  return { holders: q.data ?? [], isLoading: isDeployed && q.isLoading, error: q.error };
}

