#!/usr/bin/env bash
# Start a local anvil (chain 31337, auto-mine) and deploy + seed the stack.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"
need anvil; need forge; need cast

mkdir -p "$RUN_DIR"

if [[ -f "$PID_FILE" ]] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
  echo "anvil already running (pid $(cat "$PID_FILE")); run scripts/dev-down.sh first for a clean chain" >&2
  exit 1
fi
rm -f "$PID_FILE"
if cast chain-id --rpc-url "$ANVIL_RPC" >/dev/null 2>&1; then
  echo "error: something is already serving $ANVIL_RPC (not started by dev-up.sh)" >&2
  exit 1
fi

nohup anvil --host "$ANVIL_HOST" --port "$ANVIL_PORT" --chain-id 31337 >"$LOG_FILE" 2>&1 &
echo $! >"$PID_FILE"
echo "anvil started (pid $(cat "$PID_FILE")), log: $LOG_FILE"

for _ in $(seq 1 50); do
  cast chain-id --rpc-url "$ANVIL_RPC" >/dev/null 2>&1 && break
  kill -0 "$(cat "$PID_FILE")" 2>/dev/null || { echo "error: anvil exited; see $LOG_FILE" >&2; exit 1; }
  sleep 0.2
done
cast chain-id --rpc-url "$ANVIL_RPC" >/dev/null 2>&1 || { echo "error: anvil not ready after 10s" >&2; exit 1; }
echo "anvil ready at $ANVIL_RPC (chain $(cast chain-id --rpc-url "$ANVIL_RPC"))"

cd "$ROOT/contracts"
PRIVATE_KEY="$ANVIL_KEY_0" forge script script/Deploy.s.sol:Deploy \
  --rpc-url "$ANVIL_RPC" --broadcast -q

echo
echo "deployments/31337.json:"
cat "$ROOT/deployments/31337.json"
echo
