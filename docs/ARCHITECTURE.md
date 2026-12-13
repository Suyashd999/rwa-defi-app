# Architecture

Seven contracts in `contracts/src/` (Solidity 0.8.24, OpenZeppelin 5.7). Amounts: USDC has 6 decimals, asset tokens 18; prices and `faceValuePerToken` are USDC (6 dp) per 1e18 tokens; rates are basis points (BPS = 10,000).

```mermaid
flowchart TB
  REG[ComplianceRegistry]
  FAC[RWAFactory] -- deploys --> TOK["RWAAssetToken x N<br/>(INV-ACME, GOLD-1G)"]
  TOK -- isVerified on every transfer --> REG
  RISK[RiskEngine] -- reads status / maturity / face --> TOK
  VAULT[DefiLendingVault] -- fairValue, config --> RISK
  MKT[RWAMarketplace] -- fairValue at fill --> RISK
  VAULT -- isVerified --> REG
  MKT -- isVerified --> REG
  VAULT <-- collateral in, dividends + redemption out --> TOK
```

## Contracts

### MockUSDC
- **Purpose:** testnet USDC stand-in, 6 decimals.
- **State/roles:** `Ownable` (deployer). `faucet(amount)` is public, max `MAX_FAUCET = 10_000e6` per call; `mint(to, amount)` owner only.
- **Events:** standard ERC-20 `Transfer`/`Approval`.

### ComplianceRegistry
- **Purpose:** single source of truth for "who may hold or trade RWA tokens".
- **State:** `identities[address] = Identity{ verified, system, expiresAt, claimHash }`; immutable `testnetSelfAttest`; `SELF_ATTEST_TTL = 30 days`.
- **Logic:** `isVerified(a) = system || (verified && expiresAt >= block.timestamp)`. Expiry is evaluated on chain time, so warping the chain can expire a user.
- **Roles:** `DEFAULT_ADMIN_ROLE` (`setSystem`, role grants), `KYC_ADMIN` (`setKYC`). `selfAttest(claimHash)` is open to everyone when the immutable flag is true (testnet only). System addresses (the vault) are always verified so the vault can custody tokens.
- **Events:** `KYCStatusUpdated(user, verified, expiresAt, claimHash)`, `SystemAddressSet(account, allowed)`.

### RWAFactory
- **Purpose:** the ownership registry of tokenized documents: one token per legal-document hash.
- **State:** `tokenByDocHash[bytes32]`, `allAssets[]`, `assetCount()`.
- **Roles:** `createAsset(name, symbol, usdc, registry, admin, maxSupply, faceValuePerToken, maturity, documentHash)` requires `DEFAULT_ADMIN_ROLE`; reverts `document already tokenized` on a repeated hash. The `admin` passed in receives admin/issuer/operator roles on the new token.
- **Events:** `AssetCreated(token indexed, documentHash indexed, symbol)`.

### RWAAssetToken
- **Purpose:** one ERC-20 per real-world asset, compliance-gated, with a built-in cash-flow distributor, lifecycle and par redemption.
- **Immutables:** `usdc`, `registry`, `maxSupply`, `faceValuePerToken`, `maturity`, `documentHash` (digest of the IPFS legal pack).
- **State:** `status` (`Active, GracePeriod, Defaulted, Settled`), `graceEndsAt`, `settlementPool`, `accPerToken`, per-account `paidAcc`/`owed`, internal `carry`; `GRACE = 48 hours`.
- **Transfer rules (`_update`):** reverts unless the recipient is verified (mint and transfer), and unless the sender is verified on plain transfers. Burns (redeem) skip the check, so an expired-KYC holder can still redeem after settlement. Every movement first checkpoints both sides' dividends. `whenNotPaused`.
- **Roles:** `ISSUER_ROLE` (`mintAsset`, up to `maxSupply`, only while `Active`), `OPERATOR_ROLE` (`distributeProfit`, `enterGrace`, `cure`, `markDefaulted`, `fundSettlement`, `markSettled`), `DEFAULT_ADMIN_ROLE` (`pause`/`unpause`).
- **Holder functions:** `claimDividends()`, `redeem(amount)` (only when `Settled`; pays `amount x face / 1e18`), `earned(account)`.
- **Events:** `ProfitDistributed(amount, accPerToken)`, `DividendsClaimed(account, amount)`, `StatusChanged(status, graceEndsAt)`, `Redeemed(holder, tokens, usdcPaid)` plus ERC-20 `Transfer`.

