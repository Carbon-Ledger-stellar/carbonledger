#!/usr/bin/env bash
# Exercise every step of docs/PAUSE_OPERATIONS_GUIDE.md.
#
# Modes:
#   abi   (default) Offline. Checks that every contract function, argument and
#         error code the guide relies on exists in the current contract source.
#         Needs only bash and grep; safe to run in CI.
#   live  Runs the guide's pause -> verify -> renew -> unpause -> verify cycle
#         against a real network with the Stellar CLI. Refuses mainnet unless
#         ALLOW_MAINNET=1. Pauses the contracts for a few seconds: use testnet,
#         a local network, or a dedicated staging deployment.
#
# Live-mode environment:
#   CARBON_CREDIT_CONTRACT_ID, CARBON_MARKETPLACE_CONTRACT_ID  (required)
#   NETWORK         (default: testnet)
#   ADMIN_IDENTITY  Stellar CLI identity holding the admin key (default: admin)
#   EXPECTED_VERSION  on-chain get_version the guide was tested against (default: 1)
#
# Usage:
#   scripts/test-pause-operations.sh abi
#   NETWORK=testnet scripts/test-pause-operations.sh live
set -euo pipefail

MODE=${1:-abi}
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
CREDIT_SRC="$ROOT/contracts/carbon_credit/src/lib.rs"
MARKET_SRC="$ROOT/contracts/carbon_marketplace/src/lib.rs"
GUIDE="$ROOT/docs/PAUSE_OPERATIONS_GUIDE.md"

pass=0
fail=0
ok()   { echo "  PASS  $*"; pass=$((pass + 1)); }
bad()  { echo "  FAIL  $*"; fail=$((fail + 1)); }
step() { echo; echo "== $*"; }

summary() {
  echo
  echo "Result: $pass passed, $fail failed"
  [ "$fail" -eq 0 ]
}

# ---------------------------------------------------------------------------
# abi mode
# ---------------------------------------------------------------------------
# Collapse whitespace so multi-line signatures can be matched on one line.
flat() { tr -s ' \n\t' ' ' < "$1"; }

expect_sig() { # file label regex
  if flat "$1" | grep -Eq "$3"; then ok "$2"; else bad "$2 (not found in ${1#"$ROOT"/})"; fi
}
expect_no_fn() { # file fn
  if grep -Eq "pub fn $2\(" "$1"; then bad "${1#"$ROOT"/} unexpectedly exposes $2 (guide says it does not exist)"
  else ok "${1#"$ROOT"/} has no $2 (as documented)"; fi
}
expect_err() { # file name code
  if grep -Eq "^\s*$2 = $3," "$1"; then ok "${1#"$ROOT"/}: $2 = #$3"
  else bad "${1#"$ROOT"/}: expected $2 = #$3"; fi
}

