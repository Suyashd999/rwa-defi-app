# RWA Vault: tokenize, invest, lend and borrow against real-world assets

Hackathon problem statement **PS-03**: tokenize a real-world asset on a testnet, then invest, lend and borrow against it.

RWA Vault puts two real-world assets on-chain as KYC-gated ERC-20s: **INV-ACME** (an invoice paying 1 USDC per token at maturity, a cash-flow asset) and **GOLD-1G** (1 token = 1 gram of vaulted gold, a commodity). Verified investors buy them on a compliant marketplace, hold them with dividends streamed to their wallet, deposit them as collateral in a lending vault, and borrow USDC against them. A transparent on-chain risk engine prices every asset (PD/LGD/discount-rate for the invoice, a guarded spot feed for gold), drives loan-to-value limits and liquidations, and a single Portfolio screen shows holdings, debt, health factor, dividends and full on-chain history.

Built with Solidity 0.8.24 / OpenZeppelin 5.7 / Foundry on the contract side and Next.js 15 / wagmi 2 / viem 2 / RainbowKit on the web side. Runs on local anvil (31337) and Base Sepolia (84532). No indexer: history is read client-side with `getLogs` from the deploy block.

## Asset onboarding: from a work order to a token

Any company can bring its own receivable on-chain. An **issuer** that holds a work order owed to it by another company (the **debtor**) applies, is approved by the platform admin, submits the work order with its document, gets the exact terms confirmed by the debtor and approved by the **Platform validation desk** with risk parameters, then tokenizes it as `WO-<id>` (1 token = 1 USDC of face value). The token is listed in the RiskEngine on approval terms, so it is immediately buyable on the Market and usable as Vault collateral. When the debtor pays at the due date, the token settles and every holder redeems at par. Every step and every alternative branch (changes requested and resubmission, reject, withdraw, debtor dispute, issuer suspension, admin cancel, expiry, late payment, grace, cure, default, liquidation, write-off, out-of-band settlement, pause) is a click in the UI, with the reason shown on every disabled button.

| Role | Held by (local demo) | Can |
|---|---|---|
| Platform admin | account 0 (`DEFAULT_ADMIN_ROLE` on `AssetOnboarding`) | approve / reject / suspend / reinstate issuers, limits and tenor, servicer, roles, cancel open applications, write off defaulted ones, pause; can never approve credit (four-eyes rule, enforced on chain) |
| Issuer | account 3, Harbor Metalworks Ltd (issuer status in `AssetOnboarding`) | submit, resubmit, withdraw, tokenize its approved work orders, list and redeem its tokens |
| Validator ("Platform validation desk") | account 5 (`VALIDATOR_ROLE`) | claim, request changes, approve with risk parameters and a debtor-identity note, reject; never on a work order where it is issuer or debtor |
| Debtor | account 4, Summit Construction Co (per application) | confirm the exact terms (bound to a terms hash), dispute, pay on or after the due date |
| Servicer / operator | account 0 (`OPERATOR_ROLE` on each WO token) | enter grace, cure, mark defaulted, settle out of band |
| Investor, lender, borrower, liquidator | any KYC-verified wallet (accounts 1 and 2) | buy, supply, borrow against WO tokens, liquidate |

