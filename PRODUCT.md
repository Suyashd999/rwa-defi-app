# Product

<!-- impeccable:product-schema 1 -->

> Written 2026-12-16 from README.md, SPEC.md, docs/DEMO.md, docs/ONBOARDING-SPEC.md and the owner's redesign brief
> (`.claude/ui-redesign-brief.md`). No interview round was held; lines marked *(inferred)* are reasonable readings of
> that material that the owner has not confirmed.

## Platform

web

## Users

Six roles share one app; the connected wallet decides which tabs and actions appear.

- **Supplier / issuer** (e.g. Harbor Metalworks Ltd): a company that holds a work order owed to it and wants to turn it into cash. Applies as an issuer, submits work orders with documents, resubmits on change requests, tokenizes approved orders, lists and redeems tokens.
- **Customer / debtor** (e.g. Summit Construction Co): the company that owes the work order. Confirms the exact terms, disputes them, or pays at the due date.
- **Review team** (Platform validation desk, `VALIDATOR_ROLE`): claims applications from a queue, requests changes, approves with risk parameters, or rejects. Never on an order where it is issuer or debtor.
- **Investor**: a KYC-verified wallet that buys asset tokens on the marketplace and holds them for dividends and redemption at par.
- **Lender / borrower / liquidator**: supplies USDC to the vault, borrows against RWA collateral, or liquidates unhealthy positions.
- **Platform admin / operator**: approves issuers, sets limits, manages roles, runs servicing (grace, cure, default, settle), risk config, price feed, pause. Can never approve credit (four-eyes rule on chain).

Situation *(inferred)*: hackathon judges and demo audiences watching a presenter switch wallets live, plus testers clicking through every branch on Base Sepolia or a local anvil chain. Each visit is a task: "what can this wallet do right now, and is it allowed?"

## Product Purpose

Put real-world receivables and commodities on-chain as KYC-gated ERC-20s, then let verified wallets invest, lend and borrow against them with a transparent risk engine. Success: any role lands on its page and sees its next action, the numbers that drive it (fair value, LTV, health factor, due date), and why a blocked action is blocked.

## Positioning

A full receivable lifecycle in one app, from an issuer's work order through debtor confirmation, a validation desk's risk approval, tokenization, marketplace trading, vault collateral and repayment at par, with every alternative branch (dispute, change request, grace, default, liquidation, write-off) a visible click with its reason. Pricing is an explainable on-chain formula (face x (1 - PD x LGD) discounted), not an oracle black box.

## Operating Context

- Wallet via RainbowKit; default chain Base Sepolia (84532), local anvil (31337) for demos and e2e.
- No indexer: history comes from `getLogs`; chain time matters (due dates, grace, the local Time machine).
- Live demo script (docs/DEMO.md) of ~8 minutes switching between accounts 0-5; Playwright e2e (`e2e/`) drives the same flows by role, text and `data-testid`.
- Documents are sha256-hashed on chain and stored by a demo API.

## Capabilities and Constraints

- Routes: Portfolio, Onboarding, Market, Vault, Issuer, Review, Debtor, Journey (+ per-application detail), Admin. Disconnected wallets see the public four tabs only.
- Every write runs through guards that produce a human reason when disabled; those reasons are product, not chrome.
- Terminology to keep: work order, issuer, debtor, validation desk, fair value, LTV, health factor (HF), liquidation price, tokenize, redeem at par, grace, cure, default, write-off, Acting as, Time machine.
- Numbers are USDC (6 dp) and token amounts (18 dp) formatted by `lib/format.ts`; formats must not change.
- Testnet only; no real money, no production KYC (self-attest on testnet).

## Brand Commitments

Name: **RWA Vault**. No logo, palette or typeface is a brand commitment; the existing dark shadcn look is an explicit anti-reference for the redesign (owner: "ugly and hard to use").

Owner decisions (2026-12-16, redesign direction round): the app follows the **category standard, executed at full craft**: a clean light fintech product UI, with **Linear** as the craft bar. Main story: the investor / borrower path (Portfolio → Market → Vault). Primary viewing scene: a projected live demo in a lit room. Anti-goal: too dense (everything visible at once, nothing ranked).

## Evidence on Hand

- Seed assets INV-ACME (invoice, cash flow) and GOLD-1G (gram of vaulted gold); onboarded `WO-<id>` tokens.
- Demo personas in `web/src/lib/demo-wallets.ts`; demo numbers in docs/DEMO.md; e2e screenshots in `e2e/screenshots/`.
- No customers, testimonials, audits, TVL or yields beyond what the chain reports. Never invent them.

## Product Principles

1. **The next action is the page.** Each role sees what it can do now before anything else.
2. **Every number shows its origin.** Fair value, LTV, HF and prices carry the formula or source a reviewer can check.
3. **Blocked is explained.** A disabled control always says why, in the product's language.
4. **One vocabulary across roles.** The same state, chip, button and table mean the same thing on every page.
5. **Chain truth over UI state.** Displayed status follows contract state and chain time, never optimistic guesses.

## Accessibility & Inclusion

WCAG 2.1 AA as the floor *(inferred)*: keyboard reachable controls with visible focus, 4.5:1 body contrast, labelled inputs, status never by colour alone, disabled-button reasons readable by screen readers.
