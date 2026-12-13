#!/usr/bin/env bash
# Stop the anvil started by dev-up.sh.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/_common.sh"

if [[ ! -f "$PID_FILE" ]]; then
  echo "no pid file ($PID_FILE); anvil not started by dev-up.sh"
  exit 0
fi
pid="$(cat "$PID_FILE")"
if kill -0 "$pid" 2>/dev/null; then
  kill "$pid"
  for _ in $(seq 1 25); do kill -0 "$pid" 2>/dev/null || break; sleep 0.2; done
  kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null || true
  echo "anvil stopped (pid $pid)"
else
  echo "anvil (pid $pid) was not running"
fi
rm -f "$PID_FILE"
