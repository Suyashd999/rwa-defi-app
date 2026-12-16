#!/usr/bin/env bash
# demo/sepolia-seed.sh - run a complete on-chain work-order workflow with Foundry `cast`.
#
# Seeds a deployment (Base Sepolia 84532, or local anvil 31337) with demo participants and two work orders:
#   Work order A: submit -> debtor confirm -> validator claim + approve -> tokenize -> list -> investor buy
#                 -> wait for due date -> debtor pay -> investor redeem  (final state: Repaid)
#   Work order B: submit -> debtor confirm -> validator claim + approve -> tokenize -> list  (left for a live demo)
#
# Usage (prompts for the admin/deployer key; the key is never echoed, written or logged):
#   cd rwa-defi-app && export PATH="$HOME/.foundry/bin:$PATH" && demo/sepolia-seed.sh
#
# Environment (all optional):
#   RPC=https://sepolia.base.org         JSON-RPC endpoint
#   DEPLOYMENT=deployments/84532.json    deployment file (relative to the repo root)
#   DRY_RUN=1                            print plan + read-only checks, send nothing, write nothing
#   CONFIRM=yes                          skip the typed `yes` prompt
#   ADMIN_ADDRESS=0x...                  DRY_RUN only: check roles/balances without entering the key
#   USE_VALIDATOR_KEY=1                  prompt (hidden) for an existing validator key instead of a generated wallet
#   APP_URL=http://localhost:3200        running web app; documents are POSTed to $APP_URL/api/documents
#   DUE_SECONDS=150                      seconds from submission to each work order's due date (>= 70)
#   FUND_THRESHOLD_ETH / FUND_AMOUNT_ETH top-up rules (defaults: 0.0004 / 0.0005 on 84532, 0.5 / 1 on 31337)
#   ADMIN_KEY_ENV=1 + ADMIN_KEY=0x...    NON-INTERACTIVE admin key, accepted ONLY on chain 31337 (local anvil tests)
#
# Chains: refuses anything except 84532 and 31337. Testnet / local only: no real funds.
# Note: `cast` receives private keys via --private-key, so a key is visible in the process list of THIS machine
# while a transaction is being sent. Use only on a single-user machine and only with throwaway testnet keys.
# shellcheck disable=SC2034  # the *_KEY variables are read through indirect expansion (${!keyvar}) in send()
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
export PATH="$HOME/.foundry/bin:$PATH"
cd "$ROOT"

RPC="${RPC:-https://sepolia.base.org}"
DEPLOYMENT="${DEPLOYMENT:-deployments/84532.json}"
DRY_RUN="${DRY_RUN:-0}"
CONFIRM="${CONFIRM:-}"
APP_URL="${APP_URL:-http://localhost:3200}"
DUE_SECONDS="${DUE_SECONDS:-150}"
USE_VALIDATOR_KEY="${USE_VALIDATOR_KEY:-0}"
ADMIN_KEY_ENV="${ADMIN_KEY_ENV:-0}"

# ------------------------------------------------------------------ secrets: capture env, then scrub
ENV_ADMIN_KEY="${ADMIN_KEY:-}"
unset ADMIN_KEY VALIDATOR_KEY ISSUER_KEY DEBTOR_KEY INVESTOR_KEY 2>/dev/null || true
ADMIN_KEY="" VALIDATOR_KEY="" ISSUER_KEY="" DEBTOR_KEY="" INVESTOR_KEY=""
TMP_DIR=""

cleanup() {
  local rc=$?
  ADMIN_KEY="" VALIDATOR_KEY="" ISSUER_KEY="" DEBTOR_KEY="" INVESTOR_KEY="" ENV_ADMIN_KEY=""
  unset ADMIN_KEY VALIDATOR_KEY ISSUER_KEY DEBTOR_KEY INVESTOR_KEY ENV_ADMIN_KEY 2>/dev/null || true
  [[ -n "$TMP_DIR" && -d "$TMP_DIR" ]] && rm -rf "$TMP_DIR"
  if (( rc != 0 && ${DIED:-0} == 0 )); then
    printf '\nERROR: aborted unexpectedly (exit %s) at or after step %s.\n' "$rc" "${STEP:-0}" >&2
  fi
  if (( rc != 0 && ${STEP:-0} > 0 )); then
    printf 'Stopped. Setup steps are idempotent: re-running is safe (a new run creates new work orders).\n' >&2
  fi
  return 0
}
MAIN_PID=$$
trap cleanup EXIT
trap 'exit 130' INT TERM
trap 'DIED=1; exit 1' USR1   # a die() raised inside a $(...) subshell stops the main script too

# ------------------------------------------------------------------ output helpers
STEP=0
INLINE=0
DIED=0
TX_LOG=()
GAS_WEI=0
TX_COUNT=0
FUNDED_WEI=0
JQ_UNWRAP='if type=="object" and has("data") then .data else . end'

die() {
  (( INLINE )) && printf 'FAILED\n' >&2
  printf 'ERROR: %s\n' "$*" >&2
  if [[ "$BASHPID" != "$MAIN_PID" ]]; then kill -USR1 "$MAIN_PID" 2>/dev/null || true; exit 1; fi
  DIED=1
  exit 1
}
step() { STEP=$((STEP + 1)); printf '[%02d] %s\n' "$STEP" "$*"; }
note() { printf '     %s\n' "$*"; }
lc() { printf '%s' "${1,,}"; }

txlink() {
  if [[ "$CHAIN_ID" == "84532" ]]; then printf 'https://sepolia.basescan.org/tx/%s' "$1"; else printf '%s' "$1"; fi
}

