/**
 * End-to-end walkthrough of the SPEC "Demo script" (8 steps) driven strictly through the real UI.
 * `cast` is used only for READ assertions (and the one-off time warp done before the run, see README).
 *
 * Wallets: one browser context per wallet, each with an injected EIP-1193 provider that forwards to anvil.
 *   Operator/SPV = anvil account 0, Wallet A = account 1, Wallet B = account 2.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

import { injectWallet } from "./wallet";

const RPC = process.env.RPC_URL ?? "http://127.0.0.1:8545";
const SHOTS = path.join(__dirname, "screenshots");
mkdirSync(SHOTS, { recursive: true });

// anvil's well-known default dev keys (public, local use only). Only used to derive addresses with `cast`.
const DEV_KEYS = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
];

/* ------------------------------------------------------------------ chain reads (cast) */

const env = { ...process.env, PATH: `${homedir()}/.foundry/bin:${process.env.PATH ?? ""}` };

function cast(args: string[]): string {
  return execFileSync("cast", [...args, "--rpc-url", RPC], { env, encoding: "utf8" }).trim();
}
/** `cast call` returning the first whitespace-separated token of each output line as bigint. */
function callBig(to: string, sig: string, ...args: string[]): bigint {
  return BigInt(cast(["call", to, sig, ...args]).split("\n")[0].split(/\s+/)[0]);
}
function callLines(to: string, sig: string, ...args: string[]): bigint[] {
  return cast(["call", to, sig, ...args])
    .split("\n")
    .map((l) => BigInt(l.split(/\s+/)[0]));
}

const dep = JSON.parse(readFileSync(path.join(__dirname, "..", "deployments", "31337.json"), "utf8")) as Record<string, string>;
const USDC = dep.MockUSDC;
const INV = dep.INV_ACME;
const VAULT = dep.DefiLendingVault;
const RISK = dep.RiskEngine;
const REGISTRY = dep.ComplianceRegistry;

function addrOf(key: string): string {
  return execFileSync("cast", ["wallet", "address", "--private-key", key], { env, encoding: "utf8" }).trim();
}
const ADDR = { operator: addrOf(DEV_KEYS[0]), A: addrOf(DEV_KEYS[1]), B: addrOf(DEV_KEYS[2]) };

const usdcOf = (a: string) => callBig(USDC, "balanceOf(address)(uint256)", a);
const invOf = (a: string) => callBig(INV, "balanceOf(address)(uint256)", a);
const hfOf = (a: string) => Number(callBig(VAULT, "healthFactor(address,address)(uint256)", INV, a)) / 1e18;
const debtOf = (a: string) => callBig(VAULT, "debtOf(address,address)(uint256)", INV, a);
const collateralOf = (a: string) => callLines(VAULT, "positions(address,address)(uint256,uint256,uint256)", INV, a)[0];
const fairValue = () => callBig(RISK, "fairValue(address)(uint256)", INV);

const E6 = 1_000_000n;
const E18 = 10n ** 18n;
const usd = (n: bigint) => Number(n) / 1e6;
const tok = (n: bigint) => Number(n) / 1e18;

/* ------------------------------------------------------------------ UI helpers */

type Wallet = { ctx: BrowserContext; page: Page; errors: string[]; name: string };

async function newWallet(browser: Browser, name: string, account: string): Promise<Wallet> {
  const ctx = await browser.newContext();
  await injectWallet(ctx, account, RPC);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`[console.error] ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`[pageerror] ${e.message}`));
  return { ctx, page, errors, name };
}

/** Parse "$1,234.56", "63.30%", "1.34" -> number. */
const num = (s: string): number => Number.parseFloat(s.replace(/[$,%\s]/g, "").replace(/[^\d.\-]/g, ""));

async function shot(page: Page, name: string) {
  await page.waitForTimeout(500); // let polling settle
  // Activity refetches in the background after a navigation; wait for it so the capture shows fresh rows.
  await page.getByText("Refreshing…").waitFor({ state: "detached", timeout: 5_000 }).catch(() => undefined);
  // A sticky header would be stamped mid-page in full-page captures.
  await page.evaluate(() => {
    if (document.getElementById("e2e-shot-style")) return;
    const el = document.createElement("style");
    el.id = "e2e-shot-style";
    el.textContent = "header{position:static !important}";
    document.head.appendChild(el);
  });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

/** Client-side navigation via the top nav (keeps the wallet connection). */
async function nav(page: Page, label: "Portfolio" | "Onboarding" | "Market" | "Vault" | "Admin") {
  const url = `/${label.toLowerCase()}`;
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: label, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${url}$`));
}

