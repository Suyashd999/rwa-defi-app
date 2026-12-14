# E2E: the SPEC demo through the real UI

`demo.spec.ts` drives the 8-step demo script from `SPEC.md` in a real Chromium against the production
build of `web/` and a local anvil chain. Every state change is a UI click or input; `cast` is used only for
on-chain READ assertions (and the one-off time warp in `run.sh`).

Each wallet gets its own browser context with an injected EIP-1193 provider (`wallet.ts`). It forwards JSON-RPC to
anvil, which signs for its unlocked default accounts, and it is announced via EIP-6963 so RainbowKit's injected
wallet picks it up. Roles:

| Wallet   | anvil account | Role                                   |
| -------- | ------------- | -------------------------------------- |
| Operator | 0             | deployer / SPV / admin console         |
| Wallet A | 1             | borrower                               |
| Wallet B | 2             | lender and liquidator                  |

Per step the test asserts the UI value against the on-chain value, checks the Portfolio tab (net worth, holdings
including locked collateral, loans, activity) and saves a screenshot to `e2e/screenshots/` (git-ignored; the key
shots are committed under `docs/screenshots/step1.png` ... `step8.png`).
It also checks that no tab logs console errors, that the Admin nav is hidden for Wallet A, and that the
disconnected state renders.

## Asset onboarding journey (`onboarding.spec.ts`)

Runs after `demo.spec.ts` in the same `./run.sh` invocation, or alone with `./run.sh onboarding.spec.ts`. It does not
need a fresh chain: it finds applications by reference (unique per run), uses balance deltas, and B supplies its own
liquidity. Extra wallets: account 3 (Harbor Metalworks Ltd, issuer), 4 (Summit Construction Co, debtor), 5 (Platform
validation desk, validator). Covered: issuer application and admin approval; submit with a PDF from `fixtures/`,
debtor confirmation, validator claim and approval with risk parameters, tokenize, provenance on the Market, list, buy,
vault borrow, warp past the due date (`evm_increaseTime`), debtor payment, settle collateral, cancel listing, redeem;
branches: request changes and resubmit, reject and re-shopping history, document lock, conflict of interest, next
actions per persona, dispute, suspend and reinstate, admin cancel, admin cannot take VALIDATOR_ROLE, overdue, grace,
default, stale listings, liquidation queue, pause, write-off while paused; and a zero-console-error smoke for every
persona. Total chain-time warp is about 11 days, so the 30-day self-attestations stay valid. Screenshots go to
`screenshots/onboarding/`.

## Prerequisites

- Foundry (`anvil`, `forge`, `cast`) on `PATH` or in `~/.foundry/bin`, and `jq`
- Node 20+ and pnpm
- The web app built and serving on port 3200:

```bash
cd web && pnpm install && pnpm build && pnpm start -p 3200
```

## Run

```bash
cd e2e
pnpm install
npx playwright install chromium     # once
./run.sh                            # fresh chain + time warp + full walkthrough
```

`run.sh` does `scripts/dev-down.sh; scripts/dev-up.sh`, then advances anvil time by 700 s (INV-ACME matures at
deploy + 600 s, so fair value becomes 0.988) and runs `npx playwright test`. The spec refuses to start unless the chain is
fresh (A and B hold 0 USDC) and fair value is exactly 0.988, because the demo mutates state and is not re-runnable on
the same chain. Run `./run.sh` again for a second pass.

Environment overrides: `APP_URL` (default `http://localhost:3200`), `RPC_URL` (default `http://127.0.0.1:8545`).
Add `--headed` to watch it: `./run.sh --headed`.

Stop everything afterwards: `scripts/dev-down.sh` and kill the `pnpm start` process.
