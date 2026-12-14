# Demo runbook

About 8 minutes, one browser, three MetaMask accounts on a local anvil chain. Numbers come from `contracts/test/DemoScript.t.sol` and are exact on a fresh chain (HF and debt drift by a few cents of interest, "about" below).

| Role | Anvil account | Address | Used for |
|---|---|---|---|
| Operator / SPV / risk admin | 0 | `0xf39Fd6e5...2266` | Admin tab, owns the seeded listings |
| **A**, borrower | 1 | `0x70997970...79C8` | steps 1, 3, 4, 5 (sync), 8 |
| **B**, lender / liquidator | 2 | `0x3C44CdDd...93BC` | steps 1, 2, 7, 8 |

## Pre-demo checklist

Run top to bottom 10 minutes before presenting.

- [ ] `scripts/dev-down.sh && scripts/dev-up.sh` (fresh chain, fresh state). Output ends with `deployments/31337.json`.
- [ ] `scripts/export-abis.sh`, then `cd web && pnpm dev`; open http://localhost:3000.
- [ ] Warp past INV-ACME maturity (deployed with `now + 600s`):
  `export PATH="$HOME/.foundry/bin:$PATH"; cast rpc evm_increaseTime 700 && cast rpc evm_mine`
- [ ] MetaMask: network `Anvil` (RPC `http://127.0.0.1:8545`, chain `31337`); accounts 0, 1, 2 imported (keys are in `.dev/anvil.log`, public test keys); rename them "Operator", "A", "B".
- [ ] MetaMask: after any chain restart, Settings > Advanced > **Clear activity tab data** (resets cached nonces).
- [ ] Connect all three accounts to `localhost:3000` once so switching accounts needs no popups. The app follows the active account.
- [ ] Sanity check as Operator: header shows **KYC verified**, the **Admin** tab is visible, **Market** lists two SPV orders (10,000 INV-ACME at $0.98 and 500 GOLD-1G at $65.00), the INV-ACME card shows fair value **$0.9880**.
- [ ] Optional: open `docs/screenshots/` in a second window as a fallback.

Do not warp again after step 1 unless you intend to; it accrues interest on live loans.

## Steps

Always check the toast (tx hash) before moving on; every write does an approve handshake first when needed.

### 1. Onboarding: two verified investors (A, then B)
- **Onboarding** > "Test USDC faucet" > **Get test USDC** (amount prefilled 10,000) > then "Identity verification" > **Testnet self-attest**.
- Expect: faucet balance **$10,000.00**; header badge **KYC verified, expires <date 30 days out>**. Repeat as B.
- Say: "Only verified wallets can hold these tokens, enforced inside the token's transfer hook. On testnet we self-attest; in production a KYC provider calls `setKYC`."

### 2. Lend (B)
- **Vault** > "Lend USDC" > Supply tab > amount `5000` > **Approve & supply**.
- Expect: pool stats TVL **$5,000.00**, Cash available **$5,000.00**; your deposit **5,000 shares**.
- Say: "B funds the pool; share price rises as borrowers pay interest."

### 3. Invest (A)
- **Market** > order book row INV-ACME > **Buy** > amount `4000` > **Approve & buy**.
- Expect: A pays **$3,920.00** (4,000 x $0.98); wallet USDC **$6,080.00**; the row shows a discount to the fair value 0.9880.
- Say: "The seller prices at 0.98; the risk engine says it is worth 0.988: face, less 2% PD x 60% LGD, discounted at 12%."

### 4. Borrow (A)
- **Vault** > "Borrow against RWA" > pick INV-ACME > Deposit collateral `4000`, Borrow USDC `2500` > **Deposit & borrow**.
- Expect: Collateral value **$3,952.00**; LTV **63.3%** (max 80.00%); Liquidation price (HF = 1) about **$0.7353**; Health factor about **1.34**; pool Utilisation **50.0%**, Borrow APR **7.00%**; wallet USDC **$8,580.00**.
- Say: "Max 80% LTV on the risk-engine price, liquidation at 85%. The 50% utilisation sits below the 80% kink, so rate is 7%."