/** Open the app and wait until the injected wallet is connected (address button in the header). */
async function openConnected(w: Wallet, route: string, addr: string) {
  await w.page.goto(route);
  const short = addr.slice(-4); // RainbowKit shows 0x70…79C8
  const header = w.page.locator("header");
  const connected = await header
    .getByText(new RegExp(short, "i"))
    .first()
    .waitFor({ timeout: 8_000 })
    .then(() => true, () => false);
  if (!connected) {
    // Not auto-reconnected: connect through the RainbowKit modal.
    await header.getByRole("button", { name: /connect wallet/i }).click();
    await w.page.getByRole("dialog").getByRole("button", { name: /browser wallet|e2e anvil wallet/i }).first().click();
  }
  await expect(header.getByText(new RegExp(short, "i")).first()).toBeVisible({ timeout: 20_000 });
}

/** Click, then wait for the sonner toast "<label>: confirmed" (fails fast on any "failed" toast). */
async function clickAndConfirm(page: Page, click: () => Promise<void>, label: RegExp) {
  const failed = page.locator("[data-sonner-toast]").filter({ hasText: /failed/i });
  const failedBefore = await failed.count();
  await click();
  const confirmed = page.locator("[data-sonner-toast]").filter({ hasText: label }).filter({ hasText: /confirmed/ });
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

/** Value element that follows a label `<p>` (StatCard / Metric / PreviewRow patterns). */
function afterLabel(scope: Page | ReturnType<Page["locator"]>, label: string) {
  return scope.getByText(label, { exact: true }).first().locator("xpath=following-sibling::*[1]");
}
/** Select a Portfolio section tab (the page opens on Holdings; navigation resets it). */
async function portfolioTab(page: Page, name: "Holdings" | "Loans" | "Dividends" | "Lending" | "Activity") {
  await page.getByRole("tab", { name: new RegExp("^" + name) }).click();
}
/** Select an Admin console tab (the console opens on Onboarding; navigation resets it; inactive panels unmount). */
async function adminTab(page: Page, name: "Onboarding" | "Assets" | "Risk" | "Treasury" | "Runbook") {
  await page.getByRole("tab", { name: new RegExp("^" + name) }).click();
}
/** Select a Vault tab (opens on Lend; navigation resets it; inactive panels unmount). */
async function vaultTab(page: Page, name: "Lend" | "Borrow" | "Your positions" | "Liquidations") {
  await page.getByRole("tab", { name: new RegExp("^" + name) }).click();
}
const card = (page: Page, title: RegExp | string) => page.locator("[data-slot=card]").filter({ hasText: title }).last();

async function textOf(loc: ReturnType<Page["locator"]>): Promise<string> {
  return (await loc.innerText()).trim();
}

/** Poll a UI number until it is within tol of expected. */
async function expectUi(read: () => Promise<number>, expected: number, tol: number, what: string) {
  await expect
    .poll(read, { message: what, timeout: 25_000, intervals: [500, 1000, 2000] })
    .toBeGreaterThanOrEqual(expected - tol);
  await expect.poll(read, { message: what, timeout: 5_000 }).toBeLessThanOrEqual(expected + tol);
  console.log(`    [ui]    ${what}: ${await read()} (expected ~${expected})`);
}

const approx = (actual: number, expected: number, tol: number, what: string) => {
  console.log(`    [check] ${what}: ${actual} (expected ~${expected})`);
  expect(Math.abs(actual - expected), `${what}: ${actual} vs ${expected} (±${tol})`).toBeLessThanOrEqual(tol);
};

/* Portfolio reads */
const pfStat = (page: Page, label: string) => afterLabel(page, label);
const holdingsRow = (page: Page, asset: string) =>
  card(page, "Total owned").getByRole("row").filter({ has: page.getByText(asset, { exact: true }) });
async function holdingsCells(page: Page, asset: string): Promise<string[]> {
  return (await holdingsRow(page, asset).first().getByRole("cell").allInnerTexts()).map((s) => s.trim());
}
/** Cells: 0 asset, 1 wallet, 2 locked, 3 total, 4 fair value, 5 position value, 6 face, 7 status, 8 maturity, 9 actions */
const cellNum = (s: string) => (s === "—" ? 0 : num(s));

async function portfolioSnapshot(page: Page) {
  await nav(page, "Portfolio");
  await expect(pfStat(page, "Net worth")).not.toBeEmpty();
  await expect(holdingsRow(page, "INV-ACME").first()).toBeVisible();
  return {
    netWorth: num(await textOf(pfStat(page, "Net worth"))),
    totalDebt: num(await textOf(pfStat(page, "Total debt"))),
    collateral: num(await textOf(pfStat(page, "Total collateral"))),
  };
}

/* ------------------------------------------------------------------ the demo */

test.describe.configure({ mode: "serial" });

let op: Wallet, A: Wallet, B: Wallet;
let guest: Wallet | undefined;

test.beforeAll(async ({ browser }) => {
  // Preconditions: fresh chain (scripts/dev-down.sh; scripts/dev-up.sh) with time warped past INV-ACME maturity.
  expect(await usdcOf(ADDR.A), "fresh chain expected: A must start with 0 USDC").toBe(0n);
  expect(await usdcOf(ADDR.B), "fresh chain expected: B must start with 0 USDC").toBe(0n);
  expect(await fairValue(), "fair value must be 0.988 (advance anvil time past maturity, see e2e/README.md)").toBe(988_000n);
  expect(callBig(dep.RWAMarketplace, "nextId()(uint256)") >= 2n, "SPV listings must exist").toBe(true);

  op = await newWallet(browser, "Operator", ADDR.operator);
  A = await newWallet(browser, "Wallet A", ADDR.A);
  B = await newWallet(browser, "Wallet B", ADDR.B);
});

test.afterAll(async () => {
  for (const w of [op, A, B, guest]) await w?.ctx.close();
});

test("smoke: disconnected state renders without console errors", async ({ browser }) => {
  // a context WITHOUT the injected provider
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  guest = { ctx, page, errors, name: "Guest" };

  await page.goto("/portfolio");
  await expect(page.locator("header").getByRole("button", { name: /connect wallet/i })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Admin" })).toHaveCount(0);
  await expect(page.getByText(/connect your wallet/i).first()).toBeVisible();
  await shot(page, "smoke-disconnected-portfolio");
  for (const t of ["Onboarding", "Market", "Vault"] as const) {
    await nav(page, t);
    await page.waitForTimeout(1500);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
  // Market is public (read-only): asset cards + order book visible without a wallet.
  await nav(page, "Market");
  await expect(page.getByText("Order book").first()).toBeVisible();
  await shot(page, "smoke-disconnected-market");
  await page.goto("/admin");
  await expect(page.getByText(/connect/i).first()).toBeVisible();
  expect(errors, "disconnected console errors").toEqual([]);
});

test("step 1: A and B self-attest and take 10,000 USDC from the faucet", async () => {
  for (const [w, addr] of [[A, ADDR.A], [B, ADDR.B]] as const) {
    await openConnected(w, "/onboarding", addr);
    await expect(w.page.locator("header").getByText("Not verified")).toBeVisible();
    await clickAndConfirm(w.page, () => w.page.getByRole("button", { name: "Testnet self-attest" }).click(), /Self-attest \(testnet\)/);
    await clickAndConfirm(w.page, () => w.page.getByRole("button", { name: "Get test USDC" }).click(), /Mint test USDC/);

    // UI
    await expect(w.page.locator("header").getByText(/KYC verified/)).toBeVisible();
    await expect(card(w.page, "Test USDC faucet").getByText("$10,000.00")).toBeVisible();
    // chain
    expect(cast(["call", REGISTRY, "isVerified(address)(bool)", addr])).toBe("true");
    expect(await usdcOf(addr)).toBe(10_000n * E6);
  }
  await shot(A.page, "step1");
  await shot(B.page, "step1-b");
});

test("step 2: B supplies 5,000 USDC to the vault", async () => {
  const p = B.page;
  await nav(p, "Vault");
  await p.getByLabel("Amount to supply").fill("5000");
  await clickAndConfirm(p, () => p.getByRole("button", { name: /Approve & supply/ }).click(), /Supply USDC/);

  // UI: lend panel shows the deposit + shares; pool TVL & cash 5,000
  await expect(card(p, "Lend USDC").getByText("Your deposit").locator("xpath=following-sibling::*[1]")).toHaveText("$5,000.00");
  await expect(afterLabel(p, "Cash available")).toHaveText("$5,000.00");
  // chain
  expect(callBig(VAULT, "shares(address)(uint256)", ADDR.B)).toBe(5_000n * E6);
  expect(callBig(VAULT, "cash()(uint256)")).toBe(5_000n * E6);
  expect(await usdcOf(ADDR.B)).toBe(5_000n * E6);
  await shot(p, "step2");

  // Portfolio reflects lending position + net worth (5,000 USDC cash + 5,000 supplied)
  const snap = await portfolioSnapshot(p);
  approx(snap.netWorth, 10_000, 0.01, "B net worth");
  await expect(pfStat(p, "Lending position")).toHaveText("$5,000.00");
  await shot(p, "step2-portfolio");
});

test("step 3: A buys 4,000 INV-ACME from the SPV listing at 0.98", async () => {
  const p = A.page;
  await nav(p, "Market");
  const row = p.getByRole("row").filter({ hasText: "INV-ACME" }).filter({ has: p.getByRole("button", { name: "Buy" }) }).first();
  await expect(row).toContainText("$0.9800");
  await shot(p, "step3-market");
  await row.getByRole("button", { name: "Buy" }).click();
  const dlg = p.getByRole("dialog");
  await dlg.getByLabel(/Amount \(INV-ACME\)/).fill("4000");
  await expect(dlg.getByText("Cost (rounded up)").locator("xpath=following-sibling::*[1]")).toHaveText("$3,920.000000");
  await clickAndConfirm(p, () => dlg.getByRole("button", { name: /Approve & buy/ }).click(), /Buy INV-ACME/);

  expect(await invOf(ADDR.A)).toBe(4_000n * E18);
  expect(await usdcOf(ADDR.A)).toBe(6_080n * E6);

  const snap = await portfolioSnapshot(p);
  const cells = await holdingsCells(p, "INV-ACME");
  approx(cellNum(cells[1]), 4000, 0.001, "A wallet INV-ACME (portfolio)");
  approx(cellNum(cells[5]), 3952, 0.01, "A INV-ACME position value @0.988");
  approx(snap.netWorth, 6080 + 3952, 0.01, "A net worth");
  await shot(p, "step3");
});

test("step 4: A deposits 4,000 INV-ACME and borrows 2,500 (HF 1.34, LTV 63.3%, APR 7%)", async () => {
  const p = A.page;
  await nav(p, "Vault");
  await vaultTab(p, "Borrow");
  await p.getByLabel("Deposit collateral").fill("4000");
  await p.getByLabel("Borrow USDC").fill("2500");
  // preview before sending
  const preview = card(p, "Borrow against RWA");
  await expect(afterLabel(preview, "Collateral value")).toHaveText("$3,952.00");
  await clickAndConfirm(p, () => p.getByRole("button", { name: "Deposit & borrow" }).click(), /Borrow against INV-ACME/);
  await vaultTab(p, "Your positions");

  const pos = card(p, "INV-ACME position");
  const hfUi = async () => num(await textOf(afterLabel(pos, "Health factor")));
  const ltvUi = async () => num(await textOf(afterLabel(pos, "LTV")));
  await expectUi(hfUi, 1.3437, 0.01, "HF in position card");
  await expectUi(ltvUi, 63.3, 0.1, "LTV in position card");
  await expect(afterLabel(p, "Borrow APR")).toHaveText("7.00%");
  await expect(afterLabel(p, "Utilisation")).toHaveText("50.00%");
  await expect(afterLabel(pos, "Collateral")).toContainText("4,000.00");
  await expect(afterLabel(pos, "Debt")).toContainText("$2,500.0");

  // chain
  expect(await collateralOf(ADDR.A)).toBe(4_000n * E18);
  approx(usd(await debtOf(ADDR.A)), 2500, 0.5, "A debt on-chain");
  approx(hfOf(ADDR.A), 1.3437, 0.005, "A HF on-chain");
  expect(callBig(VAULT, "borrowRateBps()(uint256)")).toBe(700n);
  expect(await usdcOf(ADDR.A)).toBe(8_580n * E6);
  await shot(p, "step4");

  // Portfolio: wallet 0 + locked 4,000 INV-ACME, loan row, net worth 8,580 + 3,952 - 2,500
  const snap = await portfolioSnapshot(p);
  const cells = await holdingsCells(p, "INV-ACME");
  approx(cellNum(cells[1]), 0, 0.001, "wallet");
  approx(cellNum(cells[2]), 4000, 0.001, "locked in vault");
  approx(cellNum(cells[3]), 4000, 0.001, "total owned");
  approx(snap.netWorth, 8580 + 3952 - 2500, 0.05, "A net worth");
  approx(snap.totalDebt, 2500, 0.05, "A total debt");
  approx(snap.collateral, 3952, 0.01, "A collateral value");
  await portfolioTab(p, "Loans");
  await expect(card(p, "Loans").getByText("INV-ACME loan")).toBeVisible();
  await shot(p, "step4-portfolio");
});

test("step 5: Operator distributes 2,500 USDC; Sync -> A's debt ~2,400, HF ~1.40", async () => {
  await openConnected(op, "/portfolio", ADDR.operator);
  await expect(op.page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Admin" })).toBeVisible();
  await nav(op.page, "Admin");
  await adminTab(op.page, "Assets");
  const cash = card(op.page, "Cash flows");
  await expect(cash.getByRole("button", { name: /Fill 2,500 USDC/ })).toBeEnabled();
  await cash.getByRole("button", { name: /Fill 2,500 USDC/ }).click();
  await clickAndConfirm(op.page, () => cash.getByRole("button", { name: /Approve & distribute/ }).click(), /Distribute profit to INV-ACME/);
  await shot(op.page, "step5-admin");

  const p = A.page;
  await nav(p, "Vault");
  await vaultTab(p, "Your positions");
  const pos = card(p, "INV-ACME position");
  // vault collateral earns pro-rata as a holder: shown as pending coupons before the sync
  await clickAndConfirm(p, () => pos.getByRole("button", { name: /Sync dividends/ }).click(), /Sync INV-ACME dividends/);

  const debtUi = async () => num(await textOf(afterLabel(pos, "Debt")));
  const hfUi = async () => num(await textOf(afterLabel(pos, "Health factor")));
  await expectUi(debtUi, 2400, 1, "debt after sync");
  await expectUi(hfUi, 1.4, 0.01, "HF after sync");
  approx(usd(await debtOf(ADDR.A)), 2400, 1, "A debt on-chain");
  approx(hfOf(ADDR.A), 1.4, 0.01, "A HF on-chain");
  await shot(p, "step5");

  const snap = await portfolioSnapshot(p);
  approx(snap.totalDebt, 2400, 1, "portfolio debt");
  approx(snap.netWorth, 8580 + 3952 - 2400, 1, "A net worth");
  await shot(p, "step5-portfolio");
});

test("step 6: Operator applies PD 50% -> fair value 0.70, A's HF ~0.99", async () => {
  const p = op.page;
  await nav(p, "Admin");
  await adminTab(p, "Risk");
  const risk = card(p, "Risk config");
  await risk.getByRole("button", { name: /PD 50%/ }).click();
  await expect(afterLabel(risk, "Fair value after change")).toHaveText("$0.7000");
  await clickAndConfirm(p, () => risk.getByRole("button", { name: "Apply config" }).click(), /Set INV-ACME risk config/);
  await expect(afterLabel(risk, "Fair value now (on-chain)")).toHaveText("$0.7000");
  expect(await fairValue()).toBe(700_000n);
  await shot(p, "step6-admin");

  const a = A.page;
  await nav(a, "Portfolio");
  const cells = async () => holdingsCells(a, "INV-ACME");
  await expectUi(async () => cellNum((await cells())[4]), 0.7, 0.0001, "fair value in portfolio");
  await portfolioTab(a, "Loans");
  const hf = async () => num(await textOf(card(a, "INV-ACME loan").locator("[data-level]").first()));
  await expectUi(hf, 0.9917, 0.01, "HF in portfolio loan card");
  approx(hfOf(ADDR.A), 0.9917, 0.005, "A HF on-chain");
  await shot(a, "step6");
  await nav(a, "Vault");
  await vaultTab(a, "Your positions");
  await expect(card(a, "INV-ACME position").locator("[data-level=danger]").first()).toBeVisible();
  await shot(a, "step6-vault");
});

test("step 7: B liquidates A with 1,200 USDC -> B gets 1,800 INV-ACME, A HF ~1.09", async () => {
  const p = B.page;
  await nav(p, "Vault");
  await vaultTab(p, "Liquidations");
  const queue = card(p, "Liquidation queue");
  const row = queue.getByRole("row").filter({ hasText: `${ADDR.A.slice(0, 6)}` });
  await expect(row).toBeVisible();
  await expect(row.getByRole("button", { name: "Liquidate" })).toBeVisible();
  await shot(p, "step7-queue");
  await row.getByRole("button", { name: "Liquidate" }).click();
  const dlg = p.getByRole("dialog");
  await dlg.getByLabel("USDC to repay").fill("1200");
  await expect(dlg.getByText("You receive").locator("xpath=following-sibling::*[1]")).toContainText("1,800");
  await clickAndConfirm(p, () => dlg.getByRole("button", { name: /Approve & liquidate/ }).click(), /Liquidate/);

  expect(await invOf(ADDR.B)).toBe(1_800n * E18);
  expect(await usdcOf(ADDR.B)).toBe(3_800n * E6);
  approx(tok(await collateralOf(ADDR.A)), 2200, 0.001, "A collateral on-chain");
  approx(usd(await debtOf(ADDR.A)), 1200, 1, "A debt on-chain");
  approx(hfOf(ADDR.A), 1.09, 0.01, "A HF on-chain");

  // B's queue now lists A as "Near risk" with HF ~1.09 (greyed)
  const row2 = queue.getByRole("row").filter({ hasText: `${ADDR.A.slice(0, 6)}` });
  await expect(row2.getByText("Near risk")).toBeVisible();
  await expectUi(async () => num(await textOf(row2.locator("[data-level]").first())), 1.09, 0.01, "HF in queue");
  await shot(p, "step7");

  // B portfolio: 1,800 INV-ACME in wallet valued at 0.70, USDC 3,800, lending 5,000
  const snap = await portfolioSnapshot(p);
  const cells = await holdingsCells(p, "INV-ACME");
  approx(cellNum(cells[1]), 1800, 0.001, "B wallet INV-ACME");
  approx(snap.netWorth, 3800 + 5000 + 1260, 0.05, "B net worth");
  await shot(p, "step7-b-portfolio");

  // A: HF ~1.09 in the UI
  await nav(A.page, "Vault");
  await vaultTab(A.page, "Your positions");
  const pos = card(A.page, "INV-ACME position");
  await expectUi(async () => num(await textOf(afterLabel(pos, "Health factor"))), 1.09, 0.01, "A HF in UI");
  await expect(afterLabel(pos, "Collateral")).toContainText("2,200.00");
  await shot(A.page, "step7-a-vault");
});

test("step 8: Operator funds + settles; A settles collateral (~1,000); B redeems 1,800", async () => {
  const p = op.page;
  await nav(p, "Admin");
  await adminTab(p, "Assets");
  const life = card(p, "Lifecycle");
  await life.getByRole("button", { name: /Fill shortfall/ }).click();
  await clickAndConfirm(p, () => life.getByRole("button", { name: /Approve & fund/ }).click(), /Fund INV-ACME settlement/);
  await expect(life.getByText("Shortfall").locator("xpath=following-sibling::*[1]")).toHaveText("$0.00");
  expect(callBig(INV, "settlementPool()(uint256)")).toBe(100_000n * E6);
  await clickAndConfirm(p, () => life.getByRole("button", { name: "Mark settled" }).click(), /Mark settled:? INV-ACME/);
  expect(callBig(INV, "status()(uint8)")).toBe(3n);
  await shot(p, "step8-admin");

  // A: Vault -> settle collateral at par
  const a = A.page;
  await nav(a, "Vault");
  await vaultTab(a, "Your positions");
  const pos = card(a, "INV-ACME position");
  await expect(pos.getByText(/has settled: redeem collateral at par/)).toBeVisible();
  const usdcA0 = await usdcOf(ADDR.A);
  await clickAndConfirm(a, () => pos.getByRole("button", { name: "Settle collateral at par" }).click(), /Settle INV-ACME collateral/);
  const usdcA1 = await usdcOf(ADDR.A);
  approx(usd(usdcA1 - usdcA0), 1000, 1, "A received on settleCollateral");
  approx(usd(usdcA1), 9580, 1, "A final USDC");
  expect(await collateralOf(ADDR.A)).toBe(0n);
  expect(await debtOf(ADDR.A)).toBe(0n);
  await shot(a, "step8-a-vault");
  const snapA = await portfolioSnapshot(a);
  approx(snapA.netWorth, usd(usdcA1), 0.05, "A net worth == USDC (nothing else left)");
  approx(snapA.totalDebt, 0, 0.001, "A debt");
  await shot(a, "step8-a-portfolio");

  // B: Portfolio -> Redeem at par (wallet holder of a Settled asset)
  const b = B.page;
  await nav(b, "Portfolio");
  const row = holdingsRow(b, "INV-ACME").first();
  await expect(row.getByRole("button", { name: "Redeem at par" })).toBeVisible();
  await shot(b, "step8-b-before");
  await row.getByRole("button", { name: "Redeem at par" }).click();
  const dlg = b.getByRole("dialog");
  await dlg.getByLabel(/Amount \(INV-ACME\)/).fill("1800");
  await expect(dlg.getByText("You receive").locator("xpath=following-sibling::*[1]")).toHaveText("$1,800.00");
  await clickAndConfirm(b, () => dlg.getByRole("button", { name: "Redeem", exact: true }).click(), /Redeem INV-ACME/);

  // final on-chain state
  expect(await invOf(ADDR.B)).toBe(0n);
  expect(await usdcOf(ADDR.B)).toBe(5_600n * E6);
  expect(callBig(VAULT, "shares(address)(uint256)", ADDR.B)).toBe(5_000n * E6);
  approx(usd(await usdcOf(ADDR.A)), 9580, 1, "A final USDC");

  // final UI: B portfolio = 5,600 USDC cash + 5,000 supplied
  const snapB = await portfolioSnapshot(b);
  approx(snapB.netWorth, 10_600, 1, "B net worth");
  await expect(pfStat(b, "Lending position")).toHaveText(/^\$5,0\d\d\.\d\d$/); // principal + earned interest
  await expect(holdingsRow(b, "USDC").first()).toContainText("5,600.00");
  await shot(b, "step8");

  // Portfolio activity history on A lists the full journey
  await nav(a, "Portfolio");
  await portfolioTab(a, "Activity");
  const activity = card(a, "Your on-chain history");
  for (const t of [
    /Received \$10,000\.00 from faucet/,
    /Bought 4,000\.00 INV-ACME for \$3,920\.00/,
    /Deposited 4,000\.00 INV-ACME collateral and borrowed \$2,500\.00/,
    /Dividends auto-repaid \$100\.00/,
    /Liquidated: \$1,200\.00 of debt repaid, 1,800\.00 INV-ACME seized/,
    /Collateral settled: \$2,200\.00 redeemed, \$1,200\.00 repaid debt/,
  ]) {
    await expect(activity.getByRole("row").filter({ hasText: t }).first(), `activity row ${t}`).toBeVisible();
  }
  await shot(a, "step8-a-activity");
});

test("smoke: every tab renders for each wallet, Admin hidden for A, no console errors", async () => {
  for (const w of [A, B]) {
    await expect(w.page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Admin" })).toHaveCount(0);
    for (const t of ["Portfolio", "Onboarding", "Market", "Vault"] as const) {
      await nav(w.page, t);
      await expect(w.page.getByRole("heading", { level: 1 })).toBeVisible();
      await w.page.waitForTimeout(1000);
    }
    // direct URL to /admin as a non-role wallet: access denied, not the console
    await w.page.goto("/admin");
    await expect(w.page.getByText(/access|role|not authori/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(w.page.getByRole("button", { name: /Approve & distribute/ })).toHaveCount(0);
    await shot(w.page, `smoke-admin-denied-${w.name.replace(/\W+/g, "")}`);
  }
  for (const t of ["Portfolio", "Onboarding", "Market", "Vault", "Admin"] as const) {
    await nav(op.page, t);
    await op.page.waitForTimeout(1000);
    await expect(op.page.getByRole("heading", { level: 1 })).toBeVisible();
  }
  const all = [...op.errors, ...A.errors, ...B.errors].filter((e) => !IGNORED.some((re) => re.test(e)));
  expect(all, "console errors across all wallets").toEqual([]);
});

/** Console noise that is not an app defect. Keep this list empty unless justified. */
const IGNORED: RegExp[] = [];