# decimal-string comparison (no 64-bit overflow): dec_lt a b  <=> a < b
dec_lt() {
  local a=$1 b=$2
  if (( ${#a} < ${#b} )); then return 0; fi
  if (( ${#a} > ${#b} )); then return 1; fi
  [[ "$a" < "$b" ]]
}

# ------------------------------------------------------------------ tool + input checks
for t in cast jq curl sha256sum; do
  command -v "$t" >/dev/null 2>&1 || die "'$t' not found in PATH (Foundry: export PATH=\"\$HOME/.foundry/bin:\$PATH\")"
done
[[ "$DRY_RUN" == "0" || "$DRY_RUN" == "1" ]] || die "DRY_RUN must be 0 or 1"
if ! [[ "$DUE_SECONDS" =~ ^[0-9]+$ ]] || (( DUE_SECONDS < 70 )); then die "DUE_SECONDS must be an integer >= 70 (minimum tenor is 60s)"; fi
[[ "$RPC" =~ ^https?:// ]] || die "RPC must be an http(s) URL"
[[ -f "$DEPLOYMENT" ]] || die "deployment file not found: $DEPLOYMENT (relative to $ROOT)"

CHAIN_ID="$(cast chain-id --rpc-url "$RPC" 2>/dev/null)" || die "cannot reach RPC $RPC"
case "$CHAIN_ID" in
  84532|31337) ;;
  *) die "refusing to run on chain id $CHAIN_ID (only 84532 Base Sepolia and 31337 local anvil are allowed)" ;;
esac
[[ "$(jq -r '.chainId' "$DEPLOYMENT")" == "$CHAIN_ID" ]] || die "$DEPLOYMENT chainId does not match RPC chain id $CHAIN_ID"

addr_of() {
  local v
  v="$(jq -r --arg k "$1" '.[$k] // empty' "$DEPLOYMENT")"
  [[ "$v" =~ ^0x[0-9a-fA-F]{40}$ ]] || die "$DEPLOYMENT: missing or invalid address for $1"
  printf '%s' "$v"
}
OB="$(addr_of AssetOnboarding)"
REG="$(addr_of ComplianceRegistry)"
USDC="$(addr_of MockUSDC)"
MKT="$(addr_of RWAMarketplace)"
RISK="$(addr_of RiskEngine)"
FACTORY="$(addr_of RWAFactory)"
[[ "$(cast code "$OB" --rpc-url "$RPC")" != "0x" ]] || die "no contract code at AssetOnboarding $OB on this RPC"

# ------------------------------------------------------------------ read helpers
if [[ "$CHAIN_ID" == "84532" ]]; then CALL_TRIES=4; SEND_TRIES=4; else CALL_TRIES=1; SEND_TRIES=1; fi

ccj() { # raw JSON result of a view call: ccj ADDR SIG [ARGS...]
  local out i
  for (( i = 1; i <= CALL_TRIES; i++ )); do
    if out="$(cast call "$@" --rpc-url "$RPC" --json 2>&1)"; then
      jq -c "$JQ_UNWRAP" <<<"$out"
      return 0
    fi
    (( i < CALL_TRIES )) && sleep 2
  done
  die "read failed: cast call $1 $2: $(err_msg "$out")"
}
cc() { ccj "$@" | jq -r '.[0]'; } # first return value, raw

err_msg() {
  local raw="$1" m r
  m="$(jq -r '.errors[0].message // empty' <<<"$raw" 2>/dev/null || true)"
  [[ -n "$m" ]] || m="$raw"
  m="$(printf '%s' "$m" | tr '\n' ' ' | tr -s ' ')"
  r="$(printf '%s' "$m" | sed -n 's/.*execution reverted: \([^,"]*\).*/\1/p')"
  if [[ -n "$r" ]]; then printf 'reverted: %s' "$r"; else printf '%s' "${m:0:300}"; fi
}

# ------------------------------------------------------------------ admin key (hidden prompt; env override only on 31337)
if [[ "$ADMIN_KEY_ENV" == "1" ]]; then
  [[ "$CHAIN_ID" == "31337" ]] || die "ADMIN_KEY_ENV=1 is refused on chain $CHAIN_ID (allowed only on local anvil 31337)"
  [[ -n "$ENV_ADMIN_KEY" ]] || die "ADMIN_KEY_ENV=1 but ADMIN_KEY is empty"
  ADMIN_KEY="$ENV_ADMIN_KEY"
elif [[ -n "$ENV_ADMIN_KEY" ]]; then
  printf 'note: ignoring ADMIN_KEY from the environment (only honoured with ADMIN_KEY_ENV=1 on chain 31337)\n' >&2
fi
ENV_ADMIN_KEY=""

norm_key() { # normalise + validate a private key; prints it
  local k="${1//[[:space:]]/}"
  [[ "$k" == 0x* ]] || k="0x$k"
  [[ "$k" =~ ^0x[0-9a-fA-F]{64}$ ]] || return 1
  printf '%s' "$k"
}

if [[ -z "$ADMIN_KEY" ]]; then
  if [[ "$DRY_RUN" == "1" && -n "${ADMIN_ADDRESS:-}" ]]; then
    [[ "$ADMIN_ADDRESS" =~ ^0x[0-9a-fA-F]{40}$ ]] || die "ADMIN_ADDRESS is not a valid address"
    ADMIN="$(cast to-check-sum-address "$ADMIN_ADDRESS")"
  else
    read -rsp "Admin/deployer private key (hidden, not stored): " ADMIN_KEY || die "no admin key entered"
    printf '\n' >&2
    ADMIN_KEY="$(norm_key "$ADMIN_KEY")" || die "admin key is not a 32-byte hex private key"
  fi
else
  ADMIN_KEY="$(norm_key "$ADMIN_KEY")" || die "ADMIN_KEY is not a 32-byte hex private key"
fi
if [[ -n "$ADMIN_KEY" ]]; then ADMIN="$(cast wallet address "$ADMIN_KEY")"; fi

if [[ "$USE_VALIDATOR_KEY" == "1" ]]; then
  read -rsp "Validator private key (hidden, not stored): " VALIDATOR_KEY || die "no validator key entered"
  printf '\n' >&2
  VALIDATOR_KEY="$(norm_key "$VALIDATOR_KEY")" || die "validator key is not a 32-byte hex private key"
fi

# ------------------------------------------------------------------ preflight (read-only)
ZERO32=0x0000000000000000000000000000000000000000000000000000000000000000
VALIDATOR_ROLE="$(cast keccak VALIDATOR_ROLE)"
T_SUBMITTED="$(cast sig-event 'ApplicationSubmitted(uint256,address,address,uint256,uint64,bytes32,string,string)')"
T_TOKENIZED="$(cast sig-event 'ApplicationTokenized(uint256,address,address,uint256,string)')"
T_LISTED="$(cast sig-event 'Listed(uint256,address,address,uint256,uint256)')"
APP_STATES=(None Submitted InReview ChangesRequested Approved Rejected Withdrawn Cancelled Tokenized Repaid WrittenOff Expired)
TOKEN_STATUSES=(Active GracePeriod Defaulted Settled)
APP_TUPLE='(uint256,address,address,address,address,uint8,uint8,uint32,uint64,uint64,uint64,uint64,uint64,uint256,bytes32,bytes32,bytes32,uint256,uint256,(uint16,uint16,uint16,uint16,uint16,uint16),address,string,string,string)'
ISSUER_TUPLE='(uint8,uint64,uint64,bytes32,uint256,uint256,uint256,string)'

# DEFAULT_RISK_PARAMS from web/src/lib/onboarding.ts: pd, lgd, discountRate, maxLtv, liqThreshold, liqBonus (bps)
RISK_PARAMS='(300,6000,1200,7000,8000,500)'
ISSUER_NAME="${ISSUER_NAME:-Harbor Metalworks Ltd}"
DEBTOR_NAME="${DEBTOR_NAME:-Summit Construction Co}"
FAUCET_AMOUNT=10000000000   # 10,000 USDC (6dp), MockUSDC.MAX_FAUCET
USDC_MIN=3000000000         # top up debtor / investor when below 3,000 USDC

has_admin() { [[ "$(cc "$OB" 'hasRole(bytes32,address)(bool)' "$ZERO32" "$1")" == "true" ]]; }
has_validator() { [[ "$(cc "$OB" 'hasRole(bytes32,address)(bool)' "$VALIDATOR_ROLE" "$1")" == "true" ]]; }

has_admin "$ADMIN" || die "admin $ADMIN does not hold DEFAULT_ADMIN_ROLE on AssetOnboarding ($OB)"
[[ "$(cc "$OB" 'paused()(bool)')" == "false" ]] || die "AssetOnboarding is paused"
[[ "$(cc "$REG" 'testnetSelfAttest()(bool)')" == "true" ]] || die "ComplianceRegistry.testnetSelfAttest is off: cannot self-attest KYC on this deployment"
MIN_TENOR="$(cc "$OB" 'minTenor()(uint64)')"
MAX_TENOR="$(cc "$OB" 'maxTenor()(uint64)')"
EXP_LIMIT="$(cc "$OB" 'defaultExposureLimit()(uint256)')"
SERVICER="$(cc "$OB" 'servicer()(address)')"
TOKEN_ADMIN="$(cc "$OB" 'tokenAdmin()(address)')"
ADMIN_BAL="$(cast balance "$ADMIN" --rpc-url "$RPC")"

# ------------------------------------------------------------------ wallets (persisted outside the repo, mode 600)
WALLET_DIR="$HOME/.config/rwa-demo"
WALLET_FILE="$WALLET_DIR/${CHAIN_ID}-wallets.json"
ROLES=(issuer debtor validator investor)
ISSUER="" DEBTOR="" VALIDATOR="" INVESTOR=""
HAVE_WALLETS=0
WALLETS_REUSED=0

load_wallets() {
  local r a k derived
  if [[ -f "$WALLET_FILE" ]]; then
    jq -e --argjson c "$CHAIN_ID" '.chainId == $c' "$WALLET_FILE" >/dev/null 2>&1 || die "$WALLET_FILE is not for chain $CHAIN_ID"
    for r in "${ROLES[@]}"; do
      [[ "$r" == "validator" && "$USE_VALIDATOR_KEY" == "1" ]] && continue
      a="$(jq -r --arg r "$r" '.wallets[$r].address // empty' "$WALLET_FILE")"
      k="$(jq -r --arg r "$r" '.wallets[$r].privateKey // empty' "$WALLET_FILE")"
      [[ "$a" =~ ^0x[0-9a-fA-F]{40}$ && "$k" =~ ^0x[0-9a-fA-F]{64}$ ]] || die "$WALLET_FILE: invalid entry for $r"
      derived="$(cast wallet address "$k")"
      [[ "$(lc "$derived")" == "$(lc "$a")" ]] || die "$WALLET_FILE: $r address does not match its key"
      case "$r" in
        issuer) ISSUER="$derived"; ISSUER_KEY="$k" ;;
        debtor) DEBTOR="$derived"; DEBTOR_KEY="$k" ;;
        validator) VALIDATOR="$derived"; VALIDATOR_KEY="$k" ;;
        investor) INVESTOR="$derived"; INVESTOR_KEY="$k" ;;
      esac
    done
    chmod 600 "$WALLET_FILE"
    HAVE_WALLETS=1; WALLETS_REUSED=1
    return 0
  fi
  [[ "$DRY_RUN" == "1" ]] && return 0
  local json='' w wa wk first=1
  umask 077
  mkdir -p "$WALLET_DIR"; chmod 700 "$WALLET_DIR"
  for r in "${ROLES[@]}"; do
    [[ "$r" == "validator" && "$USE_VALIDATOR_KEY" == "1" ]] && continue
    w="$(cast wallet new --json)"
    wa="$(jq -r "($JQ_UNWRAP)[0].address" <<<"$w")"
    wk="$(jq -r "($JQ_UNWRAP)[0].private_key" <<<"$w")"
    [[ "$wa" =~ ^0x[0-9a-fA-F]{40}$ && "$wk" =~ ^0x[0-9a-fA-F]{64}$ ]] || die "cast wallet new returned unexpected output"
    (( first )) || json+=','
    first=0
    json+="$(printf '"%s":{"address":"%s","privateKey":"%s"}' "$r" "$wa" "$wk")"
    case "$r" in
      issuer) ISSUER="$wa"; ISSUER_KEY="$wk" ;;
      debtor) DEBTOR="$wa"; DEBTOR_KEY="$wk" ;;
      validator) VALIDATOR="$wa"; VALIDATOR_KEY="$wk" ;;
      investor) INVESTOR="$wa"; INVESTOR_KEY="$wk" ;;
    esac
    w="" wk=""
  done
  local tmp="$WALLET_FILE.tmp.$$"
  printf '{"chainId":%s,"note":"demo wallets for %s; testnet/local keys only","wallets":{%s}}\n' "$CHAIN_ID" "$DEPLOYMENT" "$json" >"$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$WALLET_FILE"
  json=""
  HAVE_WALLETS=1
}
load_wallets
if [[ "$USE_VALIDATOR_KEY" == "1" ]]; then
  VALIDATOR="$(cast wallet address "$VALIDATOR_KEY")"
  [[ "$(lc "$VALIDATOR")" != "$(lc "$ADMIN")" ]] || die "the validator key must not be the admin key (separation of duties)"
