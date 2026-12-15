# Base Sepolia (84532) testnet deploy runbook

Deploys the full RWA Vault stack (including AssetOnboarding) to the public Base Sepolia testnet and points the web app at it. **Testnet only: no real money is involved.** Local anvil (31337) behaviour and addresses are unchanged.

## 1. Prerequisites

- Foundry (`export PATH="$HOME/.foundry/bin:$PATH"`), Node 22, pnpm, `jq`.
- **A NEW wallet used only for this testnet.** Never reuse a wallet that has ever held real funds, and never use an anvil default key: `Deploy.s.sol` refuses all ten anvil default accounts (public keys) on any chain other than 31337.
  Create one with `cast wallet new` in your own terminal and keep the key in your password manager.
- Fund that wallet with free Base Sepolia test ETH from a Base Sepolia faucet. The deploy needs about 0.0003 ETH (see section 3); 0.01 test ETH leaves plenty of headroom.
- Separate testnet wallets (also new, also funded with a little test ETH for gas) for the other roles: a **validation desk** (validator), an **issuer** and a **debtor**. See section 5.

## 2. Commands

Run these **in your own terminal**. Never paste the private key into chat, a file, or a committed `.env`.

```bash
cd rwa-defi-app
export PATH="$HOME/.foundry/bin:$PATH"

read -rs PRIVATE_KEY && export PRIVATE_KEY            # paste the testnet deployer key; not echoed, not in history
export BASE_SEPOLIA_RPC=https://sepolia.base.org       # or your own RPC; the script refuses any chain id other than 84532
export VALIDATOR_ADDRESS=0x...                          # optional: validation-desk wallet (must NOT be the deployer)
# export BASESCAN_API_KEY=...                           # optional: enables contract verification
# export MATURITY_DELAY=600                             # optional: seconds until INV-ACME matures (default 600)

# 1) Simulate first: sends nothing, writes nothing.
DRY_RUN=1 scripts/deploy-base-sepolia.sh

# 2) Real deploy (26 transactions with VALIDATOR_ADDRESS set, 25 without; sent one by one with --slow).
scripts/deploy-base-sepolia.sh                          # writes deployments/84532.json

# 3) Copy ABIs + deployment into the web app.
scripts/export-abis.sh                                  # writes web/src/config/deployments/84532.json

unset PRIVATE_KEY
git add deployments/84532.json web/src/config/deployments/84532.json contracts/broadcast/Deploy.s.sol/84532
git commit -m "chore: base sepolia deployment"
```

`contracts/broadcast/Deploy.s.sol/84532/` holds transaction receipts (no keys); the key-bearing cache stays in the ignored `contracts/cache/`.

## 3. What gets deployed and what it costs

Contracts: MockUSDC, ComplianceRegistry (testnet self-attest on), RiskEngine, RWAFactory, INV-ACME and GOLD-1G (via the factory), DefiLendingVault, RWAMarketplace, AssetOnboarding, AssetOnboardingLens. All roles go to the deployer. The deployer is self-KYC'd, receives the full INV-ACME / GOLD-1G supply plus 1,000,000 test USDC, and lists 10,000 INV-ACME @ 0.98 and 500 GOLD-1G @ 65.

**On Base Sepolia, unlike anvil:** no demo personas (Harbor, Summit, validation desk) are seeded, nobody but the deployer gets USDC or KYC, and `VALIDATOR_ROLE` goes only to `VALIDATOR_ADDRESS` (if set).

Estimated cost (simulation on 2026-12-15 against `https://sepolia.base.org` with a throwaway key):

| Item | Value |
|---|---|
| Total gas (forge estimate) | 25,302,586 |
| Gas price assumed | max fee 0.01001 gwei (base fee 0.005 gwei x2 + 0.00001 gwei tip) |
| Estimated cost | about 0.00025 ETH (test ETH) |

This is an **estimate**: gas prices change, and the forge figure excludes Base's small L1 data fee. Test ETH is free either way.

Largest contract: AssetOnboarding at 23,314 bytes runtime (limit 24,576), from `forge build --sizes`.

## 4. Point the web app at 84532

