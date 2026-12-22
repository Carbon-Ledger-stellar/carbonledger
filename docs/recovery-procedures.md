# Emergency Pause and Recovery Procedures

This runbook covers safe shutdown, containment, and recovery of the four core
Soroban contracts: `carbon_registry`, `carbon_credit`, `carbon_marketplace`, and
`carbon_oracle`.

All pause, unpause, freeze, and unfreeze entry points require the contract
admin. In production the admin MUST be the multi-sig governance address (or an
address only controllable by the multi-sig governance contract); the contracts
treat that address as the governance integration point. No pause or recovery
action requires deleting or migrating contract state.

## Function Reference

| Contract | Pause | Unpause | Recovery |
|----------|-------|---------|----------|
| `carbon_registry` | `pause(admin)`, `pause_operations(admin, until)` | `unpause(admin)`, `unpause_operations(admin)` | `freeze_project(admin, project_id, reason)`, `unfreeze_project(admin, project_id, reason)` |
| `carbon_credit` | `pause(admin)`, `pause_contract(admin)`, `pause_operations(admin, until)` | `unpause(admin)`, `unpause_contract(admin)`, `unpause_operations(admin)` | `freeze_batch(admin, batch_id, reason)`, `unfreeze_batch(admin, batch_id, reason)` |
| `carbon_marketplace` | `pause(admin)`, `pause_operations(admin, until)` | `unpause(admin)`, `unpause_operations(admin)` | `freeze_listing(admin, listing_id, reason)`, `unfreeze_listing(admin, listing_id, reason)`, `suspend_project(admin, project_id)`, `unsuspend_project(admin, project_id)` |
| `carbon_oracle` | `pause(admin)`, `pause_operations(admin, until)` | `unpause(admin)`, `unpause_operations(admin)` | `rotate_oracle(admin, new_oracle, new_pub_key)` |

Notes:

- `pause_operations(admin, until)` is time-bounded: `now < until <= now + 72h`.
  It self-heals lazily on the first write after expiry.
- `pause(admin)` is indefinite and must be followed by an intentional
  `unpause(admin)`.
- Recovery freeze/unfreeze functions deliberately bypass `require_not_paused`
  so operators can contain a specific project, batch, or listing while the
  contract is already paused.
- Read-only queries remain available during a pause.

## Admin Event Log

Every pause, unpause, freeze, and unfreeze emits an event under the
`("c_ledger", <kind>)` topic so indexers and monitoring can reconstruct actions:

| Topic 2 | Emitted by | Payload |
|---------|------------|---------|
| `paused` | all four contracts | `admin`, `paused_at`, optional `reason` / `until` |
| `unpaused` | all four contracts | `admin`, `unpaused_at`, optional `reason` |
| `proj_frz` / `proj_unf` | `carbon_registry` | `project_id`, `admin`, `reason`, timestamp |
| `batch_frz` / `batch_unf` | `carbon_credit` | `batch_id`, `admin`, `reason`, timestamp |
| `lst_frz` / `lst_unf` | `carbon_marketplace` | `listing_id`, `admin`, `reason`, timestamp |
| `mkt_susp` / `mkt_unsusp` | `carbon_marketplace` | `project_id` |

## Safe Shutdown Checklist

1. Declare an incident channel and incident commander.
2. Identify the affected contract(s) and the smallest safe containment action:
   global pause vs. a single project/batch/listing freeze.
3. Build the admin transaction, collect governance/multi-sig approvals, and
   submit it. Confirm the `paused` or freeze event on-chain.
4. Verify `is_paused()` / `get_pause_state()` (or `get_batch_freeze_record`,
   `get_freeze_record`, `is_listing_frozen`) returns the expected state.
5. Snapshot affected state (project, batch, listing, pending price proposals,
   event history) off-chain for the investigation.
6. Disable or drain off-chain writers (indexer, backend workers, oracle
   signers) that would keep retrying failed writes.
7. Announce status and expected resolution path to users; never ask users to
   submit transactions against a paused contract.
8. Do not resume until the root cause is fixed and the recovery checklist below
   is signed off.

## Scenario 1: Suspected Unauthorized Minting or Supply Anomaly

**Signals:** unexpected `CreditMintedEvent`, supply mismatch, duplicate serial
numbers, alerts on `mint_credits` / `fractional_mint` / `mint_credits_deterministic`.

**Containment:**
1. Pause `carbon_credit` with `pause(admin)` (or a bounded
   `pause_operations(admin, now + 72h)`).
2. If a specific batch is suspect, call `freeze_batch(admin, batch_id, reason)`
   to block transfers and retirements while preserving balances.
3. Pause `carbon_marketplace` to stop secondary trading and fee sweeps.
4. Revoke any compromised privileged role with `revoke_role` (credit admin) or
   `remove_verifier` (registry).

**Recovery:**
1. Reconcile minted batches against oracle-verified tonnes and registry serial
   ranges.
2. Keep fraudulent batches frozen (`CreditStatus::Suspended`) or upgrade the
   contract if state correction is required.
3. Unpause `carbon_marketplace`, then `carbon_credit`, verifying a smoke
   transaction on testnet/staging first.

## Scenario 2: Suspected Fraudulent Project (Registry)

**Signals:** forged metadata, duplicate project registration, verifier
compromise, project-level complaints.

**Containment:**
1. Call `carbon_registry.freeze_project(admin, project_id, reason)`. This stores
   the previous `ProjectStatus` in `ProjectFreezeRecord` and sets the project to
   `Suspended`; no project data is lost.
