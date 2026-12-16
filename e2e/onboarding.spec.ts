/**
 * Asset onboarding journey (docs/ONBOARDING-SPEC.md 7 and 8.4), driven through the real UI.
 *
 * Personas (anvil default accounts; public test addresses, local chain only):
 *   0 Platform admin / operator, 1 Wallet A (investor / borrower), 2 Wallet B (lender / liquidator),
 *   3 Harbor Metalworks Ltd (issuer), 4 Summit Construction Co (debtor), 5 Platform validation desk (validator).
 *
 * The file does not assume a fresh chain: it finds applications by reference, uses balance deltas, and B supplies
 * its own liquidity. It runs after demo.spec.ts in the same e2e/run.sh invocation (alphabetical order) or alone
 * (`e2e/run.sh onboarding.spec.ts`). `cast` is used for READ assertions, chain-time warps (evm_increaseTime) and the
 * GOLD-1G price refresh after a warp (the price is stale after 24 h of chain time).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";

import { injectWallet } from "./wallet";

const RPC = process.env.RPC_URL ?? "http://127.0.0.1:8545";
const SHOTS = path.join(__dirname, "screenshots", "onboarding");
mkdirSync(SHOTS, { recursive: true });

/* ------------------------------------------------------------------ chain (cast) */

const env = { ...process.env, PATH: `${homedir()}/.foundry/bin:${process.env.PATH ?? ""}` };
function cast(args: string[]): string {
  return execFileSync("cast", [...args, "--rpc-url", RPC], { env, encoding: "utf8" }).trim();
}
const big = (out: string) => BigInt(out.split("\n")[0].split(/\s+/)[0]);
const callBig = (to: string, sig: string, ...args: string[]) => big(cast(["call", to, sig, ...args]));

const dep = JSON.parse(readFileSync(path.join(__dirname, "..", "deployments", "31337.json"), "utf8")) as Record<string, string>;
const USDC = dep.MockUSDC;
const ONB = dep.AssetOnboarding;
const VAULT = dep.DefiLendingVault;
const RISK = dep.RiskEngine;
const REGISTRY = dep.ComplianceRegistry;

// anvil default accounts 0-5 (public test addresses; anvil signs for them, no key reaches the browser)
const ADDR = {
  admin: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  A: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  B: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
  issuer: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
  debtor: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
  validator: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
} as const;

const E6 = 1_000_000n;
const E18 = 10n ** 18n;
const usd = (n: bigint) => Number(n) / 1e6;

const usdcOf = (a: string) => callBig(USDC, "balanceOf(address)(uint256)", a);
const isVerified = (a: string) => cast(["call", REGISTRY, "isVerified(address)(bool)", a]) === "true";
const isActiveIssuer = (a: string) => cast(["call", ONB, "isActiveIssuer(address)(bool)", a]) === "true";
const chainNow = () => BigInt(cast(["block", "latest", "--field", "timestamp"]));

/** ABI words of an eth_call result (32-byte hex chunks). */
function words(raw: string): string[] {
  const h = raw.replace(/^0x/, "");
  return Array.from({ length: h.length / 64 }, (_, i) => h.slice(i * 64, i * 64 + 64));
}
const APP_STATES = ["None", "Submitted", "InReview", "ChangesRequested", "Approved", "Rejected", "Withdrawn", "Cancelled", "Tokenized", "Repaid", "WrittenOff", "Expired"] as const;
type AppStateName = (typeof APP_STATES)[number];
/** getApplication(id) returns a dynamic tuple: word 0 is its offset, tuple field k is word k + 1. */
function appField(id: bigint, k: number): string {
  return words(cast(["call", ONB, "getApplication(uint256)", id.toString()]))[k + 1];
}
const appState = (id: bigint): AppStateName => APP_STATES[Number(BigInt(`0x${appField(id, 5)}`))];
const appRevision = (id: bigint) => Number(BigInt(`0x${appField(id, 7)}`));
const appToken = (id: bigint) => `0x${appField(id, 25).slice(24)}`;
/** IssuerProfile tuple: status, appliedAt, decidedAt, profileHash, exposure, limitOverride, writtenOff, companyName */
const issuerExposure = (a: string) => BigInt(`0x${words(cast(["call", ONB, "getIssuer(address)", a]))[5]}`);
const issuerWrittenOff = (a: string) => BigInt(`0x${words(cast(["call", ONB, "getIssuer(address)", a]))[7]}`);
const tokenStatus = (token: string) => Number(callBig(token, "status()(uint8)"));
const tokenBal = (token: string, a: string) => callBig(token, "balanceOf(address)(uint256)", a);

/** Application id currently holding the reference lock for (debtor, ref); 0 when none. */
function appIdByRef(debtor: string, ref: string): bigint {
  const key = cast(["call", ONB, "refKeyOf(address,string)(bytes32)", debtor, ref]);
  return callBig(ONB, "refKeyOwner(bytes32)(uint256)", key);
}

/** Advance anvil chain time (affects every wallet) and refresh the GOLD-1G spot so it is not stale. */
function warp(seconds: number) {
  cast(["rpc", "evm_increaseTime", String(seconds)]);
  cast(["rpc", "evm_mine"]);
  const spot = cast(["call", RISK, "spot(address)(uint256,uint256)", dep.GOLD_1G]).split("\n")[0].split(/\s+/)[0];
  cast(["send", RISK, "setPrice(address,uint256)", dep.GOLD_1G, spot, "--unlocked", "--from", ADDR.admin]);
}

/* ------------------------------------------------------------------ documents */

