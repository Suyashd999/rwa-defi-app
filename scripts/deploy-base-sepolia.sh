#!/usr/bin/env bash
# Deploy + seed on Base Sepolia (84532).
# Requires: PRIVATE_KEY, BASE_SEPOLIA_RPC. Optional: BASESCAN_API_KEY (enables --verify), MATURITY_DELAY,
# VALIDATOR_ADDRESS (gets AssetOnboarding VALIDATOR_ROLE; must not be the deployer), DRY_RUN=1 (simulate only:
# no transactions sent, deployments/84532.json not written). Runbook: docs/TESTNET-DEPLOY.md.
# Deploy.s.sol refuses anvil's public default keys/addresses on this chain and seeds no demo personas.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
need forge; need cast

missing=()
[[ -n "${PRIVATE_KEY:-}" ]] || missing+=("PRIVATE_KEY")
[[ -n "${BASE_SEPOLIA_RPC:-}" ]] || missing+=("BASE_SEPOLIA_RPC")
if (( ${#missing[@]} )); then
  echo "error: missing required env var(s): ${missing[*]}" >&2
  echo "  export PRIVATE_KEY=0x...   (funded Base Sepolia deployer; never commit it)" >&2
  echo "  export BASE_SEPOLIA_RPC=https://sepolia.base.org" >&2
  exit 1
fi

chain="$(cast chain-id --rpc-url "$BASE_SEPOLIA_RPC")" || { echo "error: cannot reach BASE_SEPOLIA_RPC" >&2; exit 1; }
if [[ "$chain" != "84532" ]]; then
  echo "error: RPC reports chain $chain, expected 84532 (Base Sepolia)" >&2
  exit 1
fi

if [[ "${DRY_RUN:-}" == "1" ]]; then
  echo "DRY_RUN=1: simulating only (nothing is broadcast, no deployments file is written)"
  cd "$ROOT/contracts"
  export PRIVATE_KEY
  forge script script/Deploy.s.sol:Deploy --rpc-url "$BASE_SEPOLIA_RPC"
  exit 0
fi

args=(--rpc-url "$BASE_SEPOLIA_RPC" --broadcast --slow)
if [[ -n "${BASESCAN_API_KEY:-}" ]]; then
  args+=(--verify --verifier etherscan --etherscan-api-key "$BASESCAN_API_KEY" --chain 84532)
  echo "BASESCAN_API_KEY set: contracts will be verified"
else
  echo "BASESCAN_API_KEY not set: skipping verification"
fi

cd "$ROOT/contracts"
export PRIVATE_KEY
forge script script/Deploy.s.sol:Deploy "${args[@]}"

echo
echo "deployments/84532.json:"
cat "$ROOT/deployments/84532.json"
echo
