#!/usr/bin/env bash
# Fresh chain -> warp past INV-ACME maturity -> run the walkthroughs. The web app must already be serving on APP_URL.
# No arguments: every spec (demo.spec.ts, then onboarding.spec.ts; Playwright runs files alphabetically).
# One spec: e2e/run.sh onboarding.spec.ts   (extra arguments are passed to `playwright test`)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
export PATH="$HOME/.foundry/bin:$PATH"
RPC="${RPC_URL:-http://127.0.0.1:8545}"

scripts/dev-down.sh
scripts/dev-up.sh >/dev/null
cast rpc evm_increaseTime 700 --rpc-url "$RPC" >/dev/null   # INV-ACME matures at deploy + 600s
cast rpc evm_mine --rpc-url "$RPC" >/dev/null
echo "INV-ACME fair value (USDC 6dp): $(cast call "$(jq -r .RiskEngine deployments/31337.json)" 'fairValue(address)(uint256)' "$(jq -r .INV_ACME deployments/31337.json)" --rpc-url "$RPC")"
cd e2e
exec npx playwright test "$@"