// Unique per run so document locks from an earlier run on the same chain never collide.
const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const UID_PLACEHOLDER = "UID-000000000000000000000000";
function pdf(fixture: "work-order.pdf" | "company-profile.pdf", tag: string) {
  const base = readFileSync(path.join(__dirname, "fixtures", fixture), "latin1");
  // Same length as the placeholder, so the PDF's xref offsets stay valid.
  const uid = `UID-${`${RUN}-${tag}`.replace(/[^A-Z0-9-]/g, "").padEnd(24, "0").slice(0, 24)}`;
  return { name: `${tag.toLowerCase()}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(base.replace(UID_PLACEHOLDER, uid), "latin1") };
}

/* ------------------------------------------------------------------ UI helpers */

type Wallet = { ctx: BrowserContext; page: Page; errors: string[]; name: string; addr: string };

async function newWallet(browser: Browser, name: string, addr: string): Promise<Wallet> {
  const ctx = await browser.newContext();
  await injectWallet(ctx, addr, RPC);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`[${name}] ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`[${name}] [pageerror] ${e.message}`));
  return { ctx, page, errors, name, addr };
}

/** Navigate (full load) and wait until the injected wallet is connected (address in the header). */
async function go(w: Wallet, route: string) {
  await w.page.goto(route);
  const short = w.addr.slice(-4);
  const header = w.page.locator("header");
  const connected = await header
    .getByText(new RegExp(short, "i"))
    .first()
    .waitFor({ timeout: 8_000 })
    .then(() => true, () => false);
  if (!connected) {
    await header.getByRole("button", { name: /connect wallet/i }).click();
    await w.page.getByRole("dialog").getByRole("button", { name: /browser wallet|e2e anvil wallet/i }).first().click();
  }
  await expect(header.getByText(new RegExp(short, "i")).first()).toBeVisible({ timeout: 20_000 });
}

/** Select an Admin console tab (the console opens on Onboarding; navigation resets it; inactive panels unmount). */
async function adminTab(page: Page, name: "Onboarding" | "Assets" | "Risk" | "Treasury" | "Runbook") {
  await page.getByRole("tab", { name: new RegExp("^" + name) }).click();
}
/** Select a Market tab (opens on Order book; navigation resets it; inactive panels unmount). */
async function marketTab(page: Page, name: "Order book" | "Assets" | "Sell") {
  await page.getByRole("tab", { name: new RegExp("^" + name) }).click();
}
/** Select a Vault tab (opens on Lend; navigation resets it; inactive panels unmount). */
async function vaultTab(page: Page, name: "Lend" | "Borrow" | "Your positions" | "Liquidations") {
  await page.getByRole("tab", { name: new RegExp("^" + name) }).click();
}

const toasts = (page: Page) => page.locator("[data-sonner-toast]");

/** Click, then wait for the sonner toast "<label>: confirmed" (fails fast on a new "failed" toast). */
async function clickAndConfirm(page: Page, click: () => Promise<void>, label: RegExp) {
  const confirmed = toasts(page).filter({ hasText: label }).filter({ hasText: /confirmed/ });
  // A confirmed toast from an earlier action with the same label must not satisfy this one.
  await expect(confirmed).toHaveCount(0, { timeout: 15_000 });
  const failed = toasts(page).filter({ hasText: /failed/i });
  const failedBefore = await failed.count();
  await click();
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if ((await confirmed.count()) > 0) return;
    if ((await failed.count()) > failedBefore) {
      throw new Error(`tx failed while waiting for ${label}: ${(await failed.last().innerText()).replace(/\n/g, " | ")}`);
    }
    await page.waitForTimeout(250);
  }
  throw new Error(`timed out waiting for confirmed toast ${label}`);
}

async function shot(page: Page, name: string) {
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    if (document.getElementById("e2e-shot-style")) return;
    const el = document.createElement("style");
    el.id = "e2e-shot-style";
    el.textContent = "header{position:static !important}";
    document.head.appendChild(el);
  });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

const card = (scope: Page | Locator, title: RegExp | string) => scope.locator("[data-slot=card]").filter({ hasText: title }).last();
const afterLabel = (scope: Page | Locator, label: string) =>
  scope.getByText(label, { exact: true }).first().locator("xpath=following-sibling::*[1]");
const num = (s: string): number => Number.parseFloat(s.replace(/[$,%\s]/g, "").replace(/[^\d.\-]/g, ""));
const navLink = (page: Page, label: string) => page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: label, exact: true });

/** Self-attest (testnet) if needed, and top up USDC from the faucet when below `minUsdc`. */
async function ensureKycAndUsdc(w: Wallet, minUsdc = 0n) {
  const needKyc = !isVerified(w.addr);
  const needUsdc = usdcOf(w.addr) < minUsdc;
  if (!needKyc && !needUsdc) return;
  await go(w, "/onboarding");
  if (needKyc) {
    await clickAndConfirm(w.page, () => w.page.getByRole("button", { name: "Testnet self-attest" }).click(), /Self-attest \(testnet\)/);
    expect(isVerified(w.addr)).toBe(true);
  }
  if (needUsdc) {
    await clickAndConfirm(w.page, () => w.page.getByRole("button", { name: "Get test USDC" }).click(), /Mint test USDC/);
    expect(usdcOf(w.addr)).toBeGreaterThanOrEqual(minUsdc);
  }
}

type Order = { ref: string; amount: number; days: number; debtor?: string; debtorName?: string; doc: ReturnType<typeof pdf> };

/** Fill the issuer's "New work order" form (does not submit). */
async function fillWorkOrder(p: Page, o: Order) {
  const f = p.getByTestId("work-order-form");
  await f.getByLabel("Debtor company name", { exact: true }).fill(o.debtorName ?? "Summit Construction Co");
  await f.getByLabel("Debtor wallet", { exact: true }).fill(o.debtor ?? ADDR.debtor);
  await f.getByLabel("Work-order reference", { exact: true }).fill(o.ref);
  await f.getByLabel("Face amount", { exact: true }).fill(String(o.amount));
  await f.getByLabel("Due in (days)", { exact: true }).fill(String(o.days));
  await f.locator('input[type="file"]').setInputFiles(o.doc);
  await expect(f.getByTestId("document-uploaded")).toBeVisible({ timeout: 20_000 });
  return f;
}