2. Optionally pause `carbon_marketplace` and call
   `suspend_project(admin, project_id)` so listings from the project are blocked.
3. The credit contract blocks retirements/transfers for suspended batches; freeze
   any already-minted batches with `freeze_batch` if needed.

**Recovery:**
1. Complete verification or legal review.
2. If cleared, call `unfreeze_project(admin, project_id, reason)` to restore the
   exact prior status, and `unsuspend_project` on the marketplace.
3. If rejected, leave the project suspended and follow the rejection workflow
   instead of unfreezing.

## Scenario 3: Suspected Fraudulent Credit Batch

**Signals:** double-counted serials, invalid vintage/issuance, dispute over
ownership or retirement.

**Containment:**
1. Pause `carbon_credit` if the scope is unclear; otherwise call
   `freeze_batch(admin, batch_id, reason)` directly.
2. Call `carbon_marketplace.freeze_listing(admin, listing_id, reason)` for any
   listing referencing the batch to prevent purchases/delisting.
3. Preserve events and export batch state with `get_credit_batch` and
   `get_batch_freeze_record`.

**Recovery:**
1. Resolve the dispute and document evidence.
2. Call `unfreeze_batch(admin, batch_id, reason)` to restore the pre-freeze
   status (`Active`, `PartiallyRetired`, or `FullyRetired`).
3. Unfreeze affected listings and verify purchases/transfers resume.

## Scenario 4: Manipulated or Fraudulent Marketplace Listing

**Signals:** abnormal price, stolen seller key, listing for a frozen/suspended
project, suspicious delisting attempts.

**Containment:**
1. Call `carbon_marketplace.freeze_listing(admin, listing_id, reason)`. The
   listing remains in storage and is blocked from purchase and delist.
2. If multiple listings or the whole market is affected, pause the marketplace.
3. Suspend the associated project with `suspend_project` if broader exposure is
   suspected.

**Recovery:**
1. Validate seller ownership and price/oracle freshness.
2. Either `unfreeze_listing(admin, listing_id, reason)` or leave frozen and
   coordinate a seller-initiated delist after unpausing.
3. Confirm no pending purchases or fee sweeps reference the frozen listing.

## Scenario 5: Compromised or Malfunctioning Oracle

**Signals:** stale or anomalous benchmark prices, invalid monitoring data,
liveness SLA breach flags, `CircuitBreakerTripped` events.

**Containment:**
1. Pause `carbon_oracle` with `pause(admin)` or a bounded pause.
2. Pause `carbon_marketplace` to stop purchases that depend on oracle prices.
3. Rotate the oracle key pair with
   `rotate_oracle(admin, new_oracle, new_pub_key)` and revoke the compromised
   signer off-chain.
4. For projects incorrectly suspended by a bad oracle flag, review and restore
   them with `carbon_registry.unfreeze_project` / appropriate status transition.

**Recovery:**
1. Deploy and fund the new oracle signer.
2. Submit fresh monitoring data and prices; cancel stale pending proposals with
   `cancel_price` / `cancel_proposed_update` as needed.
3. Unpause `carbon_oracle`, then `carbon_marketplace`.

## Scenario 6: Contract State Corruption or Critical Bug

**Signals:** invariant failures, unexpected panics, corrupted listings or
balances, failed migration.

**Containment:**
1. Pause all four contracts to stop state writes.
2. Freeze affected projects/batches/listings to mark the blast radius.
3. Snapshot on-chain state and events; do not delete storage entries.

**Recovery:**
1. Build and audit a patched WASM following `docs/UPGRADE_GUIDE.md`.
2. Unpause only the contracts needed to execute the upgrade (the upgrade entry
   point is pause-gated), or unpause, upgrade, and immediately re-pause.
3. Run post-upgrade verification queries and a smoke transaction before a full
   unpause.

## Scenario 7: Lost, Stuck, or Abused Pause

**Signals:** contract remains paused past the incident, admin key suspected
compromised, pause window renewed repeatedly.

**Containment:**
1. Confirm effective state with `is_paused()` / `get_pause_state()`.
2. If the pause is timed and expired, any state-mutating call clears it lazily;
   otherwise submit `unpause(admin)` from the multi-sig admin.
3. If the admin key is compromised, rotate governance/multi-sig signers via the
   governance process before unpausing.

**Recovery:**
1. Audit all `paused`/`unpaused` events for the pause duration.
2. Reconcile any transactions that failed while paused (they did not mutate
   state).
3. Document lessons learned and update this runbook.

## Scenario 8: Infrastructure / Off-Chain Failure During an Incident

**Signals:** indexer/backend/worker outage, RPC degradation, monitoring gaps.

**Containment:**
1. Treat on-chain state as authoritative; do not restore databases over
   contract state.
2. If writes from off-chain workers could create inconsistent state, pause the
   affected contract(s) until workers are quiesced and restarted against the
   correct ledger.
3. Keep read paths available for auditors and users.

**Recovery:**
1. Rebuild indexes from contract events.
2. Re-enable workers in read-only mode first, verify no duplicate submissions,
   then unpause.
3. Confirm event ingestion has caught up to the current ledger.

## Post-Recovery Verification

- [ ] `is_paused()` / `get_pause_state()` is `false` for every affected contract.
- [ ] No unintended freeze records remain; intended freezes are documented.
- [ ] Pause/unpause/freeze events are indexed and reconciled.
- [ ] A test transfer/purchase/retirement succeeds on the affected path.
- [ ] Incident timeline, root cause, and remediation are recorded.