run_abi() {
  step "carbon_credit entry points used by the guide"
  expect_sig "$CREDIT_SRC" "pause_operations(admin, until_timestamp: u64)" \
    'pub fn pause_operations\( ?env: Env, admin: Address, until_timestamp: u64 ?\)'
  expect_sig "$CREDIT_SRC" "unpause_operations(admin)" 'pub fn unpause_operations\( ?env: Env, admin: Address ?\)'
  expect_sig "$CREDIT_SRC" "pause(admin)"   'pub fn pause\( ?env: Env, admin: Address ?\)'
  expect_sig "$CREDIT_SRC" "unpause(admin)" 'pub fn unpause\( ?env: Env, admin: Address ?\)'
  expect_sig "$CREDIT_SRC" "is_paused() -> bool"       'pub fn is_paused\( ?env: Env ?\) -> bool'
  expect_sig "$CREDIT_SRC" "get_pause_state() -> bool" 'pub fn get_pause_state\( ?env: Env ?\) -> bool'
  expect_sig "$CREDIT_SRC" "has_role(target, role)"    'pub fn has_role\( ?env: Env, target: Address, role: Role ?\) -> bool'
  expect_sig "$CREDIT_SRC" "get_version() -> u32"      'pub fn get_version\( ?env: Env ?\) -> u32'
  expect_sig "$CREDIT_SRC" "Role::Admin variant"       'pub enum Role \{ ?Admin,'
  expect_sig "$CREDIT_SRC" "72 h pause window"         'now\.saturating_add\(72 \* 60 \* 60\)'
  expect_sig "$CREDIT_SRC" "upgrade_contract refuses while paused" \
    'pub fn upgrade_contract\([^)]*\) -> Result<\(\), CarbonError> \{ ?admin\.require_auth\(\); ?Self::require_role\(&env, &admin, Role::Admin\)\?; ?Self::require_not_paused'
  expect_no_fn "$CREDIT_SRC" get_admin

  step "carbon_credit error codes"
  expect_err "$CREDIT_SRC" UnauthorizedVerifier 7
  expect_err "$CREDIT_SRC" InvalidPauseWindow 28
  expect_err "$CREDIT_SRC" EmergencyPaused 29

  step "carbon_marketplace entry points used by the guide"
  expect_sig "$MARKET_SRC" "pause_operations(admin, until_timestamp: u64)" \
    'pub fn pause_operations\( ?env: Env, admin: Address, until_timestamp: u64 ?\)'
  expect_sig "$MARKET_SRC" "unpause_operations(admin)" 'pub fn unpause_operations\( ?env: Env, admin: Address ?\)'
  expect_sig "$MARKET_SRC" "get_version() -> u32"      'pub fn get_version\( ?env: Env ?\) -> u32'
  expect_sig "$MARKET_SRC" "delist_credits(seller, listing_id) checks pause before listing lookup" \
    'pub fn delist_credits\( ?env: Env, seller: Address, listing_id: String, ?\) -> Result<\(\), CarbonError> \{ ?seller\.require_auth\(\); ?Self::require_not_paused\(&env\)\?; ?let mut listing = Self::load_listing'
  expect_sig "$MARKET_SRC" "72 h pause window"         'now\.saturating_add\(72 \* 60 \* 60\)'
  expect_no_fn "$MARKET_SRC" pause
  expect_no_fn "$MARKET_SRC" unpause
  expect_no_fn "$MARKET_SRC" is_paused
  expect_no_fn "$MARKET_SRC" get_admin

  step "carbon_marketplace error codes"
  expect_err "$MARKET_SRC" UnauthorizedVerifier 7
  expect_err "$MARKET_SRC" ListingNotFound 10
  expect_err "$MARKET_SRC" InvalidPauseWindow 26
  expect_err "$MARKET_SRC" EmergencyPaused 27

  step "guide does not use removed v1 call forms"
  local stale
  # Only command lines: flags at line start, or a CLI function call after "-- ".
  stale=$(grep -nE -- '^\s*--(reason|note) |-- get_admin|-- (pause|unpause|is_paused)\b.*MARKETPLACE|\$ADMIN_SECRET_KEY' "$GUIDE" || true)
  if [ -z "$stale" ]; then ok "no v1 call forms in commands"; else bad "stale v1 call forms in guide:"; echo "$stale"; fi
}

# ---------------------------------------------------------------------------
# live mode
# ---------------------------------------------------------------------------
invoke() { # contract-id [--send=no] -- fn args...
  local id=$1; shift
  stellar contract invoke --id "$id" --source-account "$ADMIN_IDENTITY" --network "$NETWORK" "$@" 2>&1
}

expect_out() { # label expected-substring output
  if grep -q -- "$2" <<<"$3"; then ok "$1"; else bad "$1 (wanted '$2', got: $(tr '\n' ' ' <<<"$3"))"; fi
}