fi
if (( HAVE_WALLETS )); then
  for a in "$ISSUER" "$DEBTOR" "$VALIDATOR" "$INVESTOR"; do
    for b in "$ADMIN" "$SERVICER" "$TOKEN_ADMIN"; do
      [[ "$(lc "$a")" != "$(lc "$b")" ]] || die "wallet $a collides with admin/servicer/token admin (separation of duties)"
    done
  done
fi

# ------------------------------------------------------------------ funding plan
if [[ "$CHAIN_ID" == "84532" ]]; then
  FUND_THRESHOLD_ETH="${FUND_THRESHOLD_ETH:-0.0004}"; FUND_AMOUNT_ETH="${FUND_AMOUNT_ETH:-0.0005}"; ADMIN_RESERVE_ETH=0.0002
else
  FUND_THRESHOLD_ETH="${FUND_THRESHOLD_ETH:-0.5}"; FUND_AMOUNT_ETH="${FUND_AMOUNT_ETH:-1}"; ADMIN_RESERVE_ETH=0.1
fi
FUND_THRESHOLD_WEI="$(cast to-wei "$FUND_THRESHOLD_ETH")"
FUND_AMOUNT_WEI="$(cast to-wei "$FUND_AMOUNT_ETH")"
ADMIN_RESERVE_WEI="$(cast to-wei "$ADMIN_RESERVE_ETH")"
FUND_NAMES=() FUND_ADDRS=()
plan_funding() {
  local r a bal
  for r in "${ROLES[@]}"; do
    case "$r" in issuer) a="$ISSUER" ;; debtor) a="$DEBTOR" ;; validator) a="$VALIDATOR" ;; investor) a="$INVESTOR" ;; esac
    if [[ -z "$a" ]]; then
      FUND_NAMES+=("$r"); FUND_ADDRS+=("(new wallet)"); continue   # DRY_RUN without a wallet file: all would be new
    fi
    bal="$(cast balance "$a" --rpc-url "$RPC")"
    if dec_lt "$bal" "$FUND_THRESHOLD_WEI"; then FUND_NAMES+=("$r"); FUND_ADDRS+=("$a"); fi
  done
}
plan_funding
FUND_COUNT=${#FUND_NAMES[@]}
FUND_TOTAL_WEI=$(( FUND_COUNT * FUND_AMOUNT_WEI ))
GAS_PRICE_WEI="$(cast gas-price --rpc-url "$RPC")"
# Measured on local anvil: one full run (2 work orders, fresh wallets) uses roughly this much gas in total. Estimate only.
EST_RUN_GAS=7000000
EST_GAS_WEI=$(( EST_RUN_GAS * GAS_PRICE_WEI ))

# ------------------------------------------------------------------ summary + confirmation
printf '\n== RWA demo seed ==\n'
printf 'Chain          : %s (%s)\n' "$CHAIN_ID" "$RPC"
printf 'Deployment     : %s\n' "$DEPLOYMENT"
printf 'AssetOnboarding: %s\n' "$OB"
printf 'Admin          : %s (DEFAULT_ADMIN_ROLE ok, balance %s ETH)\n' "$ADMIN" "$(cast from-wei "$ADMIN_BAL")"
if (( WALLETS_REUSED )); then WALLET_STATE='existing, reused'; elif [[ "$DRY_RUN" == "1" ]]; then WALLET_STATE='would be created'; else WALLET_STATE='created'; fi
printf 'Wallet file    : %s (%s)\n' "$WALLET_FILE" "$WALLET_STATE"
for r in "${ROLES[@]}"; do
  case "$r" in issuer) a="$ISSUER" ;; debtor) a="$DEBTOR" ;; validator) a="$VALIDATOR" ;; investor) a="$INVESTOR" ;; esac
  printf '  %-9s    : %s\n' "$r" "${a:-(will be generated)}"