### 5. Cash flow pays down the loan (Operator, then A)
- Switch to Operator. **Admin** > "Cash flows" > **Fill 2,500 USDC (demo step 5)** > **Approve & distribute**.
- Switch to A. **Vault** > "Your positions" > **Sync dividends → auto-repay** (anyone may do this).
- Expect: dividends of **$100.00** auto-repaid (A's 4,000 of 100,000 tokens); debt about **$2,400.00**; HF about **1.40**. **Portfolio** > Loans shows the same.
- Say: "The invoice paid out. Dividends on collateral flow through the vault straight into repaying the borrower's loan."

### 6. Risk event (Operator)
- **Admin** > "Risk config" > **Obligor downgrade: PD 50% (demo step 6)** > **Apply config**.
- Expect: INV-ACME fair value **$0.7000** (was 0.9880); collateral value **$2,800.00**; A's HF about **0.99** (red); A appears in **Vault** > Liquidation queue.
- Say: "The debtor's default probability jumps from 2% to 50%. One parameter change re-prices every position; no keeper, no oracle outage."

### 7. Liquidation (B)
- Switch to B. **Vault** > "Liquidation queue" > row A > **Liquidate** > USDC to repay `1200` > **Approve & liquidate**.
- Expect: B repays **$1,200.00** and receives **1,800 INV-ACME** (5% bonus); A keeps **2,200** collateral; A's debt about **$1,200.00**, HF about **1.09**.
- Say: "HF is between 0.95 and 1, so the close factor limits B to 50% of the debt. B earns the 5% bonus, A is back above water."

### 8. Maturity and settlement (Operator, A, B)
- Operator: **Admin** > "Lifecycle" > **Fill shortfall (...)** (about $100,000) > **Approve & fund** > **Mark settled**. Status badge becomes **Settled**, fair value **$1.0000**.
- A: **Vault** > position card > **Settle collateral at par** (redeems 2,200, repays about 1,200, pays out the rest).
- B: **Portfolio** > Holdings > INV-ACME row > **Redeem at par** > amount `1800` (or Max) > **Redeem**. Fallback if the button is missing (B is anvil account 2, unlocked):

  ```bash
  INV=$(grep -o '"INV_ACME": *"[^"]*"' deployments/31337.json | cut -d'"' -f4)
  cast send "$INV" "redeem(uint256)" 1800000000000000000000 \
    --from 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC --unlocked --rpc-url http://127.0.0.1:8545
  ```
- Expect: A receives about **$1,000.00**, ending near **$9,580.00**; B receives **$1,800.00**, ending **$5,600.00** plus **5,000 shares**; **Portfolio** for either wallet shows no debt and the full Activity history.
- Say: "The invoice settles at par. Everyone is made whole, lenders lost nothing, and every step is in the on-chain activity log with explorer links."

Close on **Portfolio** (as A, then B): net worth, holdings (wallet + locked collateral), dividends, loans, lending position, activity.

## Recovery tips

| Symptom | Fix |
|---|---|
| Gold shows "Stale" / borrow or liquidate on GOLD-1G is blocked | Operator: **Admin** > "Gold price feed" > **Refresh price (same value)** (prices expire after 24 h of chain time, so large warps trigger it) |
| MetaMask tx stuck, "nonce too high", or "already known" after restarting anvil | MetaMask Settings > Advanced > **Clear activity tab data**, reload the page, retry |
| Chain in a bad state | `scripts/dev-down.sh && scripts/dev-up.sh && scripts/export-abis.sh`, hard-reload the page, clear MetaMask activity data, warp again (`evm_increaseTime 700`), redo step 1 (KYC and USDC were wiped) |
| Header shows "KYC expired" or buys revert with "recipient not verified" | **Onboarding** > **Renew self-attestation (testnet)** (30-day expiry on chain time; big warps expire it) |
| "Unsupported network" banner | Switch MetaMask to `Anvil` (31337); on Base Sepolia use 84532 and make sure `deployments/84532.json` was exported |
| Admin tab missing | Connected account is not Operator (account 0) |
| INV-ACME fair value not 0.9880 | Warp not applied or chain restarted since; re-run the warp. Before maturity the value is slightly lower |
| Listing missing in order book | Hidden when the seller's balance or allowance is below the remaining amount; step 3 may already have been done |
| A not in Liquidation queue | PD change not applied yet, or A synced to HF at or above 1; check Admin > Risk config shows PD 5000 |
| "underfunded" on Mark settled | Run **Fill shortfall** then **Approve & fund** first; the operator has about 1,000,000 mock USDC from the deploy |
| Need more mock USDC | **Onboarding** faucet (max 10,000 per call) or Admin > Treasury > Mint USDC |

---

# Asset onboarding journey (work order to token to loan to repayment)

A company (the **issuer**) holds a work order that another company (the **debtor**) owes it. The issuer gets it confirmed by the debtor and approved by the platform's validation desk, tokenizes it, sells part of it at a discount, investors borrow against it, and the debtor pays at the due date. Every step is a click in the UI, and every alternative branch (changes requested, reject, withdraw, dispute, suspend, cancel, late payment, grace, cure, default, liquidation, write-off, pause) can be triggered by hand. Binding spec: [ONBOARDING-SPEC.md](ONBOARDING-SPEC.md) (roles 1.2, checks 3, events 4). Automated version: `e2e/onboarding.spec.ts`.

All company names are fictitious.

## Wallets

| Acct | MetaMask name | Address | Persona | Seeded with |
|---|---|---|---|---|
| 0 | Admin | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | Platform admin, servicer / operator, risk admin, KYC admin | existing seed |
| 1 | A | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | Investor / borrower | nothing |
| 2 | B | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | Lender / liquidator | nothing |
| 3 | Harbor (issuer) | `0x90F79bf6EB2c4f870365E785982E1f101E93b906` | **Harbor Metalworks Ltd**, the issuer | 10,000 USDC; no KYC, not an issuer yet |
| 4 | Summit (debtor) | `0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65` | **Summit Construction Co**, the debtor | 100,000 USDC; no KYC |
| 5 | Validation desk | `0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc` | **Platform validation desk (admin team)**: the credit reviewer ("admin approving") | 1,000 USDC; `VALIDATOR_ROLE`; no KYC (not needed to review) |

Why approval is not done by account 0: the key that grants roles, sets limits and cancels must not also approve credit (four-eyes rule). The contract refuses to give the platform admin `VALIDATOR_ROLE` (`"admin cannot be validator"`), so "the admin approves" is done by the platform's validation desk wallet, account 5.

### Import accounts 3, 4 and 5 into MetaMask

The private keys are anvil's public test keys, printed by `scripts/dev-up.sh` into `.dev/anvil.log`. Never use them on a real network.

```bash
grep -A8 '^Private Keys' .dev/anvil.log     # lines (3), (4) and (5) are Harbor, Summit and the Validation desk
```

1. MetaMask > account menu > **Add account or hardware wallet** > **Import account** > paste the key on line `(3)` > rename the account **Harbor (issuer)**.
2. Repeat with line `(4)` (**Summit (debtor)**) and line `(5)` (**Validation desk**). Accounts 0 to 2 are imported as in the 8-step demo above.
3. Connect each account to the app once (switch account in MetaMask, click **Connect**). The app follows the active account; the header shows the persona label on 31337.
4. After any chain restart: Settings > Advanced > **Clear activity tab data**.

Prep: `scripts/dev-down.sh && scripts/dev-up.sh && scripts/export-abis.sh`, then `cd web && pnpm dev`. The 8-step demo and this journey can run on the same chain in either order (this journey uses deltas). Sample documents: any PDF, PNG or JPEG under 5 MB; `e2e/fixtures/work-order.pdf` and `e2e/fixtures/company-profile.pdf` are tiny fictitious ones. Uploaded documents are stored by the web server under `web/.data/documents/` and are publicly downloadable (demo storage): use fictitious documents only.

## Where things are

| Tab | Who sees it | What it is for |
|---|---|---|
| **Journey** | any connected wallet | "Acting as" panel (your roles and **Your next actions**, each linking to the exact screen), demo wallet directory, every application as a stepper, **Time machine** (local anvil only). `/journey/<id>` shows the full timeline and the **branch map**: every transition possible from the current state, who may do it, and whether your wallet can |
| **Issuer** | wallets that applied as issuer | profile and exposure, **New work order**, **My applications** (respond to changes, withdraw, tokenize, expire), **My tokens** (list, cancel listing, redeem at par) |
| **Review** | validators and the platform admin | Queue / Mine / All; detail with document hash check, debtor KYC source, history of the same document or reference, risk parameter form with live fair value preview; Claim, Approve, Request changes, Reject, Release |
| **Debtor** | wallets named as debtor | Confirm (exact terms), Dispute, Pay, Reconcile |
| **Admin** > `#onboarding` | platform admin | Roles & participants, Issuer applications, Onboarding settings (limits, tenor, servicer, pause), Open applications (cancel, tokenize, release, expire), Onboarded asset servicing (grace, cure, default, re-rate PD, reconcile, write off) |
| **Market**, **Vault**, **Portfolio** | everyone | onboarded tokens (`WO-<id>`) appear automatically with a provenance block (issuer, debtor, approving validator, application link, document) |

Every disabled button shows why (tooltip and text under it); every transaction shows a pending, confirmed or failed toast. Deadlines use chain time, so use the **Time machine** (or `cast rpc evm_increaseTime <s> && cast rpc evm_mine`) instead of waiting.

## Happy path

| # | Account | Tab > control | Expected |
|---|---|---|---|
| 1 | Harbor (3) | **Onboarding** > **Testnet self-attest** | header **KYC verified** |
| 2 | Harbor (3) | **Journey** > Your next actions > **Apply as issuer** (opens Issuer) > Company name `Harbor Metalworks Ltd`, upload a profile PDF > **Apply as issuer** | status **Issuer Pending**, "Waiting for platform admin approval."; the admin's bell and next actions show "Review issuer application" |
| 3 | Admin (0) | **Admin** > Issuer applications > Harbor row > **Approve** | **Issuer Approved**; Harbor sees the **Issuer** tab and the New work order form |
| 4 | Harbor (3) | **Issuer** > New work order: debtor `Summit Construction Co`, wallet `0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65`, reference `SC-2026-0142`, face amount `50000`, due in `7` days, upload the work-order PDF > **Submit work order** | application **#n Submitted**, revision 1, debtor pending; exposure 50,000 / 250,000 |
| 5 | Summit (4) | **Onboarding** > **Testnet self-attest**; the **Debtor** tab appears > #n > **Confirm work order** > the dialog shows amount, due date, reference, document hash, revision > tick the box > **Confirm work order** | debtor **Confirmed (rev 1)** |
| 6 | Validation desk (5) | **Review** > Queue > #n > **Claim** (or **Review** then **Claim**) | **InReview**, claimed by the desk |
| 7 | Validation desk (5) | **Review** > #n detail: document "Hash matches on-chain record"; debtor KYC source "Self-attested (testnet)" (amber, expected on the demo chain); no prior history; risk form defaults PD 3%, LGD 60%, discount 12%, max LTV 70%, threshold 80%, bonus 5%; preview fair value about $0.98 > **Approve** > tick "Debtor identity verified off-chain", note `Called Summit AP desk; PO confirmed` > **Approve application** | **Approved**; the note shows in the provenance card |
| 8 | Harbor (3) | **Issuer** > #n > **Tokenize** | **Tokenized**: token **WO-n**, 50,000 tokens in Harbor's wallet; **Market** shows a WO-n card with provenance |
| 9 | Harbor (3) | **Issuer** > My tokens > WO-n > amount `20000`, price `0.96` > **Approve WO-n** (step 1) > **List on marketplace** (step 2) | order book shows WO-n 20,000 @ $0.96 |
| 10 | A (1) | (fresh chain: **Onboarding** > self-attest + **Get test USDC**) **Market** > WO-n row > **Buy** `5000` > **Approve & buy** | A pays **$4,800.00** and holds 5,000 WO-n (also in **Portfolio**); Harbor's fills table shows the fill |
| 11 | B (2) | (fresh chain: self-attest + faucet) **Vault** > Lend USDC > Supply `5000` > **Approve & supply** | vault cash +5,000 |
| 12 | A (1) | **Vault** > Borrow against RWA > pick **WO-n** > Deposit collateral `5000`, Borrow USDC `2000` > **Deposit & borrow** | **WO-n position** card; HF about 1.96 |
| 13 | any | **Journey** > Time machine > **Jump to due date of #n** (or **+7 days**, then **+1 day** if still before the due time) | #n stage **Overdue** |
| 14 | Summit (4) | **Debtor** > #n > **Pay 50,000.00 USDC** > **Approve & pay (2 steps)** | #n **Repaid**; WO-n token **Settled**, fair value $1.0000; Harbor's exposure released |
| 15 | A (1) | **Vault** > WO-n position > **Settle collateral at par** | 5,000 tokens redeemed at $1, debt (about $2,000 plus interest) repaid, about $3,000 to A |
| 16 | Harbor (3) | **Issuer** > My tokens > WO-n shows "You still have a live listing at $0.9600; cancel it" > **Cancel listing** (required: otherwise anyone could still buy $1-redeemable tokens at $0.96) > **Redeem at par** `45000` > **Redeem WO-n** | Harbor receives **$45,000.00**; total 4,800 + 45,000 = 49,800 for a 50,000 order |
| 17 | any | **Journey** > #n | full timeline from submission to redemption, with actors and chain times |

## Alternative branches

Each starts from a fresh application (use references `SC-2026-0143`, `SC-2026-0144`, ...) unless it says otherwise. To steer by hand, open **Journey** > the application: the branch map lists every action available from its current state, who can take it and a link to the screen.

| Branch | Steps | Expected |
|---|---|---|
| B1 Request changes > resubmit | after step 6: Desk > **Request changes** "Amount does not match the signed PO; please attach page 2" > Harbor > Issuer > #n shows the note > **Respond to changes**: amount `48000`, new PDF, note > **Resubmit** > Desk claims again: **Approve** is disabled with "Waiting for the debtor to confirm revision 2" > Summit **Confirm** (rev 2) > Desk approves | InReview > ChangesRequested > Submitted (rev 2, debtor pending) > InReview > Approved |
| B2 Reject | after a claim: Desk > **Reject** "Debtor signature missing" | **Rejected**; exposure released; document and reference free again. Harbor submits the same document as a new application (or **Submit again** on the rejected card): its review detail shows "Same document as #n: Rejected by 0x9965...: Debtor signature missing" and an amber **Possible re-shopping** banner |
| B3 Withdraw | Harbor > **Withdraw** while Submitted, InReview or ChangesRequested | **Withdrawn**; document and reference free; a later resubmission shows "Withdrawn while InReview" in its history |
| B4 Debtor dispute (and recovery) | Summit > **Dispute** "We never ordered these items" | debtor **Disputed**; Desk's **Approve** disabled ("Debtor disputed: We never ordered these items."); Desk rejects (B2) or requests changes (B1). A mistaken dispute or confirmation is fixed by Desk **Request changes** "Debtor asks to re-respond" > Harbor **Resubmit** with unchanged terms > Summit responds again on revision 2 |
| B5 Issuer gate | another wallet applies and Admin **Reject**s it (it can re-apply after 1 day of chain time); or Admin > Issuer applications > Harbor > **Suspend** (reason) | suspended Harbor: Submit, Resubmit and Tokenize disabled ("Issuer is Suspended; work orders are blocked."), and the desk cannot claim or approve its applications (same text); Admin **Reinstate** restores everything |
| B6 Admin cancel | Admin > Open applications > a Submitted / InReview / ChangesRequested / Approved row > **Cancel** "Debtor entered administration" | **Cancelled**; claim cleared; Tokenize gone; exposure and locks released |
| B7 Separation of duties | Admin > Roles & participants > role `AssetOnboarding VALIDATOR_ROLE` > **Use my address** | **Grant** disabled: "Admins cannot approve credit (four-eyes rule). Use the Platform validation desk wallet." Granting VALIDATOR to Harbor is refused ("This address is an issuer and cannot be a validator.", on chain `"issuer cannot be validator"`); granting onboarding admin to Harbor is refused ("This address is an issuer and cannot be an onboarding admin.", on chain `"issuer cannot be admin"`). Harbor naming the desk (account 5) as the debtor: the desk's **Claim** is disabled ("You are the issuer or debtor on this work order.") |
| B8 Late > grace > pay (cure) | after step 13 (overdue, unpaid): Admin > Onboarded asset servicing > WO-n **Enter grace** (optionally **Re-rate PD** to 20%) > Summit **Pay** | token in grace for 48 h; the payment cures and settles in one transaction; timeline shows it was paid during grace |
| B9 Late > grace > manual cure | Admin **Enter grace**, then **Cure** (payment plan agreed off-chain) | token back to Active, still Overdue until paid |
| B10 Late > default | Admin **Enter grace** > Time machine **+1 day** twice (48 h) > **Mark defaulted** | token **Defaulted**; fair value face x (1 - LGD) = **$0.4000**; Summit's Pay disabled ("The asset was marked defaulted; on-chain payment is closed."); Market hides its listings under **Show stale listings** |
| B11 Liquidation | with A's WO-n loan open (step 12), do B10 (or Re-rate PD to 50%) | A's HF falls below 1 and A appears in **Vault** > Liquidation queue; B **Liquidate** repays part of the debt and receives WO-n with the 5% bonus |
| B12 Write off | after B10: Admin > Onboarded asset servicing > WO-n **Write off** "Debtor insolvent; recovery handled off-chain" | application **Written off**; Harbor's exposure drops by the face amount and "Written off to date" shows it in red; the token stays Defaulted |
| B13 Out-of-band settlement | on an overdue order, settle the token outside the app as the servicer (account 0), e.g. the debtor paid by bank transfer (no UI on purpose). Copy the WO-n token address from Issuer > My tokens or the Market card, then run the commands below | stage **Settled (reconcile)**; Summit's Pay disabled ("Settled outside the app: use Reconcile"); anyone clicks **Reconcile settlement** (Debtor tab or Admin servicing) > **Repaid**, exposure released |
| B14 Expire | a Submitted order whose due date passes (Time machine) | "Past due date: can be expired" chip; anyone clicks **Expire** > **Expired**; exposure and locks released |
| B15 Revoked validator | Desk claims #n; Admin > Roles > `VALIDATOR_ROLE`, address `0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc` > **Revoke** | Desk's Approve / Reject / Request changes disabled and a red banner asks an admin to release its claims; the Roles card lists the claim with **Release claim**; after release #n is back in the Queue; Admin grants the role again |
| B16 Pause | Admin > Onboarding settings > **Pause onboarding** | Submit, Claim, Approve and Tokenize disabled ("Onboarding is paused by the platform admin."); withdraw, dispute, **Pay**, release, cancel, expire, reconcile and **Write off** still work; **Unpause onboarding** |

B13 commands (anvil only; account 0 is unlocked and is the servicer; `FACE` is the face amount in USDC with 6 decimals, e.g. `50000000000` for 50,000):

```bash
export PATH="$HOME/.foundry/bin:$PATH"
USDC=$(jq -r .MockUSDC deployments/31337.json)
TOKEN=0x...            # WO-n token address
FACE=50000000000
ADMIN=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
cast send "$USDC" "approve(address,uint256)" "$TOKEN" "$FACE" --from "$ADMIN" --unlocked
cast send "$TOKEN" "fundSettlement(uint256)" "$FACE" --from "$ADMIN" --unlocked
cast send "$TOKEN" "markSettled()" --from "$ADMIN" --unlocked      # only after the due date (maturity)
```

## Onboarding recovery tips

| Symptom | Fix |
|---|---|
| Issuer / Review / Debtor tab missing | Issuer appears after the wallet applies (start from Journey > Apply as issuer); Review needs `VALIDATOR_ROLE` (account 5) or the platform admin; Debtor appears once a work order names the wallet |
| Submit disabled with "This document is already attached to application #n." | the same file is attached to an open application; upload a different document, or withdraw / cancel #n first |
| Approve disabled with "Waiting for the debtor to confirm revision n" | switch to Summit (4) > Debtor > **Confirm work order** for the current revision |
| Pay disabled with "Payable from ..." | the due date (chain time) has not passed; use the Time machine |
| After big warps: "KYC expired" or GOLD-1G "Stale" | Onboarding > **Renew self-attestation (testnet)**; Admin > Gold price feed > **Refresh price (same value)** |