New pages: **Issuer**, **Review**, **Debtor**, **Journey** (role-aware "Acting as" panel with your next actions, every application as a stepper, a per-application timeline and branch map, and a local Time machine), plus onboarding cards in **Admin**. Documents are hashed (sha256) on chain and stored by the demo API (`/api/documents`, public, demo only). Contract: `contracts/src/AssetOnboarding.sol` (+ `AssetOnboardingLens` for paged reads), deployed after the existing contracts so their addresses are unchanged. Spec with every role, check and event: [docs/ONBOARDING-SPEC.md](docs/ONBOARDING-SPEC.md). Manual walkthrough with MetaMask accounts 3, 4 and 5: [docs/DEMO.md](docs/DEMO.md#asset-onboarding-journey-work-order-to-token-to-loan-to-repayment).

## PS-03 must-haves

| Must-have | Contract | Screen |
|---|---|---|
| Clear on-chain ownership records | `RWAAssetToken` (KYC-gated ERC-20 balances, immutable `documentHash` of the legal pack, `maturity`, `faceValuePerToken`); `RWAFactory.tokenByDocHash` (one token per document); `ComplianceRegistry` (who may hold) | **Portfolio** (Holdings, Activity from event logs), **Market** asset cards (document hash, status) |
| Simple, explainable risk / pricing model | `RiskEngine.fairValue` / `collateralValue` / `setConfig` / `setPrice` | **Market** (asset cards + pricing explainer), **Admin** (Risk config, Gold price feed), **Vault** (max borrow, liquidation price) |
| Dashboard of holdings | reads across all contracts (`balanceOf`, `earned`, `positions`, `healthFactor`, `shares`) | **Portfolio** (net worth, holdings, dividends, loans, lending, activity) |
| Invest | `RWAMarketplace.list` / `buy` / `cancel` (partial fills, compliance-checked) | **Market** (order book with premium/discount vs fair value) |
| Lend | `DefiLendingVault.supply` / `withdraw` (share-based, kinked rate curve) | **Vault** > Lend USDC |
| Borrow | `DefiLendingVault.depositCollateralAndBorrow` / `repay` / `withdrawCollateral` / `liquidate` | **Vault** > Borrow against RWA, Liquidation queue |

## Architecture

```mermaid
flowchart LR
  subgraph FE["Frontend (Next.js, web/)"]
    TP[Portfolio]
    TO[Onboarding]
    TM[Market]
    TV[Vault]
    TA[Admin - role holders only]
  end

  USDC[(MockUSDC<br/>6 dp, faucet)]
  REG[ComplianceRegistry<br/>KYC + system addresses]
  FAC[RWAFactory<br/>one token per document hash]
  INV[RWAAssetToken<br/>INV-ACME - cash flow]
  GOLD[RWAAssetToken<br/>GOLD-1G - commodity]
  RISK[RiskEngine<br/>fairValue, LTV, price guard]
  VAULT[DefiLendingVault<br/>lend / borrow / liquidate]
  MKT[RWAMarketplace<br/>listings + partial fills]

  FAC -- createAsset --> INV
  FAC -- createAsset --> GOLD
  REG -. isVerified .-> INV
  REG -. isVerified .-> GOLD
  REG -. isVerified .-> MKT
  REG -. isVerified .-> VAULT
  INV -- status, maturity, face --> RISK
  RISK -. fairValue / config .-> VAULT
  RISK -. fairValue .-> MKT
  GOLD -. spot price pushed by PRICE_FEEDER .-> RISK
  VAULT -- holds collateral, claims dividends --> INV
  VAULT -- holds collateral --> GOLD
  MKT -- USDC for tokens --> INV
  USDC --- VAULT
  USDC --- INV
  USDC --- MKT

  TO --> REG
  TO --> USDC
  TM --> MKT
  TV --> VAULT
  TA --> RISK
  TA --> INV
  TP --> INV
  TP --> VAULT
  TP --> MKT
```

Contract-by-contract detail, state machine and liquidation rules: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Pricing model (RiskEngine)

Cash-flow assets (INV-ACME), with `t` in seconds since now until maturity (0 after maturity):

```
FairValue = Face x (1 - PD x LGD) / (1 + r x t / 365d)
```

- Settled: `FairValue = Face`. Defaulted: `PD = 100%`, so `FairValue = Face x (1 - LGD)`.
- Commodity (GOLD-1G): last pushed spot price; reverts as "stale price" after `maxPriceAge`; a `PRICE_FEEDER` may move it at most +/-20% per push (`RISK_ADMIN` can override).
- Worked example: 60 days, PD 2%, LGD 60%, r 12% gives `0.988 / 1.019726 = 0.968888` USDC.

| Asset | Kind | Max LTV | Liq threshold | Liq bonus | Discount rate (r) | PD | LGD | maxPriceAge |
|---|---|---|---|---|---|---|---|---|
| INV-ACME | CashFlow (0) | 8000 bps | 8500 bps | 500 bps | 1200 bps | 200 bps | 6000 bps | 0 |
| GOLD-1G | Commodity (1) | 7500 bps | 8000 bps | 500 bps | 0 | 0 | 0 | 86400 s (1 day, testnet) |

Health factor `HF = collateralValue x liqThreshold / debt`; a position is liquidatable when `HF < 1`.

## Quick start (local)

Prerequisites: Foundry (`curl -L https://foundry.paradigm.xyz | bash && foundryup`; tested with forge/anvil 1.10.1), Node 22, pnpm. Dependencies in `contracts/lib` are vendored, no `forge install` needed.

```bash
# 1. chain + deploy + seed (anvil on 127.0.0.1:8545, chain 31337; writes deployments/31337.json)
scripts/dev-up.sh

# 2. ABIs -> web/src/abi, deployments -> web/src/config/deployments
scripts/export-abis.sh

# 3. web app on http://localhost:3000
cd web && pnpm install && pnpm dev
```

Stop the chain with `scripts/dev-down.sh`; for a clean slate run `dev-down.sh`, then `dev-up.sh`, then `export-abis.sh` again.

**MetaMask for anvil**

1. Add network: name `Anvil`, RPC `http://127.0.0.1:8545`, chain ID `31337`, symbol `ETH`.
2. Import anvil accounts 0 to 2 (private keys are printed in `.dev/anvil.log` by `dev-up.sh`):

   | Account | Address | Demo role |
   |---|---|---|
   | 0 | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | SPV, operator, risk admin, KYC admin (deployer, all roles) |
   | 1 | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | A, borrower |
   | 2 | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | B, lender and liquidator |

   These keys are public, well-known test keys. Never send real funds to them and never reuse them on any real network.
3. Anvil accounts already hold 10,000 ETH. For any other wallet, top up gas with `scripts/fund-demo-wallets.sh <addressA> <addressB>` (10 ETH each from account 0).

**Let INV-ACME mature.** The deploy script sets INV-ACME maturity to `now + 600s` (`MATURITY_DELAY`). The demo numbers assume maturity has passed (`t = 0`, fair value 0.988), so warp the chain:

```bash
cast rpc evm_increaseTime 700 && cast rpc evm_mine
```

(Run `export PATH="$HOME/.foundry/bin:$PATH"` if `cast` is not on your PATH.) Do this before demo step 3.

## Deploy to Base Sepolia

Step-by-step runbook (new testnet-only wallet, dry run, roles, verification, rollback): [docs/TESTNET-DEPLOY.md](docs/TESTNET-DEPLOY.md). Off 31337 the deploy seeds no demo personas and refuses anvil's public default keys.

```bash
export PRIVATE_KEY=0x...                              # funded Base Sepolia deployer; never commit it
export BASE_SEPOLIA_RPC=https://sepolia.base.org      # script refuses any chain id other than 84532
export BASESCAN_API_KEY=...                           # optional: enables contract verification
export MATURITY_DELAY=600                             # optional: seconds until INV-ACME matures (default 600)
export VALIDATOR_ADDRESS=0x...                        # optional: validation-desk wallet (not the deployer)

scripts/deploy-base-sepolia.sh     # deploys + seeds, writes deployments/84532.json
scripts/export-abis.sh             # copies it to web/src/config/deployments/84532.json
git add deployments web/src && git commit -m "chore: base sepolia deployment"
```

Then redeploy the web app on Vercel:

| Setting | Value |
|---|---|
| Root directory | `web/` |
| `NEXT_PUBLIC_BASE_SEPOLIA_RPC` | your Base Sepolia RPC URL (falls back to `https://sepolia.base.org`) |
| `NEXT_PUBLIC_DEFAULT_CHAIN_ID` | `84532` (read-only landing chain when no wallet is connected; default is 31337) |
| `NEXT_PUBLIC_WC_PROJECT_ID` | optional WalletConnect project id; without it only injected wallets (MetaMask extension) are offered |

On a public testnet you cannot warp time: INV-ACME matures `MATURITY_DELAY` seconds after deploy, so deploy at least 10 minutes before presenting. Gold prices go stale after 24 h; refresh them in Admin > Gold price feed.

## Tests

```bash
cd contracts && forge test        # 101 tests: unit, fuzz, 3 vault invariants, DemoScript.t.sol integration
cd web && pnpm test               # vitest: pricing/risk math, portfolio, vault, market, admin and activity logic
```

End-to-end browser tests (Playwright against anvil): `e2e/run.sh` runs `demo.spec.ts` (the 8-step demo) and `onboarding.spec.ts` (the asset onboarding journey and its branches); see [e2e/README.md](e2e/README.md).

`contracts/test/DemoScript.t.sol` reproduces the 8-step demo below and asserts every number.

## Demo script

Cast: **A** = account 1 (borrower), **B** = account 2 (lender and liquidator), **Operator** = account 0. Start from a fresh `dev-up.sh` and warp time as above. Full presenter runbook with clicks: [docs/DEMO.md](docs/DEMO.md).

| # | Action | Expected |
|---|---|---|
| 1 | A and B: Onboarding > faucet 10,000 USDC, then "Testnet self-attest" | both KYC verified |
| 2 | B: supply 5,000 USDC to the vault | B holds 5,000 shares; pool cash 5,000 |
| 3 | A: buy 4,000 INV-ACME at $0.98 on the Market | A pays 3,920; A USDC 6,080 |
| 4 | A: deposit 4,000 INV-ACME, borrow 2,500 USDC | collateral value 3,952; LTV 63.3%; HF about 1.3437; utilisation 50%; borrow rate 700 bps |
| 5 | Operator: distribute 2,500 USDC profit; sync A | A's 4,000 tokens earn 100; debt about 2,400; HF about 1.40 |
| 6 | Risk admin: INV-ACME PD to 5000 bps | fair value 0.70; collateral 2,800; HF about 0.9917 (liquidatable) |
| 7 | B: liquidate A for 1,200 USDC | B receives 1,800 INV-ACME; A keeps 2,200; debt about 1,200; HF about 1.09 |
| 8 | Operator: fund settlement 100,000 and mark settled; A: settle collateral; B: redeem 1,800 | A receives about 1,000; B receives 1,800 |

B's redeem in step 8 is `RWAAssetToken.redeem(uint256)`: Portfolio > Holdings > **Redeem at par** (a `cast send` fallback is in [docs/DEMO.md](docs/DEMO.md)). Borrowers' locked collateral is redeemed with Vault > **Settle collateral at par**.

End state: A about 9,580 USDC; B 5,600 USDC plus 5,000 shares; lenders lose nothing ("about" = within 1 USDC of accrued interest).

### Screenshots

| Step | Screenshot |
|---|---|
| 1 Onboarding | ![step 1](docs/screenshots/step1.png) |
| 2 Lend | ![step 2](docs/screenshots/step2.png) |
| 3 Buy on Market | ![step 3](docs/screenshots/step3.png) |
| 4 Borrow | ![step 4](docs/screenshots/step4.png) |
| 5 Dividend auto-repay | ![step 5](docs/screenshots/step5.png) |
| 6 PD downgrade | ![step 6](docs/screenshots/step6.png) |
| 7 Liquidation | ![step 7](docs/screenshots/step7.png) |
| 8 Settlement | ![step 8](docs/screenshots/step8.png) |

## Security and limitations

Hackathon software on testnets. Honest list of what is not production-grade:

- **Not audited.** 101 Foundry tests and invariants are not a substitute for a review.
- **Self-attest KYC is a testnet shortcut.** `ComplianceRegistry.selfAttest` lets anyone verify themselves for 30 days; it is gated by the immutable `testnetSelfAttest` flag, which must be deployed `false` for production, where `KYC_ADMIN` (backed by a real provider) calls `setKYC`.
- **Single admin key on testnet.** The deployer holds every role (admin, issuer, operator, risk admin, price feeder, KYC admin). In production use a Safe multisig, separate role holders and a timelock.
- **Invoice PD is set by the risk admin.** There is no decentralized oracle or on-chain credit signal; the gold price is a pushed spot value (guarded to +/-20% per push and a staleness limit), not a Chainlink feed.
- **No forced transfer or lost-key recovery.** If a holder loses a key or is de-verified, the tokens cannot be moved by an issuer or court-order function. A defaulted asset is terminal: there is no recovery-distribution path after `markDefaulted`.
- **Mock USDC with a public faucet,** and the real-world legal wrapper (SPV, assignment of the invoice, custody of gold) is represented only by the `documentHash` of an IPFS legal pack.
- The 4,000-token demo numbers assume a 1:1 USDC peg and a funded settlement pool; bad debt beyond the reserve is socialized to lenders by design (see ARCHITECTURE).

## Repo layout

```
rwa-defi-app/
  SPEC.md                    build spec (source of truth for contracts and demo numbers)
  README.md
  docs/
    ARCHITECTURE.md          contract reference, lifecycle, dividends, rates, liquidation
    DEMO.md                  presenter runbook (8-step demo + asset onboarding journey)
    ONBOARDING-SPEC.md       asset onboarding spec: roles, checks, events, UI, tests
    screenshots/             step1.png ... step8.png
  contracts/                 Foundry project (solc 0.8.24, OpenZeppelin 5.7, vendored in lib/)
    src/                     MockUSDC, ComplianceRegistry, RWAAssetToken, RWAFactory,
                             RiskEngine, DefiLendingVault, RWAMarketplace,
                             AssetOnboarding (+ AssetOnboardingLens)
    test/                    unit + fuzz + VaultInvariant + DemoScript.t.sol
    script/Deploy.s.sol      deploy + seed, anvil and Base Sepolia, writes deployments/<chainId>.json
  deployments/               <chainId>.json (addresses + deployBlock)
  scripts/
    dev-up.sh / dev-down.sh  anvil + deploy / stop
    export-abis.sh           contracts/out -> web/src/abi, deployments -> web/src/config/deployments
    fund-demo-wallets.sh     10 ETH to wallets A and B from anvil account 0
    deploy-base-sepolia.sh   guarded Base Sepolia deploy
  web/                       Next.js 15 App Router, TypeScript strict, Tailwind + shadcn/ui, wagmi/viem/RainbowKit
    src/app/                 portfolio, onboarding, market, vault, admin, issuer, review, debtor, journey routes;
                             api/documents (demo document storage)
    src/components/          per-tab components + ui/ primitives
    src/hooks/               use-deployment, use-assets, use-account-data, use-roles, use-tx, use-activity
    src/lib/                 risk math, formatting, explorer links, error decoding
    src/config/              wagmi config, contracts.ts, deployments/<chainId>.json
  e2e/                       Playwright end-to-end tests: demo.spec.ts, onboarding.spec.ts (see e2e/README.md)
```