run_live() {
  : "${CARBON_CREDIT_CONTRACT_ID:?set CARBON_CREDIT_CONTRACT_ID}"
  : "${CARBON_MARKETPLACE_CONTRACT_ID:?set CARBON_MARKETPLACE_CONTRACT_ID}"
  NETWORK=${NETWORK:-testnet}
  ADMIN_IDENTITY=${ADMIN_IDENTITY:-admin}
  EXPECTED_VERSION=${EXPECTED_VERSION:-1}
  command -v stellar >/dev/null || { echo "stellar CLI not found"; exit 2; }
  if [ "$NETWORK" = mainnet ] && [ "${ALLOW_MAINNET:-0}" != 1 ]; then
    echo "Refusing to pause mainnet contracts. Set ALLOW_MAINNET=1 if this is intended."; exit 2
  fi

  local CREDIT=$CARBON_CREDIT_CONTRACT_ID MKT=$CARBON_MARKETPLACE_CONTRACT_ID out until
  local ADMIN; ADMIN=$(stellar keys address "$ADMIN_IDENTITY")
  echo "Network: $NETWORK  Admin: $ADMIN"

  step "Prerequisites"
  out=$(invoke "$CREDIT" --send=no -- has_role --target "$ADMIN" --role Admin)
  expect_out "credit: admin identity holds Admin role" true "$out"
  out=$(invoke "$CREDIT" --send=no -- get_version)
  expect_out "credit: get_version = $EXPECTED_VERSION" "$EXPECTED_VERSION" "$out"
  out=$(invoke "$MKT" --send=no -- get_version)
  expect_out "marketplace: get_version = $EXPECTED_VERSION" "$EXPECTED_VERSION" "$out"
  out=$(invoke "$CREDIT" --send=no -- is_paused)
  expect_out "credit: starts unpaused" false "$out"

  step "Pause step 2: invalid window is rejected"
  out=$(invoke "$CREDIT" --send=no -- pause_operations --admin "$ADMIN" --until_timestamp $(( $(date -u +%s) + 80*3600 )) || true)
  expect_out "credit: >72h window -> #28" "#28" "$out"
  out=$(invoke "$MKT" --send=no -- pause_operations --admin "$ADMIN" --until_timestamp $(( $(date -u +%s) + 80*3600 )) || true)
  expect_out "marketplace: >72h window -> #26" "#26" "$out"

  step "Pause steps 3-4: pause_operations on both contracts"
  until=$(( $(date -u +%s) + 3600 ))  # short window: the test always unpauses, but a lapse must be harmless
  out=$(invoke "$CREDIT" -- pause_operations --admin "$ADMIN" --until_timestamp "$until") && ok "credit: paused" || bad "credit: pause failed: $out"
  out=$(invoke "$MKT"    -- pause_operations --admin "$ADMIN" --until_timestamp "$until") && ok "marketplace: paused" || bad "marketplace: pause failed: $out"

  step "Pause step 5: verify paused"
  expect_out "credit: is_paused = true"       true "$(invoke "$CREDIT" --send=no -- is_paused)"
  expect_out "credit: get_pause_state = true" true "$(invoke "$CREDIT" --send=no -- get_pause_state)"
  expect_out "marketplace: probe -> #27 EmergencyPaused" "#27" \
    "$(invoke "$MKT" --send=no -- delist_credits --seller "$ADMIN" --listing_id pause-probe || true)"

  step "Pause step 6: paused events"
  local start
  start=$(( $(stellar ledger latest --network "$NETWORK" --output json | jq .sequence) - 50 ))
  out=$(stellar events --network "$NETWORK" --start-ledger "$start" --id "$CREDIT" --id "$MKT" \
        --topic "c_ledger,paused" --output json 2>&1 || true)
  expect_out "paused events present" paused "$out"

  step "Renewal: pause_operations while already paused"
  until=$(( $(date -u +%s) + 7200 ))
  out=$(invoke "$CREDIT" -- pause_operations --admin "$ADMIN" --until_timestamp "$until") && ok "credit: renewed" || bad "credit: renew failed: $out"
  out=$(invoke "$MKT"    -- pause_operations --admin "$ADMIN" --until_timestamp "$until") && ok "marketplace: renewed" || bad "marketplace: renew failed: $out"

  step "Unpause steps 2-3: marketplace first, then credit"
  out=$(invoke "$MKT"    -- unpause_operations --admin "$ADMIN") && ok "marketplace: unpaused" || bad "marketplace: unpause failed: $out"
  out=$(invoke "$CREDIT" -- unpause_operations --admin "$ADMIN") && ok "credit: unpaused" || bad "credit: unpause failed: $out"

  step "Unpause step 4: verify unpaused"
  expect_out "credit: is_paused = false" false "$(invoke "$CREDIT" --send=no -- is_paused)"
  expect_out "marketplace: probe -> #10 ListingNotFound" "#10" \
    "$(invoke "$MKT" --send=no -- delist_credits --seller "$ADMIN" --listing_id pause-probe || true)"

  step "Indefinite pause path on carbon_credit"
  out=$(invoke "$CREDIT" -- pause --admin "$ADMIN") && ok "credit: pause (indefinite)" || bad "credit: pause failed: $out"
  expect_out "credit: is_paused = true" true "$(invoke "$CREDIT" --send=no -- is_paused)"
  out=$(invoke "$CREDIT" -- unpause --admin "$ADMIN") && ok "credit: unpause" || bad "credit: unpause failed: $out"
  expect_out "credit: is_paused = false" false "$(invoke "$CREDIT" --send=no -- is_paused)"
}

case "$MODE" in
  abi)  run_abi ;;
  live) run_live ;;
  *)    echo "usage: $0 [abi|live]"; exit 2 ;;
esac
summary