done
printf 'On-chain now   : minTenor=%ss maxTenor=%ss defaultExposureLimit=%s USDC-units servicer=%s tokenAdmin=%s\n' \
  "$MIN_TENOR" "$MAX_TENOR" "$EXP_LIMIT" "$SERVICER" "$TOKEN_ADMIN"
printf 'Funding        : %s wallet(s) below %s ETH get %s ETH each from admin\n' "$FUND_COUNT" "$FUND_THRESHOLD_ETH" "$FUND_AMOUNT_ETH"
for (( i = 0; i < FUND_COUNT; i++ )); do printf '    - %-9s %s\n' "${FUND_NAMES[$i]}" "${FUND_ADDRS[$i]}"; done
printf 'Test ETH sent to wallets (exact)       : %s ETH\n' "$(cast from-wei "$FUND_TOTAL_WEI")"
printf 'Gas for the whole run (ESTIMATE)       : ~%s ETH at gas price %s wei (%s gas assumed; excludes Base L1 data fee)\n' \
  "$(cast from-wei "$EST_GAS_WEI")" "$GAS_PRICE_WEI" "$EST_RUN_GAS"
if dec_lt "$ADMIN_BAL" $(( FUND_TOTAL_WEI + ADMIN_RESERVE_WEI )); then
  if [[ "$DRY_RUN" == "1" ]]; then
    printf 'WARNING: admin balance is below funding + %s ETH reserve; a real run would stop.\n' "$ADMIN_RESERVE_ETH"
  else
    die "admin balance $(cast from-wei "$ADMIN_BAL") ETH is below funding $(cast from-wei "$FUND_TOTAL_WEI") ETH + $ADMIN_RESERVE_ETH ETH reserve; top it up from a faucet"
  fi
fi
if [[ "$DRY_RUN" == "1" ]]; then
  printf 'Mode           : DRY_RUN (no transactions, no files written, no uploads)\n\n'