/** Issuer submits a work order through the UI and returns its application id. */
async function submitOrder(w: Wallet, o: Order): Promise<bigint> {
  await go(w, "/issuer");
  const f = await fillWorkOrder(w.page, o);
  const btn = f.getByRole("button", { name: "Submit work order" });
  await expect(btn).toBeEnabled({ timeout: 20_000 });
  await clickAndConfirm(w.page, () => btn.click(), /Submit work order/);
  const id = appIdByRef(o.debtor ?? ADDR.debtor, o.ref);
  expect(id, `application for ${o.ref}`).toBeGreaterThan(0n);
  expect(appState(id)).toBe("Submitted");
  return id;
}

/** Debtor confirms the exact terms of the current revision. */
async function debtorConfirm(w: Wallet, id: bigint) {
  await go(w, `/debtor?app=${id}`);
  const c = w.page.getByTestId(`app-${id}`);
  await c.getByRole("button", { name: "Confirm work order" }).click();
  const dlg = w.page.getByRole("dialog");
  await dlg.getByRole("checkbox").check();
  await clickAndConfirm(w.page, () => dlg.getByRole("button", { name: "Confirm work order" }).click(), /Confirm work order/);
  await expect(c.getByTestId("debtor-status")).toHaveAttribute("data-status", "Confirmed");
}

const detail = (p: Page, id: bigint) => p.getByTestId(`review-detail-${id}`);

/** Validator opens the review detail and claims. */
async function validatorClaim(w: Wallet, id: bigint) {
  await go(w, `/review?app=${id}`);
  const d = detail(w.page, id);
  await clickAndConfirm(w.page, () => d.getByRole("button", { name: "Claim", exact: true }).click(), /Claim review/);
  await expect(d.getByTestId("app-state")).toHaveText("InReview");
}

/** Validator approves with the default risk params and a debtor-check note. */
async function validatorApprove(w: Wallet, id: bigint) {
  const d = detail(w.page, id);
  await expect(d.getByRole("button", { name: "Approve", exact: true })).toBeEnabled({ timeout: 20_000 });
  await d.getByRole("button", { name: "Approve", exact: true }).click();
  const dlg = w.page.getByRole("dialog");
  await dlg.getByLabel(/Debtor identity verified off-chain/).check();
  await dlg.getByLabel("Debtor check note", { exact: true }).fill("Called Summit AP desk; PO confirmed");
  await clickAndConfirm(w.page, () => dlg.getByRole("button", { name: "Approve application" }).click(), /Approve application/);
  expect(appState(id)).toBe("Approved");
}

