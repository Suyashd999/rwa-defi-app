#!/usr/bin/env bash
# Send 10 ETH from anvil account 0 to each given address (demo wallets A and B).
# Usage: scripts/fund-demo-wallets.sh <addressA> <addressB>
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
need cast

if [[ $# -ne 2 ]]; then
  echo "usage: $0 <addressA> <addressB>" >&2
  exit 1
fi
cast chain-id --rpc-url "$ANVIL_RPC" >/dev/null 2>&1 || { echo "error: anvil not reachable at $ANVIL_RPC (run scripts/dev-up.sh)" >&2; exit 1; }

for addr in "$@"; do
  [[ "$addr" =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "error: invalid address: $addr" >&2; exit 1; }
  cast send "$addr" --value 10ether --private-key "$ANVIL_KEY_0" --rpc-url "$ANVIL_RPC" >/dev/null
  echo "funded $addr: $(cast balance "$addr" --ether --rpc-url "$ANVIL_RPC") ETH"
done
