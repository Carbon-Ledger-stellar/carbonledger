# Pause Operations Guide

> **Audience:** Contract administrators with the designated admin keypair.  
> **Tested against:** `carbon_credit` and `carbon_marketplace` crate version `0.1.0` (on-chain `get_version` = `1`, no upgrades applied), source as of commit `a62b559` (2026-12-18). Every function name, argument and error code below was checked against `contracts/carbon_credit/src/lib.rs` and `contracts/carbon_marketplace/src/lib.rs`.  
> **Re-verify before use:** run `scripts/test-pause-operations.sh abi` (offline) after any contract change, and confirm `get_version` on the live contract (see [Prerequisites](#prerequisites)). If the on-chain version is higher than `1`, check this guide against that release's ABI before following it.

### ABI quick reference

| Contract | Pause | Unpause | Read pause state | Wrong-admin error |
|---|---|---|---|---|
| `carbon_credit` | `pause_operations(admin: Address, until_timestamp: u64)`, time-boxed, max 72 h<br>`pause(admin: Address)`, indefinite | `unpause_operations(admin: Address)` or `unpause(admin: Address)` | `is_paused() -> bool`, `get_pause_state() -> bool` | `#7 UnauthorizedVerifier` |
| `carbon_marketplace` | `pause_operations(admin: Address, until_timestamp: u64)`, time-boxed, max 72 h | `unpause_operations(admin: Address)` | *no getter*: probe with a simulated `delist_credits`, which fails with `#27 EmergencyPaused` while paused | `#7 UnauthorizedVerifier` |

Things the v1 version of this guide got wrong:

- `pause` and `unpause` take **no** `--reason` or `--note` argument. Every pause and unpause call needs `--admin <G... address>`, and the `PausedEvent.reason` field is always `None`. Record the reason in the incident channel.
- `carbon_marketplace` has **no** `pause`, `unpause` or `is_paused`. It has only `pause_operations` and `unpause_operations`.
- There is **no** `get_admin`. Use `has_role` on `carbon_credit` instead.
- `until_timestamp` must satisfy `now < until_timestamp <= now + 259200` (72 h) in **ledger** time. Otherwise the call fails with `InvalidPauseWindow` (`#28` on credit, `#26` on marketplace).
- `pause` on `carbon_credit` is **indefinite**: it never expires. The 72-hour expiry applies only to `pause_operations`. This guide uses `pause_operations` on both contracts so they expire together.
- `upgrade_contract` refuses to run while a contract is paused (`EmergencyPaused`). To deploy a patched WASM, unpause first.

## Table of Contents

- [When to Pause](#when-to-pause)
- [Prerequisites](#prerequisites)
- [Step-by-Step Pause Instructions](#step-by-step-pause-instructions)
- [Step-by-Step Unpause Instructions](#step-by-step-unpause-instructions)
- [Post-Pause Checklist](#post-pause-checklist)
- [Rollback Procedures](#rollback-procedures)
- [Communication Templates](#communication-templates)

---

## When to Pause

Pause the contract when you have confirmed evidence of an active security incident or integrity violation. Do **not** pause pre-emptively for suspected issues that are not yet confirmed — every pause disrupts real users and has a 72-hour expiry clock.

### Pause immediately if any of the following are true

- A wallet is minting credits without a valid `oracle` invocation (`UnauthorizedOracle` errors spiking in Horizon).
- Serial number conflicts are appearing at an abnormal rate (`SerialNumberConflict = 6` events).
- USDC is leaving the marketplace contract to unexpected addresses.
- A researcher or community member has reported a reproducible exploit path.
- `DoubleCountingDetected = 14` errors are appearing in normal transaction flow (indicates a serial number bypass attempt).

### Do not pause for

- Oracle price staleness — use the circuit breaker (`CircuitBreakerTripped = 22`) mechanism instead.
- Frontend bugs or API failures — these are off-chain and do not require a contract pause.
- Routine maintenance — contracts are immutable; there is no maintenance window concept.
- Suspected but unconfirmed issues — investigate first using read-only queries.

> For a full decision tree, see the [Emergency Pause Runbook](runbooks/emergency-pause.md).

---

## Prerequisites

Before pausing, confirm you have:

- [ ] The admin key loaded as a Stellar CLI identity (here named `admin`). `--source-account` accepts an identity name or an `S...` secret; `--admin` needs the `G...` public address.
- [ ] The Stellar CLI installed and configured for the correct network (`testnet` or `mainnet`).
- [ ] The deployed contract IDs (`CARBON_CREDIT_CONTRACT_ID`, `CARBON_MARKETPLACE_CONTRACT_ID`) from your `.env`.
- [ ] An open incident channel (Slack, Discord, or equivalent) with UTC timestamps.
- [ ] At least one other team member notified and standing by.

```bash
export NETWORK=testnet                      # or mainnet
export ADMIN=$(stellar keys address admin)  # G... address of the admin identity

# Confirm network configuration
stellar network ls

# Confirm the identity holds the Admin role on carbon_credit (expected: true)
stellar contract invoke --id $CARBON_CREDIT_CONTRACT_ID --source-account admin --network $NETWORK --send=no \
  -- has_role --target $ADMIN --role Admin

# Confirm the contract version this guide was tested against (expected: 1)
stellar contract invoke --id $CARBON_CREDIT_CONTRACT_ID      --source-account admin --network $NETWORK --send=no -- get_version
stellar contract invoke --id $CARBON_MARKETPLACE_CONTRACT_ID --source-account admin --network $NETWORK --send=no -- get_version
```

`carbon_marketplace` has no admin getter. Its admin is the address passed to `initialize`; check it against the deployment record.

---

## Step-by-Step Pause Instructions

### 1 — Open the incident channel

Record the UTC timestamp immediately:

```bash
date -u "+Incident opened: %Y-%m-%dT%H:%M:%SZ"
# Example: Incident opened: 2026-09-24T13:18:50Z
```

Post in your incident channel: `[P0 STARTED] Contract pause initiated by <your-name> at <timestamp>. Reason: <one-line description>.`

### 2 — Compute the pause expiry

Both contracts accept at most 72 hours, measured from the **ledger** timestamp, which can lag wall-clock time by a few seconds. Use 71 hours to leave a margin:

```bash
export PAUSE_UNTIL=$(( $(date -u +%s) + 71*3600 ))
date -u -d @$PAUSE_UNTIL "+Pause expires: %Y-%m-%dT%H:%M:%SZ"   # macOS: date -u -r $PAUSE_UNTIL
```

### 3 — Pause `carbon_credit`

```bash
stellar contract invoke \
  --id $CARBON_CREDIT_CONTRACT_ID \
  --source-account admin \
  --network $NETWORK \
  -- pause_operations \
  --admin $ADMIN \
  --until_timestamp $PAUSE_UNTIL
```

On success the CLI prints the transaction hash and the function returns no value. Record the hash.

| Error | Meaning | Action |
|---|---|---|
| `Error(Contract, #7)` | `UnauthorizedVerifier`: the `--admin` address does not hold the `Admin` role | Re-run the `has_role` check. Do not try other keys until the correct admin address is confirmed. |
| `Error(Contract, #28)` | `InvalidPauseWindow`: `until_timestamp` is in the past or more than 72 h ahead | Recompute `PAUSE_UNTIL` (step 2) |
| `Error(Auth, InvalidAction)` | `--source-account` does not match `--admin` | Use the same identity for both |

If the incident commander requires a pause with no expiry, use `-- pause --admin $ADMIN` instead. It stays in force until `unpause` or `unpause_operations` is called. Record that choice in the incident channel, because the expiry reminders below do not apply to it.

### 4 — Pause `carbon_marketplace`

```bash
stellar contract invoke \
  --id $CARBON_MARKETPLACE_CONTRACT_ID \
  --source-account admin \
  --network $NETWORK \
  -- pause_operations \
  --admin $ADMIN \
  --until_timestamp $PAUSE_UNTIL
```

Errors are the same as in step 3, except that an invalid window is `#26` on this contract. The marketplace checks the admin against its stored `Admin` address, not the role table.

### 5 — Verify both contracts are paused

```bash
# carbon_credit: read-only getters
stellar contract invoke --id $CARBON_CREDIT_CONTRACT_ID --source-account admin --network $NETWORK --send=no -- is_paused
# Expected: true
stellar contract invoke --id $CARBON_CREDIT_CONTRACT_ID --source-account admin --network $NETWORK --send=no -- get_pause_state
# Expected: true

# carbon_marketplace: no getter. Simulate a pause-gated call (nothing is submitted).
stellar contract invoke --id $CARBON_MARKETPLACE_CONTRACT_ID --source-account admin --network $NETWORK --send=no \
  -- delist_credits --seller $ADMIN --listing_id pause-probe
# Expected while paused:   Error(Contract, #27)   (EmergencyPaused)
# Expected when unpaused:  Error(Contract, #10)   (ListingNotFound)
```

### 6 — Confirm pause events

Both contracts emit an event with topics `("c_ledger", "paused")` and a `PausedEvent { admin, paused_at, reason: None }` body (see [Pause Events Reference](PAUSE_EVENTS.md)):

```bash
START=$(( $(stellar ledger latest --network $NETWORK --output json | jq .sequence) - 50 ))
stellar events --network $NETWORK --start-ledger $START \
  --id $CARBON_CREDIT_CONTRACT_ID --id $CARBON_MARKETPLACE_CONTRACT_ID \
  --topic "c_ledger,paused" --output pretty
```

Expect one event per contract, each with `admin` equal to `$ADMIN`.

### 7 — Stop the oracle services

With the contracts paused, oracle submissions will fail. Stop the oracle services to avoid log flooding:

```bash
# If running as systemd services
sudo systemctl stop carbonledger-oracle-verification
sudo systemctl stop carbonledger-oracle-price
sudo systemctl stop carbonledger-oracle-satellite

# If running as Docker containers
docker-compose stop oracle_verification oracle_price oracle_satellite

# If running in the background
pkill -f "verification_listener.py"
pkill -f "price_oracle.py"
pkill -f "satellite_monitor.py"
```

### 8 — Log the pause details

Record in your incident channel:

```
[PAUSED] carbon_credit:     <tx hash> at ledger <ledger number>
[PAUSED] carbon_marketplace: <tx hash> at ledger <ledger number>
[EXPIRY] Pause expires at:  <PAUSE_UNTIL as UTC>
[NEXT]   Renewal required by: <PAUSE_UNTIL - 6h>
```

---

## Step-by-Step Unpause Instructions

Only unpause when the security team has confirmed the incident is resolved and it is safe to resume operations.

### 1 — Confirm resolution criteria are met

Before unpausing, all of the following must be true:

- [ ] The attack vector has been identified and confirmed closed (or confirmed to be a false positive).
- [ ] An audit of affected serial ranges has been completed.
- [ ] No further anomalous transactions have been observed in the last 30 minutes.
- [ ] At least two team members have reviewed and approved the decision to unpause.
- [ ] A post-incident review meeting has been scheduled.

### 2 — Unpause `carbon_marketplace` first

Unpause the marketplace first so users can see their balances before trading resumes. Neither unpause function takes a note argument; record the resolution note in the incident channel.

```bash
stellar contract invoke \
  --id $CARBON_MARKETPLACE_CONTRACT_ID \
  --source-account admin \
  --network $NETWORK \
  -- unpause_operations \
  --admin $ADMIN
```

### 3 — Unpause `carbon_credit`

```bash
stellar contract invoke \
  --id $CARBON_CREDIT_CONTRACT_ID \
  --source-account admin \
  --network $NETWORK \
  -- unpause_operations \
  --admin $ADMIN
```

`unpause_operations` and `unpause` on `carbon_credit` do the same thing, and both clear an indefinite `pause`.

### 4 — Verify both contracts are unpaused

```bash
stellar contract invoke --id $CARBON_CREDIT_CONTRACT_ID --source-account admin --network $NETWORK --send=no -- is_paused
# Expected: false

stellar contract invoke --id $CARBON_MARKETPLACE_CONTRACT_ID --source-account admin --network $NETWORK --send=no \
  -- delist_credits --seller $ADMIN --listing_id pause-probe
# Expected: Error(Contract, #10)  (ListingNotFound, so the pause gate is open)
```

Confirm the `("c_ledger", "unpaused")` events with the `stellar events` command from pause step 6, using `--topic "c_ledger,unpaused"`.

### 5 — Restart oracle services

```bash
# If running as systemd services
sudo systemctl start carbonledger-oracle-verification
sudo systemctl start carbonledger-oracle-price
sudo systemctl start carbonledger-oracle-satellite

# If running as Docker containers
docker-compose start oracle_verification oracle_price oracle_satellite
```

### 6 — Monitor for 30 minutes post-unpause

Watch the Horizon event stream and application logs for 30 minutes after resuming to confirm no anomalous activity recurs.

```bash
# Stream live operations on the credit contract
curl "https://horizon-testnet.stellar.org/accounts/$CARBON_CREDIT_CONTRACT_ID/operations?order=asc&cursor=now" \
  --header "Accept: text/event-stream"
```

---

## Post-Pause Checklist

Complete this checklist after every pause event, whether the contract was subsequently unpaused or is still paused.

### Immediate (within 15 minutes of pause)

- [ ] Incident channel open with timestamped log.
- [ ] Both contracts confirmed paused (credit `is_paused() == true`, marketplace probe returns `#27`).
- [ ] Oracle services stopped.
- [ ] Stakeholders notified (see [Communication Templates](#communication-templates)).
- [ ] Pause expiry time noted and calendar reminder set.

### Within 1 hour

- [ ] Initial investigation underway — recent transactions reviewed.
- [ ] Attack vector hypothesis documented.
- [ ] Affected serial number ranges identified (if any).
- [ ] Stellar Development Foundation contacted if the exploit involves the Soroban runtime.

### Before pause expiry (≥ 6 hours before 72-hour expiry)

If the incident is still ongoing, renew the pause. `pause_operations` can be called while already paused; it overwrites the expiry with a new window, measured from now:

```bash
export PAUSE_UNTIL=$(( $(date -u +%s) + 71*3600 ))

stellar contract invoke --id $CARBON_CREDIT_CONTRACT_ID --source-account admin --network $NETWORK \
  -- pause_operations --admin $ADMIN --until_timestamp $PAUSE_UNTIL

stellar contract invoke --id $CARBON_MARKETPLACE_CONTRACT_ID --source-account admin --network $NETWORK \
  -- pause_operations --admin $ADMIN --until_timestamp $PAUSE_UNTIL
```

If a pause lapses, the contracts resume on their own. A lapsed pause clears itself at the next state-changing call.

Log the renewal in the incident channel.

### After unpausing

- [ ] Unpause events confirmed on Horizon.
- [ ] Oracle services restarted and producing valid data.
- [ ] 30-minute post-unpause monitoring completed with no anomalies.
- [ ] User-facing status page updated to "Operational".
- [ ] Post-incident review meeting scheduled.
- [ ] Incident channel archived with full timeline.

---

## Rollback Procedures

Soroban contracts are immutable — there is no rollback of on-chain state in the traditional sense. If a security incident resulted in illegitimate state changes (e.g., fraudulent mints), the recovery path is:

1. **Do not attempt to "undo" on-chain state** by issuing counter-transactions.
2. **Identify the affected serial ranges** — query all minted batches after the last known-good ledger.
3. **Engage a smart contract auditor** to review the exploit path before re-deploying.
4. **Deploy patched contracts** (new contract IDs) following the [Contract Upgrade Runbook](runbooks/contract-upgrade.md). To upgrade the existing contract in place with `upgrade_contract`, unpause it first: `upgrade_contract` returns `EmergencyPaused` while paused.
5. **Re-mint credits legitimately** from audited serial ranges only.
6. **Update contract IDs** in `.env`, frontend config, and the oracle configuration.

The pause mechanism prevents further damage but cannot reverse damage already done. Speed of detection and containment is the primary defense.

---

## Communication Templates

### Internal team notification (within 15 minutes)

Send to the `#carbonledger-incidents` channel or equivalent:

```
[P0 INCIDENT - CONTRACTS PAUSED]
Time: <UTC timestamp>
Who: <your name>
Affected: carbon_credit, carbon_marketplace (both paused)
Pause expiry: <UTC timestamp + 72h>

What we know:
- <one-paragraph description of the triggering event>

What we don't know yet:
- Whether any credits were illegitimately minted/transferred
- Exact attack vector

Immediate next steps:
- Reviewing transactions since ledger <number>
- <name> is investigating on-chain data
- Status update in 30 minutes

Incident channel: <link>
```

### User-facing status page update (within 30 minutes)

Post to your status page (e.g., status.carbonledger.io):

```
Investigating - Contract Operations Temporarily Suspended

We are currently investigating a reported issue affecting the CarbonLedger
marketplace and credit contracts. As a precautionary measure, all purchases,
retirements, and credit minting have been temporarily suspended.

Your existing credits and retirement certificates are safe and unaffected.
All read operations (viewing credits, browsing listings, certificate
verification) remain fully available.

We are actively investigating and will provide an update within 60 minutes.

Started: <UTC timestamp>
```

### User-facing status update — resolved

```
Resolved - Contract Operations Resumed

The issue affecting CarbonLedger contract operations has been resolved.
All marketplace and credit contract functions are now fully operational.

Summary: <one sentence describing what happened and that it is resolved>

Your credits and retirement certificates were not affected.

We will publish a full post-incident report within 48 hours.

Duration: <pause duration>
Resolved: <UTC timestamp>
```

### Stakeholder notification email

```
Subject: [CarbonLedger] Service Interruption - <date>

To: <project developers, corporate buyers affected>

We are writing to inform you that CarbonLedger's marketplace and credit
contract operations were temporarily suspended on <date> from <start time>
to <end time> UTC (<duration>) while we investigated a security concern.

What happened: <brief, non-technical description>

What was affected:
- Credit purchases and retirements were temporarily blocked
- Existing credits and certificates remain valid and unaffected
- All audit trail data is intact and publicly verifiable

What we did: <brief description of response>

What you should do:
- No action required. Any operations that failed during the suspension
  may be resubmitted.

If you have questions, please contact security@carbonledger.io.

The CarbonLedger Team
```

---

## Related Documentation

- [Emergency Pause Runbook](runbooks/emergency-pause.md) — decision tree and step-by-step emergency procedures
- [Pause Testing Guide](PAUSE_TESTING_GUIDE.md) — test suite for the pause mechanism
- [`scripts/test-pause-operations.sh`](../scripts/test-pause-operations.sh) — exercises every step of this guide (`abi` offline check, `live` run against testnet or a local network)
- [Pause Events Reference](PAUSE_EVENTS.md) — event structures emitted during pause/unpause
- [Contract Exploit Runbook](runbooks/contract-exploit.md) — broader incident response for exploits
- [Contract Upgrade Runbook](runbooks/contract-upgrade.md) — deploying patched contracts
- [Key Rotation Procedures](KEY_ROTATION_PROCEDURES.md) — admin key management
- [Contacts](runbooks/contacts.md) — on-call contacts for security incidents