else
  printf 'Writes         : on-chain transactions from admin and the demo wallets; documents POSTed to %s/api/documents if reachable\n' "$APP_URL"
  if [[ "$CONFIRM" == "yes" ]]; then
    printf 'CONFIRM=yes    : skipping prompt\n\n'
  else
    [[ -t 0 ]] || die "not interactive: set CONFIRM=yes to proceed without the prompt"
    read -rp "Type 'yes' to continue: " ans
    [[ "$ans" == "yes" ]] || die "aborted by user (nothing sent)"
    printf '\n'
  fi
fi

# ------------------------------------------------------------------ transaction helper
LAST_RECEIPT="" LAST_HASH=""

is_transient() {
  local m="$1"
  [[ "$m" =~ (Failed\ to\ estimate\ gas|429|rate\ limit|too\ many\ requests|error\ sending\ request|connection\ (reset|refused|closed)|nonce\ too\ low|\ 502|\ 503|\ 504) ]]
}

# send KEYVAR TO [SIG ARGS... | --value WEI]; sets LAST_RECEIPT / LAST_HASH. Stops the script on failure.
send() {
  local keyvar=$1 to=$2; shift 2
  local out="" attempt=0 msg status gas price
  while :; do
    attempt=$(( attempt + 1 ))
    if out="$(cast send "$to" "$@" --rpc-url "$RPC" --private-key "${!keyvar}" --json 2>&1)"; then
      LAST_RECEIPT="$(jq -c "$JQ_UNWRAP" <<<"$out" 2>/dev/null)" || LAST_RECEIPT=""
      status="$(jq -r '.status // empty' <<<"$LAST_RECEIPT" 2>/dev/null || true)"
      LAST_HASH="$(jq -r '.transactionHash // empty' <<<"$LAST_RECEIPT" 2>/dev/null || true)"
      [[ -n "$LAST_HASH" ]] || die "no transaction hash returned by cast"
      [[ "$status" == "0x1" ]] || die "transaction $(txlink "$LAST_HASH") reverted on chain"
      gas="$(jq -r '.gasUsed' <<<"$LAST_RECEIPT")"; price="$(jq -r '.effectiveGasPrice' <<<"$LAST_RECEIPT")"
      GAS_WEI=$(( GAS_WEI + gas * price )); TX_COUNT=$(( TX_COUNT + 1 ))
      return 0
    fi
    msg="$(err_msg "$out")"
    if (( attempt < SEND_TRIES )) && is_transient "$msg"; then sleep 3; continue; fi
    die "transaction failed: $msg"
  done
}

# tx_step DESCRIPTION KEYVAR TO [cast send args...]
tx_step() {
  local desc=$1; shift
  STEP=$(( STEP + 1 ))
  if [[ "$DRY_RUN" == "1" ]]; then printf '[%02d] DRY_RUN would send: %s\n' "$STEP" "$desc"; return 0; fi
  printf '[%02d] %s ... ' "$STEP" "$desc"; INLINE=1
  send "$@"
  INLINE=0
  printf 'ok  %s\n' "$(txlink "$LAST_HASH")"
  TX_LOG+=("$desc|$(txlink "$LAST_HASH")")
}
skip_step() { STEP=$(( STEP + 1 )); printf '[%02d] %s: skipped (%s)\n' "$STEP" "$1" "$2"; }

log_topic() { # log_topic EMITTER TOPIC0 INDEX
  jq -r --arg a "$(lc "$1")" --arg t "$2" --argjson i "$3" \
    '[.logs[] | select((.address | ascii_downcase) == $a and .topics[0] == $t)][0].topics[$i] // empty' <<<"$LAST_RECEIPT"
}

app_json() { ccj "$OB" "getApplication(uint256)($APP_TUPLE)" "$1" | jq -c '.[0]'; }
app_state() { local s; s="$(app_json "$1" | jq -r '.[5]')"; printf '%s' "${APP_STATES[$s]:-?}"; }

# wait (bounded) for a view to reflect a just-mined tx on lagging public RPC nodes
expect_state() { # expect_state ID NAME
  local i s
  for (( i = 1; i <= 8; i++ )); do
    s="$(app_state "$1")"
    [[ "$s" == "$2" ]] && return 0
    sleep 2
  done
  die "application $1 is in state $s, expected $2"
}

# ------------------------------------------------------------------ documents
sha_hex() { printf '0x%s' "$(sha256sum "$1" | cut -d' ' -f1)"; }

APP_REACHABLE=0
check_app() {
  local code
  code="$(curl -s -m 3 -o /dev/null -w '%{http_code}' "$APP_URL/" 2>/dev/null || true)"
  if [[ "$code" =~ ^[1-5][0-9][0-9]$ ]]; then APP_REACHABLE=1; fi
}

upload_doc() { # upload_doc FILE LOCAL_HASH
  (( APP_REACHABLE )) || { note "document store at $APP_URL not reachable: skipped upload of $(basename "$1") (hash is still anchored on chain)"; return 0; }
  local resp h
  if ! resp="$(curl -sS -m 30 -X POST -F "file=@$1;type=application/pdf" "$APP_URL/api/documents" 2>&1)"; then
    note "WARNING: upload of $(basename "$1") failed: ${resp:0:200}"; return 0
  fi
  h="$(jq -r '.hash // empty' <<<"$resp" 2>/dev/null || true)"
  if [[ "$h" == "$2" ]]; then
    note "uploaded $(basename "$1") to $APP_URL/api/documents (sha256 $h verified)"
  else
    note "WARNING: upload response mismatch for $(basename "$1"): ${resp:0:200}"
  fi
}

# pick_doc REF -> sets DOC_FILE / DOC_HASH: the pristine fixture if its hash is unused, otherwise a stamped copy
# (the contract locks one work order per document hash, and a tokenized hash can never be reused).
pick_doc() {
  local ref=$1 base="$ROOT/e2e/fixtures/work-order.pdf" h
  h="$(sha_hex "$base")"
  if [[ "$(cc "$OB" 'docHashOwner(bytes32)(uint256)' "$h")" == "0" && \
        "$(cc "$FACTORY" 'tokenByDocHash(bytes32)(address)' "$h")" == "0x0000000000000000000000000000000000000000" ]]; then
    DOC_FILE="$base"; DOC_HASH="$h"; return 0
  fi
  DOC_FILE="$TMP_DIR/work-order-$ref.pdf"
  cp "$base" "$DOC_FILE"
  printf '\n%% demo seed %s\n' "$ref" >>"$DOC_FILE"   # trailing PDF comment: still a valid PDF, unique sha256
  DOC_HASH="$(sha_hex "$DOC_FILE")"
}