/** Reason dialogs (request changes / reject / cancel / suspend / write off): trigger, fill, confirm. */
async function reasonAction(page: Page, scope: Locator, trigger: string, action: string, reason: string, toast: RegExp) {
  await scope.getByRole("button", { name: trigger, exact: true }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByRole("textbox").fill(reason);
  await clickAndConfirm(page, () => dlg.getByRole("button", { name: action, exact: true }).click(), toast);
  await expect(dlg).toHaveCount(0);
}

async function issuerTokenize(w: Wallet, id: bigint): Promise<string> {
  await go(w, `/issuer?app=${id}`);
  const c = w.page.getByTestId(`app-${id}`);
  await clickAndConfirm(w.page, () => c.getByRole("button", { name: "Tokenize", exact: true }).click(), /^Tokenize/);
  expect(appState(id)).toBe("Tokenized");
  return appToken(id);
}

/** Issuer lists `amount` WO-n at `price` (approve, then list). */
async function issuerList(w: Wallet, id: bigint, amount: number, price: string) {
  const sym = `WO-${id}`;
  await go(w, `/issuer?app=${id}`);
  const panel = w.page.getByTestId(`list-${sym}`);
  await panel.getByLabel(`Amount (${sym})`, { exact: true }).fill(String(amount));
  await panel.getByLabel("Price per token", { exact: true }).fill(price);
  await clickAndConfirm(w.page, () => panel.getByRole("button", { name: `Approve ${sym}` }).click(), new RegExp(`Approve ${sym} \\(1/2\\)`));
  const list = panel.getByRole("button", { name: "List on marketplace" });
  await expect(list).toBeEnabled();
  await clickAndConfirm(w.page, () => list.click(), /List on marketplace \(2\/2\)/);
}

/** Buyer buys `amount` from the WO-n listing on the Market. */
async function buy(w: Wallet, id: bigint, amount: number) {
  const sym = `WO-${id}`;
  await go(w, "/market");
  const row = w.page.getByRole("row").filter({ hasText: sym }).filter({ has: w.page.getByRole("button", { name: "Buy" }) }).first();
  await expect(row.getByRole("button", { name: "Buy" })).toBeEnabled({ timeout: 20_000 });
  await row.getByRole("button", { name: "Buy" }).click();
  const dlg = w.page.getByRole("dialog");
  await dlg.getByLabel(new RegExp(`Amount \\(${sym}\\)`)).fill(String(amount));
  await clickAndConfirm(w.page, () => dlg.getByRole("button", { name: /Approve & buy/ }).click(), new RegExp(`Buy ${sym}`));
}

/** Borrower deposits WO-n collateral and borrows USDC in the Vault. */
async function depositAndBorrow(w: Wallet, id: bigint, collateral: number, borrow: number) {
  const sym = `WO-${id}`;
  await go(w, "/vault");
  await vaultTab(w.page, "Borrow");
  await w.page.getByRole("group", { name: "Collateral asset" }).getByRole("button", { name: new RegExp(sym) }).click();
  await w.page.getByLabel("Deposit collateral", { exact: true }).fill(String(collateral));
  await w.page.getByLabel("Borrow USDC", { exact: true }).fill(String(borrow));
  await clickAndConfirm(w.page, () => w.page.getByRole("button", { name: "Deposit & borrow" }).click(), new RegExp(`Borrow against ${sym}`));
}

/* ------------------------------------------------------------------ the journey */

test.describe.configure({ mode: "serial" });

let admin: Wallet, A: Wallet, B: Wallet, issuer: Wallet, debtor: Wallet, validator: Wallet;

const REF = {
  happy: `E2E-HAPPY-${RUN}`,
  changes: `E2E-RC-${RUN}`,
  reject: `E2E-REJ-${RUN}`,
  conflict: `E2E-COI-${RUN}`,
  dispute: `E2E-DSP-${RUN}`,
  suspend: `E2E-SUS-${RUN}`,
  fault: `E2E-DEF-${RUN}`,
};
const IDS: Record<string, bigint> = {};
let happyToken = "";

test.beforeAll(async ({ browser }) => {
  expect(ONB, "AssetOnboarding must be deployed (scripts/dev-up.sh)").toMatch(/^0x[0-9a-fA-F]{40}$/);
  expect(cast(["call", ONB, "paused()(bool)"]), "onboarding must not be paused").toBe("false");
  admin = await newWallet(browser, "Admin", ADDR.admin);
  A = await newWallet(browser, "Wallet A", ADDR.A);
  B = await newWallet(browser, "Wallet B", ADDR.B);
  issuer = await newWallet(browser, "Harbor (issuer)", ADDR.issuer);
  debtor = await newWallet(browser, "Summit (debtor)", ADDR.debtor);
  validator = await newWallet(browser, "Validation desk", ADDR.validator);
});

test.afterAll(async () => {
  for (const w of [admin, A, B, issuer, debtor, validator]) await w?.ctx.close();
});

test("1: issuer self-attests, uploads a profile and applies; admin approves", async () => {
  await ensureKycAndUsdc(issuer);
  await ensureKycAndUsdc(debtor);
  if (!isActiveIssuer(ADDR.issuer)) {
    await go(issuer, "/issuer");
    const form = issuer.page.getByTestId("apply-as-issuer");
    await form.getByLabel("Company name", { exact: true }).fill("Harbor Metalworks Ltd");
    await form.locator('input[type="file"]').setInputFiles(pdf("company-profile.pdf", "PROFILE"));
    await expect(form.getByTestId("document-uploaded")).toBeVisible({ timeout: 20_000 });
    await clickAndConfirm(issuer.page, () => form.getByRole("button", { name: "Apply as issuer" }).click(), /Apply as issuer/);
    await expect(issuer.page.getByTestId("issuer-status")).toHaveText("Issuer Pending");
    await expect(issuer.page.getByText("Waiting for platform admin approval.")).toBeVisible();
    await shot(issuer.page, "01-issuer-pending");

    await go(admin, "/admin");
    const row = admin.page.getByTestId(`issuer-${ADDR.issuer}`);
    await expect(row).toContainText("Harbor Metalworks Ltd");
    await clickAndConfirm(admin.page, () => row.getByRole("button", { name: "Approve", exact: true }).click(), /Approve issuer/);
    await shot(admin.page, "01-admin-issuer-approved");
  }
  expect(isActiveIssuer(ADDR.issuer)).toBe(true);
  await go(issuer, "/issuer");
  await expect(issuer.page.getByTestId("issuer-status")).toHaveText("Issuer Approved");
  await expect(navLink(issuer.page, "Issuer")).toBeVisible();
});

test("2: submit, debtor confirms, validator approves, issuer tokenizes; market shows provenance", async () => {
  const exposure0 = issuerExposure(ADDR.issuer);
  const id = await submitOrder(issuer, { ref: REF.happy, amount: 50_000, days: 7, doc: pdf("work-order.pdf", "HAPPY") });
  IDS.happy = id;
  expect(issuerExposure(ADDR.issuer) - exposure0).toBe(50_000n * E6);
  const c = issuer.page.getByTestId(`app-${id}`);
  await expect(c.getByTestId("app-state")).toHaveText("Submitted");
  await expect(c.getByTestId("debtor-status")).toHaveText("Debtor pending (rev 1)");

  await debtorConfirm(debtor, id);
  await shot(debtor.page, "02-debtor-confirmed");

  await validatorClaim(validator, id);
  const d = detail(validator.page, id);
  await expect(d.getByTestId("document-verification")).toHaveText("Hash matches on-chain record", { timeout: 20_000 });
  await expect(d.getByTestId("history-empty")).toBeVisible();
  await shot(validator.page, "02-review-detail");
  await validatorApprove(validator, id);

  happyToken = await issuerTokenize(issuer, id);
  expect(happyToken).not.toBe(`0x${"0".repeat(40)}`);
  expect(callBig(happyToken, "totalSupply()(uint256)")).toBe(50_000n * E18);
  expect(tokenBal(happyToken, ADDR.issuer)).toBe(50_000n * E18);
  expect(cast(["call", happyToken, "symbol()(string)"])).toBe(`"WO-${id}"`);

  await go(A, "/market");
  await marketTab(A.page, "Assets");
  const assetCard = A.page.getByTestId(`asset-card-WO-${id}`);
  await expect(assetCard).toBeVisible({ timeout: 20_000 });
  // Provenance lives in the asset row's details panel: open it first.
  await assetCard.getByRole("button", { name: `Show details for WO-${id}` }).click();
  const prov = assetCard.getByTestId("provenance");
  await expect(prov).toContainText("Harbor Metalworks Ltd");
  await expect(prov).toContainText("Summit Construction Co");
  await expect(prov).toContainText(`#${id}`);
  await expect(prov.getByText(/0x9965/i).first()).toBeVisible();
  await shot(A.page, "02-market-provenance");
});

test("3: issuer lists 20,000 at 0.96; A buys 5,000; B supplies 5,000; A borrows 2,000 against 5,000 WO-n", async () => {
  const id = IDS.happy;
  const sym = `WO-${id}`;
  await issuerList(issuer, id, 20_000, "0.96");

  await ensureKycAndUsdc(A, 5_000n * E6);
  const a0 = usdcOf(ADDR.A);
  await buy(A, id, 5_000);
  expect(a0 - usdcOf(ADDR.A)).toBe(4_800n * E6);
  expect(tokenBal(happyToken, ADDR.A)).toBe(5_000n * E18);
  // Portfolio lists the onboarded holding next to the seed assets.
  await go(A, "/portfolio");
  const holding = card(A.page, "Total owned").getByRole("row").filter({ has: A.page.getByText(sym, { exact: true }) }).first();
  await expect(holding).toContainText("5,000.00", { timeout: 20_000 });

  // B supplies its own liquidity so this file also works without demo.spec.ts.
  await ensureKycAndUsdc(B, 5_000n * E6);
  await go(B, "/vault");
  await B.page.getByLabel("Amount to supply", { exact: true }).fill("5000");
  await clickAndConfirm(B.page, () => B.page.getByRole("button", { name: /Approve & supply/ }).click(), /Supply USDC/);

  await depositAndBorrow(A, id, 5_000, 2_000);
  await vaultTab(A.page, "Your positions");
  const pos = card(A.page, `${sym} position`);
  await expect(pos).toBeVisible();
  await expect
    .poll(async () => num(await afterLabel(pos, "Health factor").innerText()), { timeout: 20_000 })
    .toBeGreaterThan(1.9);
  const hf = Number(callBig(VAULT, "healthFactor(address,address)(uint256)", happyToken, ADDR.A)) / 1e18;
  console.log(`    [check] A HF on WO-${id}: ${hf}`);
  expect(hf).toBeGreaterThan(1.9);
  expect(callBig(VAULT, "debtOf(address,address)(uint256)", happyToken, ADDR.A)).toBeGreaterThanOrEqual(2_000n * E6);
  await shot(A.page, "03-vault-borrowed");
});

test("4: warp past due; debtor pays; A settles collateral; issuer cancels its listing and redeems 45,000", async () => {
  const id = IDS.happy;
  const sym = `WO-${id}`;
  warp(7 * 86_400 + 2 * 3_600);

  await go(issuer, `/issuer?app=${id}`);
  await expect(issuer.page.getByTestId(`app-${id}`).locator("[data-stage]").first()).toHaveText("Overdue");

  const d0 = usdcOf(ADDR.debtor);
  await go(debtor, `/debtor?app=${id}`);
  const c = debtor.page.getByTestId(`app-${id}`);
  await c.getByRole("button", { name: "Pay 50,000.00 USDC" }).click();
  const dlg = debtor.page.getByRole("dialog");
  await clickAndConfirm(debtor.page, () => dlg.getByRole("button", { name: /Approve & pay|Pay work order/ }).click(), /Pay work order/);
  expect(d0 - usdcOf(ADDR.debtor)).toBe(50_000n * E6);
  expect(appState(id)).toBe("Repaid");
  expect(tokenStatus(happyToken)).toBe(3);
  expect(callBig(ONB, "applicationIdByToken(address)(uint256)", happyToken)).toBe(id);
  await shot(debtor.page, "04-debtor-paid");

  const a0 = usdcOf(ADDR.A);
  await go(A, "/vault");
  await vaultTab(A.page, "Your positions");
  const pos = card(A.page, `${sym} position`);
  await clickAndConfirm(A.page, () => pos.getByRole("button", { name: "Settle collateral at par" }).click(), new RegExp(`Settle ${sym} collateral`));
  const got = usd(usdcOf(ADDR.A) - a0);
  console.log(`    [check] A received on settleCollateral: ${got} (expected ~3,000)`);
  expect(got).toBeGreaterThan(2_990);
  expect(got).toBeLessThan(3_000.01);
  expect(callBig(VAULT, "debtOf(address,address)(uint256)", happyToken, ADDR.A)).toBe(0n);

  await go(issuer, `/issuer?app=${id}`);
  const tok = issuer.page.getByTestId(`token-${sym}`);
  const alert = tok.getByRole("alert").filter({ hasText: "You still have a live listing" });
  await expect(alert).toBeVisible({ timeout: 20_000 });
  await clickAndConfirm(issuer.page, () => alert.getByRole("button", { name: "Cancel listing" }).click(), /Cancel listing/);
  await expect(alert).toHaveCount(0, { timeout: 20_000 });

  const i0 = usdcOf(ADDR.issuer);
  await tok.getByRole("button", { name: "Redeem at par" }).click();
  const rd = issuer.page.getByRole("dialog");
  await rd.getByLabel(`Amount (${sym})`, { exact: true }).fill("45000");
  await clickAndConfirm(issuer.page, () => rd.getByRole("button", { name: `Redeem ${sym}` }).click(), new RegExp(`Redeem ${sym}`));
  expect(usdcOf(ADDR.issuer) - i0).toBe(45_000n * E6);
  expect(tokenBal(happyToken, ADDR.issuer)).toBe(0n);

  // chain-time stage after the warp (spec 6.10)
  await go(issuer, `/issuer?app=${id}`);
  await expect(issuer.page.getByTestId(`app-${id}`).getByTestId("app-state")).toHaveText("Repaid");
  await expect(issuer.page.getByTestId(`app-${id}`).locator("[data-stage]").first()).toHaveText("Repaid");
  await shot(issuer.page, "04-issuer-redeemed");
});

test("5: branch request changes -> resubmit (rev 2) -> debtor re-confirms -> approve", async () => {
  const id = await submitOrder(issuer, { ref: REF.changes, amount: 50_000, days: 7, doc: pdf("work-order.pdf", "RC1") });
  IDS.changes = id;
  await debtorConfirm(debtor, id);
  await validatorClaim(validator, id);
  const note = "Amount does not match the signed PO; please attach page 2";
  await reasonAction(validator.page, detail(validator.page, id), "Request changes", "Request changes", note, /Request changes/);
  expect(appState(id)).toBe("ChangesRequested");

  await go(issuer, `/issuer?app=${id}`);
  const c = issuer.page.getByTestId(`app-${id}`);
  await expect(c.getByTestId("change-request-note")).toHaveText(note);
  await c.getByRole("button", { name: "Respond to changes" }).click();
  const dlg = issuer.page.getByRole("dialog");
  const form = dlg.getByTestId("resubmit-form");
  await form.getByLabel("Face amount", { exact: true }).fill("48000");
  await form.locator('input[type="file"]').setInputFiles(pdf("work-order.pdf", "RC2"));
  await expect(form.getByTestId("document-uploaded")).toBeVisible({ timeout: 20_000 });
  await form.getByLabel("Note to the validation desk", { exact: true }).fill("Corrected amount to 48,000 and attached page 2");
  await clickAndConfirm(issuer.page, () => form.getByRole("button", { name: "Resubmit" }).click(), /Resubmit application/);
  expect(appState(id)).toBe("Submitted");
  expect(appRevision(id)).toBe(2);
  await expect(c.getByTestId("debtor-status")).toHaveText("Debtor pending (rev 2)");

  await validatorClaim(validator, id);
  const d = detail(validator.page, id);
  await expect(d.getByText("Waiting for the debtor to confirm revision 2").first()).toBeVisible();
  await expect(d.getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
  await shot(validator.page, "05-approve-waiting-rev2");

  await debtorConfirm(debtor, id);
  await go(validator, `/review?app=${id}`);
  await validatorApprove(validator, id);
});

test("6: branch reject; same document resubmitted shows history and re-shopping banner; open document is locked", async () => {
  const doc = pdf("work-order.pdf", "REJ");
  const id = await submitOrder(issuer, { ref: REF.reject, amount: 10_000, days: 7, doc });
  IDS.reject = id;
  const exp0 = issuerExposure(ADDR.issuer);
  await validatorClaim(validator, id);
  await reasonAction(validator.page, detail(validator.page, id), "Reject", "Reject application", "Debtor signature missing", /Reject application/);
  expect(appState(id)).toBe("Rejected");
  expect(exp0 - issuerExposure(ADDR.issuer)).toBe(10_000n * E6);

  // Locks are released on reject: the same document and reference can be submitted again as a new application.
  const id2 = await submitOrder(issuer, { ref: REF.reject, amount: 10_000, days: 7, doc });
  IDS.reject2 = id2;
  expect(id2).not.toBe(id);
  await go(validator, `/review?app=${id2}`);
  const hist = detail(validator.page, id2).getByTestId("application-history");
  await expect(hist).toContainText(new RegExp(`Same document as #${id}: Rejected by 0x9965.*: Debtor signature missing`, "i"), { timeout: 20_000 });
  await expect(hist.getByText("Possible re-shopping")).toBeVisible();
  await shot(validator.page, "06-reshopping");

  // While #id2 is open its document cannot be attached to another application.
  await go(issuer, "/issuer");
  const f = await fillWorkOrder(issuer.page, { ref: `${REF.reject}-B`, amount: 10_000, days: 7, doc });
  await expect(f.getByText(`This document is already attached to application #${id2}.`).first()).toBeVisible({ timeout: 20_000 });
  await expect(f.getByRole("button", { name: "Submit work order" })).toBeDisabled();
});

test("7: role guards; conflict of interest; journey timeline and next actions", async () => {
  // A: no Issuer / Review / Debtor tabs; Journey visible
  await go(A, "/journey");
  for (const t of ["Issuer", "Review", "Debtor"]) await expect(navLink(A.page, t)).toHaveCount(0);
  await expect(navLink(A.page, "Journey")).toBeVisible();

  // The issuer names the validator as the debtor: the validator may not claim it.
  const id = await submitOrder(issuer, {
    ref: REF.conflict, amount: 10_000, days: 7, debtor: ADDR.validator, debtorName: "Desk Test Co", doc: pdf("work-order.pdf", "COI"),
  });
  IDS.conflict = id;
  await go(validator, `/review?app=${id}`);
  const d = detail(validator.page, id);
  await expect(d.getByTestId("conflict-alert")).toBeVisible();
  await expect(d.getByRole("button", { name: "Claim", exact: true })).toBeDisabled();
  await expect(d.getByText("You are the issuer or debtor on this work order.").first()).toBeVisible();
  await shot(validator.page, "07-conflict");

  // Journey detail: full timeline of the happy path
  await go(A, `/journey/${IDS.happy}`);
  const main = A.page.locator("main");
  for (const t of [/submitted/i, /confirm/i, /claim/i, /approv/i, /tokeniz/i, /pa(id|y)/i]) await expect(main).toContainText(t);
  await shot(A.page, "07-journey-happy");

  // Next actions per persona on a fresh Submitted application (debtor pending)
  const nid = await submitOrder(issuer, { ref: REF.dispute, amount: 10_000, days: 7, doc: pdf("work-order.pdf", "DSP") });
  IDS.dispute = nid;
  const checks: Array<[Wallet, RegExp]> = [
    [debtor, /Confirm work order/],
    [validator, /Claim review/],
    [issuer, /Withdraw application/],
  ];
  for (const [w, label] of checks) {
    await go(w, "/journey");
    const panel = w.page.getByTestId("acting-as");
    await expect(panel).toContainText(new RegExp(`${label.source}\\s*#${nid}`), { timeout: 20_000 });
  }
});

test("8: smoke: Issuer, Review, Debtor, Journey render without console errors for their personas", async () => {
  const pages: Array<[Wallet, string[]]> = [
    [issuer, ["/issuer", "/journey"]],
    [validator, ["/review", "/journey"]],
    [debtor, ["/debtor", "/journey"]],
    [admin, ["/admin", "/review", "/journey"]],
    [A, ["/market", "/vault", "/journey"]],
  ];
  for (const [w, routes] of pages) {
    for (const r of routes) {
      await go(w, r);
      await expect(w.page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await w.page.waitForTimeout(1_500);
    }
  }
  const all = [admin, A, B, issuer, debtor, validator].flatMap((w) => w.errors);
  expect(all, "console errors across personas").toEqual([]);
});

test("9: branch dispute: Approve blocked with the reason; reject; resubmission shows the history", async () => {
  const id = IDS.dispute;
  await go(debtor, `/debtor?app=${id}`);
  const c = debtor.page.getByTestId(`app-${id}`);
  await reasonAction(debtor.page, c, "Dispute", "Dispute work order", "We never ordered these items", /Dispute work order/);
  await expect(c.getByTestId("debtor-status")).toHaveAttribute("data-status", "Disputed");

  await validatorClaim(validator, id);
  const d = detail(validator.page, id);
  await expect(d.getByText("Debtor disputed: We never ordered these items.").first()).toBeVisible({ timeout: 20_000 });
  await expect(d.getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
  await reasonAction(validator.page, d, "Reject", "Reject application", "Debtor disputes the obligation", /Reject application/);
  expect(appState(id)).toBe("Rejected");

  const id2 = await submitOrder(issuer, { ref: REF.dispute, amount: 10_000, days: 7, doc: pdf("work-order.pdf", "DSP") });
  IDS.dispute2 = id2;
  await go(validator, `/review?app=${id2}`);
  await expect(detail(validator.page, id2).getByTestId("application-history")).toContainText(new RegExp(`Same document as #${id}: Rejected`), { timeout: 20_000 });
});

test("10: branch suspend: issuer actions and claims blocked with the C08 text; reinstate restores them", async () => {
  const blocked = "Issuer is Suspended; work orders are blocked.";
  await go(admin, "/admin");
  const row = admin.page.getByTestId(`issuer-${ADDR.issuer}`);
  await reasonAction(admin.page, row, "Suspend", "Suspend issuer", "Overdue KYC refresh", /Suspend issuer/);
  expect(isActiveIssuer(ADDR.issuer)).toBe(false);

  await go(issuer, `/issuer?app=${IDS.changes}`);
  await expect(issuer.page.getByTestId("issuer-status")).toHaveText("Issuer Suspended");
  const form = issuer.page.getByTestId("work-order-form");
  await expect(form.getByRole("button", { name: "Submit work order" })).toBeDisabled();
  await expect(form.getByText(blocked).first()).toBeVisible();
  const approved = issuer.page.getByTestId(`app-${IDS.changes}`);
  await expect(approved.getByRole("button", { name: "Tokenize", exact: true })).toBeDisabled();
  await expect(approved.getByText(blocked).first()).toBeVisible();
  await shot(issuer.page, "10-suspended");

  await go(validator, `/review?app=${IDS.dispute2}`);
  const d = detail(validator.page, IDS.dispute2);
  await expect(d.getByRole("button", { name: "Claim", exact: true })).toBeDisabled();
  await expect(d.getByText(blocked).first()).toBeVisible();

  await go(admin, "/admin");
  await clickAndConfirm(admin.page, () => admin.page.getByTestId(`issuer-${ADDR.issuer}`).getByRole("button", { name: "Reinstate" }).click(), /Reinstate issuer/);
  expect(isActiveIssuer(ADDR.issuer)).toBe(true);

  await go(issuer, `/issuer?app=${IDS.changes}`);
  await expect(issuer.page.getByTestId(`app-${IDS.changes}`).getByRole("button", { name: "Tokenize", exact: true })).toBeEnabled({ timeout: 20_000 });
  await go(validator, `/review?app=${IDS.dispute2}`);
  await expect(detail(validator.page, IDS.dispute2).getByRole("button", { name: "Claim", exact: true })).toBeEnabled({ timeout: 20_000 });
});

test("11: branch admin cancel of an Approved application; SoD: admin cannot take VALIDATOR_ROLE", async () => {
  const id = IDS.changes;
  expect(appState(id)).toBe("Approved");
  const exp0 = issuerExposure(ADDR.issuer);
  await go(admin, "/admin");
  const open = card(admin.page, "Open applications");
  const row = open.getByTestId(`app-${id}`);
  await reasonAction(admin.page, row, "Cancel", "Cancel application", "Debtor entered administration", /Cancel application/);
  expect(appState(id)).toBe("Cancelled");
  expect(exp0 - issuerExposure(ADDR.issuer)).toBe(48_000n * E6);

  await go(issuer, `/issuer?app=${id}`);
  const c = issuer.page.getByTestId(`app-${id}`);
  await expect(c.getByTestId("app-state")).toHaveText("Cancelled");
  await expect(c.getByRole("button", { name: "Tokenize", exact: true })).toHaveCount(0);

  // Four-eyes rule: the platform admin cannot grant itself VALIDATOR_ROLE (C49).
  await go(admin, "/admin");
  const roles = card(admin.page, "Roles & participants");
  await expect(roles.getByRole("combobox", { name: "Role to grant or revoke" })).toContainText(/VALIDATOR_ROLE/);
  await roles.getByRole("button", { name: "Use my address" }).click();
  await expect(roles.getByRole("button", { name: "Grant", exact: true })).toBeDisabled();
  await expect(roles.getByText(/Admins cannot approve credit \(four-eyes rule\)/).first()).toBeVisible();
  await shot(admin.page, "11-roles-sod");
});

test("12: branch default: overdue -> grace -> default; Pay closed; stale listing; liquidation queue", async () => {
  const id = await submitOrder(issuer, { ref: REF.fault, amount: 2_000, days: 2, doc: pdf("work-order.pdf", "DEF") });
  IDS.fault = id;
  const sym = `WO-${id}`;
  await debtorConfirm(debtor, id);
  await validatorClaim(validator, id);
  await validatorApprove(validator, id);
  const token = await issuerTokenize(issuer, id);
  await issuerList(issuer, id, 2_000, "0.96");
  await buy(A, id, 1_000);
  await depositAndBorrow(A, id, 1_000, 500);

  warp(2 * 86_400 + 2 * 3_600);
  await go(admin, "/admin");
  await adminTab(admin.page, "Assets");
  const svc = card(admin.page, "Onboarded asset servicing").getByTestId(`app-${id}`);
  await expect(svc.getByTestId("servicing-status")).toContainText(/Overdue/, { timeout: 20_000 });
  await clickAndConfirm(admin.page, () => svc.getByRole("button", { name: "Enter grace" }).click(), /Enter grace/);
  expect(tokenStatus(token)).toBe(1);

  warp(48 * 3_600 + 60);
  await go(admin, "/admin");
  await adminTab(admin.page, "Assets");
  const svc2 = card(admin.page, "Onboarded asset servicing").getByTestId(`app-${id}`);
  await expect(svc2.getByRole("button", { name: "Mark defaulted" })).toBeEnabled({ timeout: 20_000 });
  await clickAndConfirm(admin.page, () => svc2.getByRole("button", { name: "Mark defaulted" }).click(), /Mark defaulted/);
  expect(tokenStatus(token)).toBe(2);
  expect(callBig(RISK, "fairValue(address)(uint256)", token)).toBe(400_000n);

  await go(debtor, `/debtor?app=${id}`);
  const dc = debtor.page.getByTestId(`app-${id}`);
  await expect(dc.getByRole("button", { name: "Pay 2,000.00 USDC" })).toBeDisabled();
  await expect(dc.getByText("The asset was marked defaulted; on-chain payment is closed.").first()).toBeVisible();

  await go(A, "/market");
  await marketTab(A.page, "Assets");
  await expect(A.page.getByTestId(`asset-card-${sym}`)).toContainText("$0.4000");
  await marketTab(A.page, "Order book");
  const toggle = A.page.getByRole("button", { name: /Show stale listings \(\d+\)/ });
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(A.page.getByRole("row").filter({ hasText: sym }).first()).toBeVisible();
  await shot(A.page, "12-market-stale");

  await go(B, "/vault");
  await vaultTab(B.page, "Liquidations");
  const queue = card(B.page, "Liquidation queue");
  await expect(queue.getByRole("row").filter({ hasText: ADDR.A.slice(0, 6) }).filter({ hasText: sym })).toBeVisible({ timeout: 20_000 });
  await shot(B.page, "12-liquidation-queue");

});

test("13: pause blocks submit; Pay on the defaulted order keeps its own reason; write-off still works while paused", async () => {
  await go(admin, "/admin");
  const settings = card(admin.page, "Onboarding settings");
  await clickAndConfirm(admin.page, () => settings.getByRole("button", { name: "Pause onboarding" }).click(), /Pause onboarding/);
  expect(cast(["call", ONB, "paused()(bool)"])).toBe("true");
  try {
    await go(issuer, "/issuer");
    const form = issuer.page.getByTestId("work-order-form");
    await expect(form.getByRole("button", { name: "Submit work order" })).toBeDisabled();
    await expect(form.getByText("Onboarding is paused by the platform admin.").first()).toBeVisible();

    await go(debtor, `/debtor?app=${IDS.fault}`);
    const dc = debtor.page.getByTestId(`app-${IDS.fault}`);
    await expect(dc.getByText("The asset was marked defaulted; on-chain payment is closed.").first()).toBeVisible();
    await expect(dc.getByText("Onboarding is paused by the platform admin.")).toHaveCount(0);
    await shot(issuer.page, "13-paused");

    // Write-off is an exit path and is allowed while paused (spec 2.3).
    const id = IDS.fault;
    const wo0 = issuerWrittenOff(ADDR.issuer);
    await go(admin, "/admin");
    await adminTab(admin.page, "Assets");
    const svc = card(admin.page, "Onboarded asset servicing").getByTestId(`app-${id}`);
    await reasonAction(admin.page, svc, "Write off", "Write off", "Debtor insolvent; recovery handled off-chain", /Write off/);
    expect(appState(id)).toBe("WrittenOff");
    expect(issuerWrittenOff(ADDR.issuer) - wo0).toBe(2_000n * E6);
    await go(issuer, `/issuer?app=${id}`);
    await expect(issuer.page.getByTestId(`app-${id}`).locator("[data-stage]").first()).toHaveText("Written off");
  } finally {
    await go(admin, "/admin");
    await clickAndConfirm(admin.page, () => card(admin.page, "Onboarding settings").getByRole("button", { name: "Unpause onboarding" }).click(), /Unpause onboarding/);
  }
  expect(cast(["call", ONB, "paused()(bool)"])).toBe("false");
  console.log(`    [info] run ${RUN}: applications ${JSON.stringify(Object.fromEntries(Object.entries(IDS).map(([k, v]) => [k, Number(v)])))}; chain now ${chainNow()}`);
});