`web/.env.local` (local) or your host's environment settings:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_DEFAULT_CHAIN_ID` | `84532` (chain shown before a wallet connects; default 31337) |
| `NEXT_PUBLIC_BASE_SEPOLIA_RPC` | optional; your RPC URL (falls back to `https://sepolia.base.org`) |
| `NEXT_PUBLIC_WC_PROJECT_ID` | optional WalletConnect project id |

`NEXT_PUBLIC_*` values are baked in at build time: restart `pnpm dev` or redeploy after changing them. In MetaMask, switch to Base Sepolia (chain 84532). The Time machine, demo wallet directory and persona labels are hidden off 31337.

## 5. Roles on testnet

| Role | Wallet | How |
|---|---|---|
| Platform admin, KYC admin, risk admin, operator / servicer | the deployer | automatic at deploy; import the testnet deployer key into MetaMask to use **Admin** |
| Validation desk (`VALIDATOR_ROLE`) | a separate new wallet | `VALIDATOR_ADDRESS` at deploy, or later **Admin** > `#onboarding` > Roles & participants > role `AssetOnboarding VALIDATOR_ROLE` > address > **Grant**. Must not be the admin or an issuer (four-eyes rule, enforced on chain) |
| Issuer | a separate new wallet | the wallet itself: **Onboarding** > **Testnet self-attest**, then **Journey** > **Apply as issuer**; the admin approves in **Admin** > Issuer applications > **Approve**. Cannot be the admin, validator or servicer |
| Debtor | a separate new wallet | **Onboarding** > **Testnet self-attest**; the issuer names this address on the work order; it then confirms in **Debtor** |
| Investor / lender | any wallet | **Onboarding** > self-attest + **Get test USDC** |

Every wallet needs a little test ETH for gas. Anyone can self-attest and use the USDC faucet on this deployment: intended for a testnet demo, not for production.

## 6. Verify it worked

```bash
D=deployments/84532.json; RPC=$BASE_SEPOLIA_RPC
cast chain-id --rpc-url $RPC                                                             # 84532
cast code $(jq -r .AssetOnboarding $D) --rpc-url $RPC | wc -c                            # > 2 (code present)
cast call $(jq -r .AssetOnboarding $D) 'hasRole(bytes32,address)(bool)' \
  $(cast keccak VALIDATOR_ROLE) $VALIDATOR_ADDRESS --rpc-url $RPC                         # true if you set it
cast call $(jq -r .AssetOnboarding $D) 'hasRole(bytes32,address)(bool)' \
  $(cast keccak VALIDATOR_ROLE) 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc --rpc-url $RPC # false (anvil desk NOT granted)
cast call $(jq -r .MockUSDC $D) 'balanceOf(address)(uint256)' \
  0x90F79bf6EB2c4f870365E785982E1f101E93b906 --rpc-url $RPC                               # 0 (no anvil persona funding)
```

In the app (wallet on 84532): **Market** shows the INV-ACME and GOLD-1G listings; **Admin** loads for the deployer; **Journey** shows no Time machine; **Review** is usable by the validation desk.

Differences from anvil: you cannot warp time. INV-ACME matures `MATURITY_DELAY` seconds after deploy (deploy at least 10 minutes before presenting); work-order due dates are real time; GOLD-1G goes stale after 24 h, so refresh it in **Admin** > Gold price feed > **Refresh price (same value)**.

## 7. Blast radius

Base Sepolia only. Test ETH and MockUSDC have no value. Contracts are new and immutable; nothing on 31337 or any mainnet is touched. The worst case is a broken or abandoned testnet deployment.

## 8. Rollback / recovery

- **Point the app back to local:** unset `NEXT_PUBLIC_DEFAULT_CHAIN_ID` (default 31337) and restart / redeploy the web app; or switch MetaMask back to Anvil.
- **Bad deployment:** contracts cannot be removed. Redeploy (section 2), re-run `scripts/export-abis.sh`, commit the new `deployments/84532.json`; the app uses whatever that file contains.
- **Hide 84532 entirely:** set `web/src/config/deployments/84532.json` back to `{}` (the app then treats Base Sepolia as unsupported).
- **Leaked testnet key:** stop using that wallet; redeploy from a new one. No real funds are at risk.