# ------------------------------------------------------------------ setup steps
TMP_DIR="$(mktemp -d)"
check_app

fund_wallets() {
  local i
  if (( FUND_COUNT == 0 )); then skip_step "fund demo wallets with gas ETH" "all wallets at or above $FUND_THRESHOLD_ETH ETH"; return 0; fi
  for (( i = 0; i < FUND_COUNT; i++ )); do
    local name="${FUND_NAMES[$i]}" a=""
    case "$name" in issuer) a="$ISSUER" ;; debtor) a="$DEBTOR" ;; validator) a="$VALIDATOR" ;; investor) a="$INVESTOR" ;; esac
    tx_step "fund $name ${a:-(new wallet)} with $FUND_AMOUNT_ETH ETH" ADMIN_KEY "${a:-0x0000000000000000000000000000000000000000}" --value "$FUND_AMOUNT_WEI"
    [[ "$DRY_RUN" == "1" ]] || FUNDED_WEI=$(( FUNDED_WEI + FUND_AMOUNT_WEI ))
  done
}

setup_tenor() {
  local d="admin AssetOnboarding.setTenorBounds(uint64,uint64) 60 31536000"
  if dec_lt 60 "$MIN_TENOR"; then
    tx_step "$d (minTenor was ${MIN_TENOR}s; global parameter)" ADMIN_KEY "$OB" 'setTenorBounds(uint64,uint64)' 60 31536000
  else
    skip_step "$d" "minTenor already ${MIN_TENOR}s"
  fi
}

setup_validator_role() {
  local d="admin AssetOnboarding.grantRole(VALIDATOR_ROLE, validator)"
  if (( HAVE_WALLETS )) && has_validator "$VALIDATOR"; then skip_step "$d" "validator already has the role"
  else tx_step "$d ${VALIDATOR:-(new wallet)}" ADMIN_KEY "$OB" 'grantRole(bytes32,address)' "$VALIDATOR_ROLE" "${VALIDATOR:-0x0000000000000000000000000000000000000000}"; fi
}

kyc_one() { # kyc_one NAME ADDR KEYVAR
  local d="$1 ComplianceRegistry.selfAttest(bytes32)"
  if (( HAVE_WALLETS )) && [[ "$(cc "$REG" 'isVerified(address)(bool)' "$2")" == "true" ]]; then skip_step "$d" "already verified"; return 0; fi
  tx_step "$d" "$3" "$REG" 'selfAttest(bytes32)' "$(cast keccak "self-attest:${2}:$(date +%s)000")"
}

usdc_one() { # usdc_one NAME ADDR KEYVAR
  local d="$1 MockUSDC.faucet(uint256) 10000 USDC"
  if (( HAVE_WALLETS )) && ! dec_lt "$(cc "$USDC" 'balanceOf(address)(uint256)' "$2")" "$USDC_MIN"; then skip_step "$d" "balance already >= 3,000 USDC"; return 0; fi
  tx_step "$d" "$3" "$USDC" 'faucet(uint256)' "$FAUCET_AMOUNT"
}

setup_issuer() {
  local st="0" d
  (( HAVE_WALLETS )) && st="$(ccj "$OB" "getIssuer(address)($ISSUER_TUPLE)" "$ISSUER" | jq -r '.[0][0]')"
  local prof="$ROOT/e2e/fixtures/company-profile.pdf" ph
  ph="$(sha_hex "$prof")"
  case "$st" in
    0|3)
      d="issuer AssetOnboarding.applyAsIssuer(string,bytes32) \"$ISSUER_NAME\" profile sha256 ${ph:0:12}..."
      [[ "$DRY_RUN" == "1" ]] || upload_doc "$prof" "$ph"
      tx_step "$d" ISSUER_KEY "$OB" 'applyAsIssuer(string,bytes32)' "$ISSUER_NAME" "$ph"
      st=1 ;;
    1) skip_step "issuer applyAsIssuer" "application already pending" ;;
    2) skip_step "issuer applyAsIssuer" "already approved" ;;
    4) die "issuer $ISSUER is Suspended on this deployment; reinstate it in Admin or delete $WALLET_FILE to use new wallets" ;;
  esac
  d="admin AssetOnboarding.approveIssuer(address) ${ISSUER:-(new wallet)}"
  if [[ "$st" == "2" ]]; then skip_step "$d" "issuer already approved"
  else tx_step "$d" ADMIN_KEY "$OB" 'approveIssuer(address)' "${ISSUER:-0x0000000000000000000000000000000000000000}"; fi
  if (( HAVE_WALLETS )); then
    local expo limit
    expo="$(ccj "$OB" "getIssuer(address)($ISSUER_TUPLE)" "$ISSUER" | jq -r '.[0][4]')"
    limit="$(cc "$OB" 'exposureLimitOf(address)(uint256)' "$ISSUER")"
    # two work orders per run: 1,000 + 500 USDC (6dp)
    if dec_lt "$limit" $(( expo + 1500000000 )); then die "issuer exposure $expo + 1,500 USDC would exceed its limit $limit; use new wallets (delete $WALLET_FILE) or raise the limit in Admin"; fi
    note "issuer exposure $expo of limit $limit (USDC 6dp units)"
  fi
}

# ------------------------------------------------------------------ work orders
WO_IDS=() WO_REFS=() WO_TOKENS=() WO_LISTINGS=()