### RiskEngine
- **Purpose:** the pricing and risk-parameter oracle for every other contract.
- **State:** `config[asset] = Config{ kind, listed, maxLtvBps, liqThresholdBps, liqBonusBps, discountRateBps, pdBps, lgdBps, maxPriceAge }`; `spot[asset] = Price{ usdPerToken, updatedAt }`; `MAX_MOVE_BPS = 2000`.
- **Roles:** `RISK_ADMIN` (`setConfig`; may override the price guard), `PRICE_FEEDER` (`setPrice`, +/-20% per push once a price exists).
- **`setConfig` validation:** `liqThreshold > maxLtv`; `PD, LGD <= 100%`; `liqThreshold x (1 + bonus) < 100%` ("bonus unpayable"), which is the liquidation-bonus cap: at the liquidation threshold the collateral must still cover debt plus bonus.
- **Views:** `fairValue(asset)` (USD per 1e18 tokens, 6 dp), `collateralValue(asset, amount)`.
- **Events:** `ConfigSet(asset, cfg)`, `PriceSet(asset, usdPerToken)`.
- Formula and parameters: see [README](../README.md#pricing-model-riskengine). Grace status does not change the price; only `Defaulted` (PD = 100%) and `Settled` (face) do. Operators express stress in `GracePeriod` by raising PD.

### DefiLendingVault
- **Purpose:** USDC money market: lenders supply, borrowers post RWA tokens, interest accrues on a kinked curve, dividends on collateral auto-repay debt.
- **State:** `cash`, `reserves`, `totalShares`, `shares[user]`; `borrowIndex` (RAY, 1e27), `totalScaledDebt`, `lastAccrual`; `positions[asset][user] = Position{ collateral, scaledDebt, divPaid }`; `totalCollateral[asset]`, `divAcc[asset]`, `divClaimable[asset][user]`.
- **Constants:** `BASE 200`, `SLOPE1 800`, `SLOPE2 10_000`, `KINK 8_000`, `RESERVE_FACTOR 1_000`, `CLOSE_FACTOR 5_000`, `FULL_LIQ_HF 0.95e18`, `DUST_DEBT 100e6`.
- **Roles:** `DEFAULT_ADMIN_ROLE` only for `seedReserve(amount)` (adds to `cash` and `reserves`). Everything else is permissionless; supply and borrow require a verified caller.
- **Lender:** `supply(amount)`, `withdraw(shareAmount)` (limited by `cash`). Shares price: `amount x totalShares / lenderAssets()`, where `lenderAssets = cash + debt - reserves`.
- **Borrower:** `depositCollateralAndBorrow(asset, collateralAmount, borrowAmount)`, `repay(asset, onBehalf, amount)`, `withdrawCollateral(asset, amount)`, `claimDividends(asset)`, `sync(asset, user)` (anyone), `settleCollateral(asset, user)` (anyone, after settlement).
- **Views:** `borrowRateBps()`, `lenderAssets()`, `debtOf(asset, user)` (rounds up), `healthFactor(asset, user)` (1e18 = 1.0; `uint256.max` with no debt).
- **Events:** `Supplied`, `Withdrawn`, `Borrowed`, `Repaid`, `AutoRepaid`, `CollateralWithdrawn`, `Liquidated(asset, user, liquidator, repaid, seized)`, `BadDebt(asset, user, amount, coveredByReserve)`, `CollateralSettled(asset, user, paid, debtRepaid)`.
- The vault does not read asset `status`; stress reaches it only through `RiskEngine.fairValue` (it reverts for a stale gold price, which blocks borrowing, withdrawing collateral while in debt, and liquidating GOLD-1G until the price is refreshed; repay and dividend claims keep working).

### RWAMarketplace
- **Purpose:** minimal compliant secondary market, USDC for RWA tokens at a seller-set price per token.
- **State:** `listings[id] = Listing{ seller, asset, remaining, pricePerToken }`, `nextId`.
- **Logic:** `list(asset, amount, pricePerToken)` (verified sellers; no escrow, the seller keeps the tokens and grants the marketplace an allowance); `buy(id, amount)` supports partial fills, `cost = ceil(amount x price / 1e18)`, pays seller USDC and pulls tokens via `transferFrom`, atomically; token compliance applies to the buyer on the transfer. `cancel(id)` by the seller. A listing the seller can no longer honour (moved tokens, revoked allowance) simply reverts on `buy`; the UI hides such listings.
- **Events:** `Listed`, `Cancelled`, `Filled(id, buyer, amount, usdcPaid, fairValueAtFill)` (records the oracle price at each fill for premium/discount history).

## Asset lifecycle

```mermaid
stateDiagram-v2
  [*] --> Active
  Active --> GracePeriod: enterGrace() OPERATOR (graceEndsAt = now + 48h)
  GracePeriod --> Active: cure() OPERATOR
  GracePeriod --> Defaulted: markDefaulted() OPERATOR, only after graceEndsAt
  Active --> Settled: markSettled() OPERATOR, only after maturity and once settlementPool covers supply x face
  Defaulted --> [*]: terminal
  Settled --> [*]: redeem() at par, dividends still claimable
```

- `fundSettlement(amount)` can be called in any state; it only adds USDC to `settlementPool`.
- `mintAsset` requires `Active`. `markSettled` requires `Active` (a grace-period asset must be cured first).
- Fair value by state: Active and Grace use the configured PD; Defaulted uses PD = 100% (`Face x (1 - LGD)`); Settled uses `Face`.
- `Defaulted` is terminal in this version: no recovery-distribution path.

## Dividend accumulator

Cash flows (invoice payments) are pushed pro rata with a gas-constant accumulator, at two levels.

**Token level (`RWAAssetToken`).** `distributeProfit(amount)` pulls USDC and does `accPerToken += (amount x 1e30 + carry) / totalSupply`, keeping the division remainder in `carry`. Each account has `paidAcc` and `owed`. On every balance change (mint, burn, transfer) both sides are checkpointed: `owed = earned(a)`, `paidAcc = accPerToken`, where `earned(a) = owed[a] + balanceOf(a) x (accPerToken - paidAcc[a]) / 1e30`. Buying or receiving tokens later never captures earlier dividends. Demo step 5: `2,500e6 x 1e30 / 100,000e18 = 2.5e13` per token; the vault's 4,000e18 tokens `earned` exactly 100e6 (100 USDC). Rounding is always down, so the contract never pays out more than it received (fuzz-tested).

**Vault level (per-borrower pass-through).** Collateral sits in the vault, so the vault is the token holder. On any `_sync` it `claimDividends()` from the token, then `divAcc[asset] += received x 1e30 / totalCollateral[asset]`. Each position owes `pending = collateral x (divAcc - divPaid) / 1e30`, which is applied first to the borrower's debt (`AutoRepaid`); any excess lands in `divClaimable` (withdraw with `claimDividends(asset)`). `depositCollateralAndBorrow` syncs before changing collateral, so a new depositor cannot take earlier dividends. Anyone can call `sync(asset, user)`.

## Interest rate curve

Utilisation `u = debt / (cash + debt)`. Borrow rate (BPS per year):

```
u <= 80%:  200 + 800 x u / 80%
u >  80%:  1000 + 10,000 x (u - 80%) / 20%
```

| u | 0% | 50% | 80% (kink) | 90% | 100% |
|---|---|---|---|---|---|
| borrow rate | 2% | 7% | 10% | 60% | 110% |

Interest accrues into `borrowIndex` on every state-changing call (`borrowIndex += borrowIndex x rate x dt / (BPS x year)`); user debt is `scaledDebt x borrowIndex / 1e27`. 10% of interest (`RESERVE_FACTOR`) goes to `reserves`, the rest to lenders through the share price. Supply APR shown in the UI = borrow rate x utilisation x 90%.

## Liquidation

`liquidate(asset, borrower, repayAmount)` is permissionless; the liquidator pays USDC and receives collateral.

1. Syncs interest and dividends, then requires `HF < 1`, with `HF = collateral x fairValue x liqThreshold / debt`.
2. **Close factor:** at most 50% of debt (`CLOSE_FACTOR`), except **full liquidation** when `HF < 0.95` (`FULL_LIQ_HF`) or when debt is dust (`<= 100 USDC`, `DUST_DEBT`).
3. **Bonus:** seized tokens = `repay x (1 + liqBonus) / fairValue` (INV-ACME and GOLD-1G: 5%). The bonus is capped by construction (`setConfig` rejects `threshold x (1 + bonus) >= 100%`) and seizure is capped at the borrower's collateral, with `repay` recomputed down if so.
4. **Bad debt:** if collateral reaches zero with debt left, the debt is removed (`_absorbBadDebt`), `reserves` pay first, and any remainder lowers `lenderAssets`, i.e. it is shared by lenders through the share price (`BadDebt` event shows the amount and how much the reserve covered).

Demo step 7: debt 2,400, price 0.70, HF 0.9917 (above 0.95, so 50% cap = 1,200). B repays 1,200 and receives `1,200 x 1.05 / 0.70 = 1,800` tokens.

## Settlement flow

1. After `maturity`, the operator `fundSettlement(amount)` with at least `totalSupply x face / 1e18` USDC in the pool (the SPV collects the invoice off-chain).
2. `markSettled()` flips `status` to `Settled`; `RiskEngine.fairValue` returns face, so positions re-price to par.
3. Direct holders call `redeem(amount)`: tokens burn, `amount x face / 1e18` USDC is paid from the pool (no KYC check on the burn).
4. Borrowers' collateral is redeemed by `DefiLendingVault.settleCollateral(asset, user)` (callable by anyone): the vault redeems the collateral, repays the user's debt from proceeds, sends the remainder to the user, and writes off any residual debt (reserves first, then lenders) so debt never outlives collateral.

Demo step 8: A's 2,200 collateral redeems for 2,200 USDC, 1,200 repays the debt, A receives about 1,000; B redeems 1,800 for 1,800.

## Invariants and tests

`contracts/test/VaultInvariant.t.sol` runs a randomized handler (supply, withdraw, borrow, repay, withdrawCollateral, sync, liquidate, price shocks, time warps) against three invariants: vault USDC balance covers `cash` plus claimable dividends; the collateral ledger matches the token balance; the debt ledger is consistent. `DemoScript.t.sol` is the end-to-end integration test of the 8-step demo.
