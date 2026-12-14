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
- [ ] `scripts/export-abis.sh`, then `cd web && pnpm dev`; open http://localhost:3000/portfolio (`/` is now the landing page; the app starts at `/portfolio`).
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