plan_work_order() { # plan_work_order LABEL FACE FULL
  local l=$1 f=$2 full=$3
  step "[$l] issuer AssetOnboarding.submitApplication((address,string,string,uint256,uint64,bytes32)) face $f USDC, due head+${DUE_SECONDS}s; document uploaded to the app store"
  step "[$l] debtor AssetOnboarding.confirmOrder(uint256,bytes32) with the exact terms hash"
  step "[$l] validator AssetOnboarding.claimReview(uint256)"
  step "[$l] validator AssetOnboarding.approve(uint256,(uint16,uint16,uint16,uint16,uint16,uint16),string) DEFAULT_RISK_PARAMS $RISK_PARAMS"
  step "[$l] issuer AssetOnboarding.tokenize(uint256)"
  step "[$l] issuer WO token.approve(address,uint256) marketplace, then RWAMarketplace.list(address,uint256,uint256) at RiskEngine.fairValue"
  if (( full )); then
    step "[$l] investor MockUSDC.approve(marketplace) then RWAMarketplace.buy(uint256,uint256)"
    step "[$l] wait until block.timestamp >= dueDate (real-time wait on 84532; evm_increaseTime on 31337)"
    step "[$l] debtor MockUSDC.approve(AssetOnboarding) then AssetOnboarding.payOrder(uint256)"
    step "[$l] investor token.redeem(uint256) at par; expect application Repaid, token Settled"
  else
    step "[$l] STOP: left listed for the live demo (buy, pay, redeem done in the UI)"
  fi
}

wait_until() { # wait_until DUE
  local due=$1 ts left printed=0
  while :; do
    ts="$(cast block latest -f timestamp --rpc-url "$RPC")"
    if (( ts >= due )); then (( printed )) && printf '\n'; return 0; fi
    left=$(( due - ts ))
    if [[ "$CHAIN_ID" == "31337" ]]; then
      note "local chain: warping time by ${left}s (evm_increaseTime + evm_mine)"
      cast rpc evm_increaseTime "$left" --rpc-url "$RPC" >/dev/null
      cast rpc evm_mine --rpc-url "$RPC" >/dev/null
    else
      printed=1
      printf '\r     waiting for block time >= due date: %ss left (chain time %s)   ' "$left" "$ts"
      sleep 3
    fi
  done
}

run_work_order() { # run_work_order LABEL FACE_USDC FULL(1|0)
  local label=$1 facen=$2 full=$3 ref face due head doc id rev refkey enc local_terms chain_terms topic token price amount listing cost bal
  ref="DEMO-${label}-$(date +%s)"
  [[ ${#ref} -le 32 && "$ref" =~ ^[A-Z0-9_./-]+$ ]] || die "internal: generated reference $ref is invalid"
  face=$(( facen * 1000000 ))
  amount=$(( facen ))   # whole tokens: face (6dp USDC) x 1e12 = facen x 1e18 token units
  pick_doc "$ref"; doc="$DOC_HASH"
  upload_doc "$DOC_FILE" "$doc"
  head="$(cast block latest -f timestamp --rpc-url "$RPC")"
  due=$(( head + DUE_SECONDS ))
  printf '     [%s] reference %s, face %s USDC, due %s (chain time %s + %ss), document %s\n' "$label" "$ref" "$facen" "$due" "$head" "$DUE_SECONDS" "$doc"

  tx_step "[$label] issuer submitApplication((address,string,string,uint256,uint64,bytes32)) $ref" ISSUER_KEY "$OB" \
    'submitApplication((address,string,string,uint256,uint64,bytes32))' "($DEBTOR,\"$DEBTOR_NAME\",\"$ref\",$face,$due,$doc)"
  topic="$(log_topic "$OB" "$T_SUBMITTED" 1)"
  [[ -n "$topic" ]] || die "ApplicationSubmitted event not found in receipt"
  id="$(cast to-dec "$topic")"
  note "application id $id"
  expect_state "$id" Submitted

  rev="$(app_json "$id" | jq -r '.[7]')"
  refkey="$(cast keccak "$(cast abi-encode 'f(address,string)' "$DEBTOR" "$ref")")"
  enc="$(cast abi-encode 'f(uint256,address,uint256,uint32,address,address,uint256,uint64,bytes32,bytes32)' \
    "$CHAIN_ID" "$OB" "$id" "$rev" "$ISSUER" "$DEBTOR" "$face" "$due" "$doc" "$refkey")"
  local_terms="$(cast keccak "$enc")"
  chain_terms="$(cc "$OB" 'termsHash(uint256)(bytes32)' "$id")"
  [[ "$(lc "$local_terms")" == "$(lc "$chain_terms")" ]] || die "terms hash mismatch: local $local_terms vs chain $chain_terms"
  tx_step "[$label] debtor confirmOrder(uint256,bytes32) $id terms ${chain_terms:0:12}..." DEBTOR_KEY "$OB" 'confirmOrder(uint256,bytes32)' "$id" "$chain_terms"

  tx_step "[$label] validator claimReview(uint256) $id" VALIDATOR_KEY "$OB" 'claimReview(uint256)' "$id"
  tx_step "[$label] validator approve(uint256,(uint16,uint16,uint16,uint16,uint16,uint16),string) $id $RISK_PARAMS" VALIDATOR_KEY "$OB" \
    'approve(uint256,(uint16,uint16,uint16,uint16,uint16,uint16),string)' "$id" "$RISK_PARAMS" "Demo seed: debtor confirmed the exact terms on chain (automated testnet run)"
  expect_state "$id" Approved

  tx_step "[$label] issuer tokenize(uint256) $id" ISSUER_KEY "$OB" 'tokenize(uint256)' "$id"
  topic="$(log_topic "$OB" "$T_TOKENIZED" 2)"
  [[ -n "$topic" ]] || die "ApplicationTokenized event not found in receipt"
  token="$(cast to-check-sum-address "0x${topic:26}")"
  note "token WO-$id at $token"
  price="$(cc "$RISK" 'fairValue(address)(uint256)' "$token")"
  note "RiskEngine fair value $(cast format-units "$price" 6) USDC per token; listing at that price"

  tx_step "[$label] issuer token.approve(address,uint256) marketplace $amount tokens" ISSUER_KEY "$token" 'approve(address,uint256)' "$MKT" "${amount}000000000000000000"
  tx_step "[$label] issuer RWAMarketplace.list(address,uint256,uint256) $amount tokens @ $price" ISSUER_KEY "$MKT" 'list(address,uint256,uint256)' "$token" "${amount}000000000000000000" "$price"
  topic="$(log_topic "$MKT" "$T_LISTED" 1)"
  [[ -n "$topic" ]] || die "Listed event not found in receipt"
  listing="$(cast to-dec "$topic")"
  note "listing id $listing"

  WO_IDS+=("$id"); WO_REFS+=("$ref"); WO_TOKENS+=("$token"); WO_LISTINGS+=("$listing")
  if (( ! full )); then
    step "[$label] STOP: application $id left listed (Tokenized, listing $listing) for the live demo"
    return 0
  fi

  cost=$(( amount * price ))   # amount whole tokens x price (6dp per 1e18 tokens): exact, no rounding
  bal="$(cc "$USDC" 'balanceOf(address)(uint256)' "$INVESTOR")"
  dec_lt "$bal" "$cost" && die "investor USDC balance $bal is below the listing cost $cost"
  tx_step "[$label] investor MockUSDC.approve(address,uint256) marketplace $cost" INVESTOR_KEY "$USDC" 'approve(address,uint256)' "$MKT" "$cost"
  tx_step "[$label] investor RWAMarketplace.buy(uint256,uint256) listing $listing, $amount tokens for $(cast format-units "$cost" 6) USDC" INVESTOR_KEY "$MKT" 'buy(uint256,uint256)' "$listing" "${amount}000000000000000000"
  [[ "$(cc "$token" 'balanceOf(address)(uint256)' "$INVESTOR")" == "${amount}000000000000000000" ]] || die "investor does not hold the purchased tokens"

  step "[$label] wait until block.timestamp >= dueDate ($due)"
  wait_until "$due"

  bal="$(cc "$USDC" 'balanceOf(address)(uint256)' "$DEBTOR")"
  dec_lt "$bal" "$face" && die "debtor USDC balance $bal is below the face amount $face"
  tx_step "[$label] debtor MockUSDC.approve(address,uint256) AssetOnboarding $face" DEBTOR_KEY "$USDC" 'approve(address,uint256)' "$OB" "$face"
  tx_step "[$label] debtor payOrder(uint256) $id" DEBTOR_KEY "$OB" 'payOrder(uint256)' "$id"
  expect_state "$id" Repaid
  tx_step "[$label] investor token.redeem(uint256) ${amount} tokens at par" INVESTOR_KEY "$token" 'redeem(uint256)' "${amount}000000000000000000"

  local ts
  ts="$(cc "$token" 'status()(uint8)')"
  printf '     [%s] final: application %s = %s, token WO-%s status = %s, investor USDC %s, issuer USDC %s\n' \
    "$label" "$id" "$(app_state "$id")" "$id" "${TOKEN_STATUSES[$ts]:-?}" \
    "$(cast format-units "$(cc "$USDC" 'balanceOf(address)(uint256)' "$INVESTOR")" 6)" \
    "$(cast format-units "$(cc "$USDC" 'balanceOf(address)(uint256)' "$ISSUER")" 6)"
  [[ "$(app_state "$id")" == "Repaid" && "$ts" == "3" ]] || die "work order $label did not end Repaid/Settled"
}

# ------------------------------------------------------------------ run
if [[ "$DRY_RUN" == "1" ]]; then
  printf '== Planned steps (DRY_RUN; read-only checks above) ==\n'
  (( HAVE_WALLETS )) || note "no wallet file yet: every wallet check below assumes a fresh wallet"
  fund_wallets
  setup_tenor
  setup_validator_role
  for r in issuer debtor investor; do
    case "$r" in issuer) a="$ISSUER"; k=ISSUER_KEY ;; debtor) a="$DEBTOR"; k=DEBTOR_KEY ;; investor) a="$INVESTOR"; k=INVESTOR_KEY ;; esac
    kyc_one "$r" "${a:-0x0000000000000000000000000000000000000000}" "$k"
  done
  usdc_one investor "${INVESTOR:-0x0000000000000000000000000000000000000000}" INVESTOR_KEY
  usdc_one debtor "${DEBTOR:-0x0000000000000000000000000000000000000000}" DEBTOR_KEY
  setup_issuer
  plan_work_order A 1000 1
  plan_work_order B 500 0
  printf '\nDRY_RUN complete: nothing was sent or written.\n'
  exit 0
