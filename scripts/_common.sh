#!/usr/bin/env bash
# Shared helpers (sourced by the other scripts).
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$HOME/.foundry/bin:$PATH"
RUN_DIR="$ROOT/.dev"
PID_FILE="$RUN_DIR/anvil.pid"
LOG_FILE="$RUN_DIR/anvil.log"
ANVIL_HOST="127.0.0.1"
ANVIL_PORT="8545"
ANVIL_RPC="http://$ANVIL_HOST:$ANVIL_PORT"
# Anvil's well-known first default account (public test key, local use only).
ANVIL_KEY_0="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"

need() { command -v "$1" >/dev/null 2>&1 || { echo "error: '$1' not found in PATH" >&2; exit 1; }; }
