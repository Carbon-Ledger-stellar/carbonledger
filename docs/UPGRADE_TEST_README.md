# Contract Upgrade Tests

How to run CarbonLedger's contract upgrade tests and what they check. For the
upgrade procedure itself, see the [Contract Upgrade Guide](UPGRADE_GUIDE.md)
and the [contract upgrade runbook](runbooks/contract-upgrade.md).

> **Changed:** earlier versions of this page told testers to run
> `run-upgrade-tests.sh`. That script was deleted in a refactor and does not
> exist any more. Use the commands below.

---

## Quick start

From the repository root:

```bash
cargo test --manifest-path tests/Cargo.toml --test upgrade_path
```

This is the main upgrade test suite. It runs entirely inside the Soroban test
environment, so you need no network, keys or deployed contracts. The first run
also compiles the `carbon_credit` contract to WASM (see
[How the WASM fixture is built](#how-the-wasm-fixture-is-built)), so you need
the `wasm32-unknown-unknown` target:

```bash
rustup target add wasm32-unknown-unknown
```

To run a single test:

```bash
cargo test --manifest-path tests/Cargo.toml --test upgrade_path test_credit_upgrade_admin_only
```

| What | Where |
|------|-------|
| Test source | [`tests/upgrade_path_test.rs`](../tests/upgrade_path_test.rs) |
| Test crate manifest (`[[test]] name = "upgrade_path"`) | [`tests/Cargo.toml`](../tests/Cargo.toml) |
| WASM fixture build script | [`tests/build.rs`](../tests/build.rs) |
| Optional testnet script | [`scripts/test_upgrade_path.sh`](../scripts/test_upgrade_path.sh) |

---

## What the upgrade tests verify

The suite covers all four core contracts: `carbon_registry`, `carbon_credit`,
`carbon_marketplace` and `carbon_oracle`. Three properties must hold through
an upgrade:

1. **Only the admin can upgrade.** A non-admin call to `upgrade_contract` is
   rejected.
2. **Stored state survives the upgrade.** Ledger entries written before the
   upgrade still decode to the same values afterwards. Retired credits in
   particular must stay retired: retirement is irreversible.
3. **Versions are consistent.** Every contract reports the expected
   `get_version()` after an upgrade.

| Test | Contract | Verifies |
|------|----------|----------|
| `test_credit_wasm_upgrade_preserves_active_credit_balance` | `carbon_credit` | Uploads the real compiled WASM and swaps the executable with `upgrade_contract`. The minted batch's owner, amount and status read back unchanged through the new code, and `get_version()` returns `2`. |
| `test_registry_upgrade_admin_only` | `carbon_registry` | A non-admin upgrade call is rejected. An admin upgrade succeeds, bumps the version 1 → 2, and records `from_version`, `to_version`, `upgraded_by` and `wasm_hash` in the upgrade history. |
| `test_registry_retired_credits_preserved_after_upgrade` | `carbon_registry` | A project's `total_credits_issued` (1000) and `total_credits_retired` (300) are unchanged after the upgrade, and retiring more than the remaining balance is still rejected. |
| `test_credit_upgrade_admin_only` | `carbon_credit` | A non-admin upgrade call is rejected. An admin upgrade bumps the version to 2. |
| `test_credit_retired_records_preserved_after_upgrade` | `carbon_credit` | A `PartiallyRetired` batch keeps that status and its retirement certificate (amount 800) after the upgrade. Retiring more than the remaining balance is still rejected. |
| `test_marketplace_upgrade_admin_only` | `carbon_marketplace` | A non-admin upgrade call is rejected. An admin upgrade bumps the version to 2. |
| `test_marketplace_listings_preserved_after_upgrade` | `carbon_marketplace` | An existing listing keeps `amount_available` (100) and `Active` status after the upgrade. |
| `test_oracle_upgrade_admin_only` | `carbon_oracle` | A non-admin upgrade call is rejected. An admin upgrade bumps the version to 2. |
| `test_oracle_monitoring_preserved_after_upgrade` | `carbon_oracle` | Submitted monitoring data (`tonnes_verified` = 5000) is unchanged, and the project still counts as monitoring-current, after the upgrade. |
| `test_all_contracts_version_consistency` | all four | All four contracts start at version 1 and report version 2 after each is upgraded. |

### How the WASM fixture is built

`test_credit_wasm_upgrade_preserves_active_credit_balance` does not use a mock
WASM hash. `tests/build.rs` compiles `contracts/carbon_credit` to
`wasm32-unknown-unknown` in release mode, from the same source as the release
artifact, and passes the path to the test as `CARBON_CREDIT_WASM`. The test
then uploads that WASM and calls the real executable-replacement path, so
storage-layout incompatibilities show up as decode failures.

---

## Optional: testnet upgrade script

[`scripts/test_upgrade_path.sh`](../scripts/test_upgrade_path.sh) runs a full
upgrade scenario against Stellar **testnet**, using the standalone
`contracts/carbon_registry_v1` and `contracts/carbon_registry_v2` crates. It
deploys v1, then registers, verifies, issues and retires credits. It then
deploys v2, replays the state, calls v2-only functions (`certify_project`,
`get_version`), and checks that a non-admin `upgrade_from_v1` and an
over-retirement are both rejected.

```bash
ADMIN_SECRET_KEY=S... ORACLE_SECRET_KEY=S... VERIFIER_SECRET_KEY=S... \
  ./scripts/test_upgrade_path.sh
```

> **Known issues — not part of CI.** The script needs funded testnet accounts
> and the legacy `soroban` CLI binary (now shipped as `stellar`). As written,
> it also builds v1/v2 with `cargo build --package` from `contracts/`. Those
> crates are not members of that workspace, and the script then looks for the
> WASM under `./target` instead of the crates' own target directory. Fix both
> before relying on the script. The `cargo test` suite above is the supported
> way to verify upgrades.

---

## Before shipping a contract upgrade

1. `cargo test --manifest-path tests/Cargo.toml --test upgrade_path` passes.
2. The contract's own unit tests pass:
   `cargo test --manifest-path contracts/Cargo.toml`.
3. If storage types changed, add a test to `tests/upgrade_path_test.rs` that
   writes state with the old layout and reads it back after the upgrade.
4. Follow the [Contract Upgrade Guide](UPGRADE_GUIDE.md) for the governance and
   deployment steps.

## Keeping this page accurate

`node scripts/check-docs.mjs` (CI: `.github/workflows/docs-check.yml`) fails
the build if any document in `docs/` references a `scripts/...` file that does
not exist. That check would have caught the reference to the deleted script.