fi

printf '== Setup ==\n'
fund_wallets
setup_tenor
setup_validator_role
kyc_one issuer "$ISSUER" ISSUER_KEY
kyc_one debtor "$DEBTOR" DEBTOR_KEY
kyc_one investor "$INVESTOR" INVESTOR_KEY
note "validator needs no KYC: claimReview/approve do not touch the registry for the caller"
usdc_one investor "$INVESTOR" INVESTOR_KEY
usdc_one debtor "$DEBTOR" DEBTOR_KEY
setup_issuer

printf '\n== Work order A (full lifecycle) ==\n'
run_work_order A 1000 1
printf '\n== Work order B (left listed for the live demo) ==\n'
run_work_order B 500 0

# ------------------------------------------------------------------ summary
printf '\n== Summary ==\n'
printf 'Chain %s | AssetOnboarding %s\n' "$CHAIN_ID" "$OB"
for (( i = 0; i < ${#WO_IDS[@]}; i++ )); do
  printf 'Application %s  ref %s  token %s  listing %s  state %s\n  journey: http://localhost:3200/journey/%s\n' \
    "${WO_IDS[$i]}" "${WO_REFS[$i]}" "${WO_TOKENS[$i]}" "${WO_LISTINGS[$i]}" "$(app_state "${WO_IDS[$i]}")" "${WO_IDS[$i]}"
done
printf 'Wallets (addresses only; keys are in %s, mode 600):\n' "$WALLET_FILE"
printf '  admin     %s\n  issuer    %s\n  debtor    %s\n  validator %s\n  investor  %s\n' "$ADMIN" "$ISSUER" "$DEBTOR" "$VALIDATOR" "$INVESTOR"
printf 'Transactions this run: %s | gas paid by wallets ~%s ETH (excludes Base L1 data fee) | ETH funded to wallets %s\n' \
  "$TX_COUNT" "$(cast from-wei "$GAS_WEI")" "$(cast from-wei "$FUNDED_WEI")"
printf 'Transaction links:\n'
for e in "${TX_LOG[@]}"; do printf '  %s\n    %s\n' "${e%%|*}" "${e##*|}"; done
