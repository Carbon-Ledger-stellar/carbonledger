# CarbonLedger Deployment Runbooks

Operational procedures for the initial deployment, rolling update, rollback, and disaster recovery of the Docker Compose stack.

These runbooks apply to a Linux host with Docker Compose v2, access to the target environment's secrets, and a checked-out release revision. Use the staging environment first for every release. Do not run destructive recovery steps until the incident owner has approved them.

## Runbook Summary

| Scenario | Estimated time | Expected service interruption | Primary procedure |
| --- | ---: | --- | --- |
| Initial deployment | 30-45 minutes | Planned startup window | [Initial deployment](#initial-deployment) |
| Rolling update | 10-20 minutes | None when health gates pass | [Rolling update](#rolling-update) |
| Rollback | 1-45 minutes per component (see [table](#rollback)) | None to brief write freeze | [Rollback](#rollback) |
| Disaster recovery | 45-120 minutes | Until restore and verification complete | [Disaster recovery](#disaster-recovery) |
| Stale Stellar sequence number (`tx_bad_seq`) | 10-30 minutes | On-chain writes from the affected account fail until resolved; reads unaffected | [Stale Stellar sequence number](#stale-stellar-sequence-number-tx_bad_seq) |

Estimates exclude DNS propagation, contract deployment, backup transfer, and time spent waiting for an incident approval.

## Common Safety Rules

1. Record the release commit, image tags, operator, start time, and target environment in the deployment ticket.
2. Confirm the target is the intended host and environment before running any command.
3. Take or verify a database backup before an initial production deploy, migration, rollback, or recovery.
4. Never copy production secrets into staging. Staging uses separate databases and contract IDs.
5. Treat migrations as forward-only unless the migration owner has supplied and tested a compatible recovery plan. The rolling deployment requires additive migrations so old and new containers can run together.
6. Stop and escalate if a health check fails twice, a migration reports an error, or a contract ID differs from the approved environment record.

## Environment and Compose Files

Run commands from the repository root. The staging overlay uses a separate PostgreSQL database, Redis data volume, and contract configuration:

```bash
# Staging
COMPOSE="docker compose -f docker-compose.yml -f docker-compose.staging.yml"

# Production
COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml"
```

Required staging values include `POSTGRES_PASSWORD`, `JWT_SECRET`, the `STAGING_*_CONTRACT_ID` values, and the oracle/admin key material described in [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md). Production values must come from the production secret store.

Useful read-only checks:

```bash
git rev-parse --short HEAD
$COMPOSE ps
$COMPOSE logs --tail=100 backend
```

## Initial Deployment

**Estimated time:** 30-45 minutes  
**Use for:** a new host or an environment with no running CarbonLedger stack.

### 1. Prepare the host

Verify Docker Compose v2, available disk space, DNS, TLS certificates, and access to the target Stellar network. Create the deployment directory with the repository and the environment file supplied by the platform owner.

```bash
git clone https://github.com/Carbon-Ledger-stellar/carbonledger.git
cd carbonledger
git checkout <approved-release>

# Create or install the environment file using the approved secret-management process.
# Do not commit it.
cp .env.staging.example .env.staging  # staging only, when the example exists
```

For production, use the production environment file and production contract IDs. Do not use the staging overlay for production.

### 2. Validate configuration before startup

```bash
$COMPOSE config >/tmp/carbonledger-compose.rendered.yml
$COMPOSE config --services
```

Review the rendered configuration for the correct database name, network, API URLs, contract IDs, and image tags. Remove the rendered file if it contains secrets.

### 3. Create the stack

```bash
$COMPOSE pull
$COMPOSE up -d
```

Wait for the health checks to pass, then apply committed Prisma migrations:

```bash
$COMPOSE ps
$COMPOSE exec backend npx prisma migrate deploy
```

If migrations fail, do not restart repeatedly. Save the migration output, keep the database backup, and escalate to the release owner.

### 4. Verify every service

```bash
$COMPOSE ps
$COMPOSE logs --tail=100 backend frontend oracle_verification oracle_price oracle_satellite

# The base stack exposes the backend on localhost:3001.
curl --fail --silent --show-error http://localhost:3001/health
curl --fail --silent --show-error http://localhost:3001/health/ready
```

For staging, also verify the public endpoints configured in the environment:

```bash
curl --fail --silent --show-error https://staging-api.carbonledger.com/health
curl --fail --silent --show-error https://staging.carbonledger.com
```

Confirm that the response is from the intended release, the frontend can reach the backend, the database and Redis health checks are green, and all oracle services are connected to staging contract IDs.

### 5. Record the staging acceptance evidence

Before promoting the same release to production, attach all of the following to the deployment ticket:

- Screenshot of `$COMPOSE ps` showing all required services healthy.
- Screenshot of the backend `/health` response and the staging frontend loaded in a browser.
- Screenshot of the Grafana staging dashboard showing service health and no new error spike.
- A short screen recording of one read-only user journey: load the marketplace, open a listing, and confirm the API request succeeds.
- Release commit, image digests, operator, UTC timestamps, and the exact commands used.

The repository contains a visual deployment flow below. It is a procedure aid, not evidence that a particular staging release was executed.

```mermaid
flowchart LR
    A[Approved release] --> B[Pull images]
    B --> C[Start infrastructure]
    C --> D[Apply Prisma migrations]
    D --> E[Health checks]
    E --> F[Browser and API smoke checks]
    F --> G[Attach screenshots and recording]
    G --> H[Promote or stop]
```

## Rolling Update

**Estimated time:** 10-20 minutes  
**Use for:** an application release where the database migration is additive and compatible with both versions.

### 1. Preflight

```bash
export COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml"
git fetch --tags origin
git checkout <approved-release>
git rev-parse --short HEAD
$COMPOSE ps
$COMPOSE exec backend npx prisma migrate status
```

Verify the previous image is available for rollback, the database backup is recent, and no incident is in progress. Announce the deployment window to operators.

### 2. Deploy with the repository script

`scripts/deploy.sh` pulls backend and frontend images, runs `prisma migrate deploy`, starts replacement replicas, waits for health, and runs a backend smoke check. It exits through its rollback handler if a command fails.

```bash
chmod +x scripts/deploy.sh
./scripts/deploy.sh
```

Do not interrupt the script while a replacement is starting unless the host is at risk. The production overlay is configured with `start-first`, one-at-a-time replacement, and a 15-second backend or 10-second frontend delay.

### 3. Verify after the update

```bash
$COMPOSE ps
curl --fail --silent --show-error https://api.carbonledger.com/health
curl --fail --silent --show-error https://carbonledger.com
$COMPOSE logs --since=10m backend frontend | grep -Ei 'error|fatal|exception' || true
docker stats --no-stream
```

Check error rate, latency, database pool usage, Redis connectivity, oracle freshness, and the Grafana alerts for at least 15 minutes. Close the deployment only after the new image digest and health evidence are recorded.

## Rollback

**Estimated time:** 1-45 minutes, depending on the component (see table)  
**Use for:** failed health checks, elevated error rates, incompatible behavior, or a release owner decision.

Roll back only the components the failed release changed. Work in this order: **contracts → backend → database → frontend**. This order stops on-chain damage first, then off-chain writes. The frontend goes last because an older frontend against a newer API is usually safe; the reverse often is not.

| Component | Procedure | Estimated time | User impact during rollback |
| --- | --- | ---: | --- |
| Contract canary traffic | [R1](#r1-contracts) set `trafficPct` to `0` | < 2 min | None |
| Contract (in-place WASM) | [R1](#r1-contracts) `upgrade_contract` with the previous WASM hash | 10-20 min | Writes to that contract fail until done |
| Contract (re-point to previous contract ID) | [R1](#r1-contracts) restore previous `CARBON_*_CONTRACT_ID` | 15-30 min | Writes fail until backend and oracles restart |
| Backend, Kubernetes | [R2](#r2-backend) `scripts/rollback.sh` | 2-5 min | None; stable pods keep serving |
| Backend, Docker Compose | [R2](#r2-backend) recreate with the previous image | 5-10 min | Brief reduced capacity |
| Database migration revert | [R3](#r3-database-migration-revert) | 15-45 min | Write freeze for the affected tables |
| Database restore from backup | [Disaster Recovery](#disaster-recovery) | 45-120 min | Full outage, data loss back to backup point |
| Frontend, Kubernetes | [R4](#r4-frontend) `kubectl rollout undo` | 2-5 min | None |
| Frontend, Docker Compose | [R4](#r4-frontend) recreate with the previous image | 3-5 min | Brief reduced capacity |

Times assume the previous image digest, WASM hash and contract IDs are already recorded in the deployment ticket, and that the backup check in R0 passes. Add 10-15 minutes if they have to be looked up.

### R0. Declare and preserve evidence (all components, 2-3 min)

Stop promotion, record the first failing timestamp, and save logs and container/image information before removing anything:

```bash
export COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml"
export TS=$(date -u +%Y%m%dT%H%M%SZ)
$COMPOSE ps -a
$COMPOSE logs --since=30m backend frontend oracle_verification oracle_price oracle_satellite > rollback-logs-$TS.txt
docker image ls --digests | tee rollback-images-$TS.txt
$COMPOSE exec backend npx prisma migrate status | tee rollback-migrate-status-$TS.txt

# Kubernetes deployments
kubectl rollout history deployment/backend  -n carbonledger | tee -a rollback-k8s-$TS.txt
kubectl rollout history deployment/frontend -n carbonledger | tee -a rollback-k8s-$TS.txt
```

Confirm a database backup newer than the release start exists (`scripts/backup-db.sh` output or the managed-DB snapshot list). If it does not exist and the release ran a migration, take one now before any database step.

### R1. Contracts

Soroban has no automatic rollback. The method depends on how the release changed the contract. Check the deployment ticket.

**R1a. Release used the canary (new contract ID at partial traffic). Time: < 2 min.**

```bash
curl -X POST https://api.carbonledger.io/api/v1/admin/canary \
  -H "Authorization: Bearer $ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{"trafficPct": 0}'
```

All calls return to the primary contract immediately. Confirm the canary panel in Grafana shows 0% traffic. Leave the canary contract deployed for investigation. See [Contract Upgrade Runbook](runbooks/contract-upgrade.md#canary-deployment-strategy).

**R1b. Release upgraded the contract in place with `upgrade_contract`. Time: 10-20 min.**

Soroban keeps storage across WASM upgrades, so you can reinstall the previous code. **Only do this if the failed release made no incompatible storage-layout change.** Old code may not read entries written by new code. If you are not sure, pause the contract instead ([Pause Operations Guide](PAUSE_OPERATIONS_GUIDE.md)) and escalate to the contracts lead.

```bash
export NETWORK=mainnet   # staging drills: testnet
export ADMIN=$(stellar keys address admin)

# 1. Find the previous WASM hash. Each history entry records the hash it upgraded *to*,
#    so the previous code is the entry before the latest (or the original deployment
#    record if this was the first upgrade).
stellar contract invoke --id $CARBON_CREDIT_CONTRACT_ID --source-account admin --network $NETWORK --send=no \
  -- get_upgrade_history_page --offset 0 --limit 10

# 2. If the contract is paused, unpause it first: upgrade_contract fails with EmergencyPaused while paused.
stellar contract invoke --id $CARBON_CREDIT_CONTRACT_ID --source-account admin --network $NETWORK --send=no -- is_paused

# 3. Reinstall the previous code (no-op if the hash is still installed on the network)
stellar contract install --wasm <previous-release>.wasm --source-account admin --network $NETWORK

# 4. Swap the code back
stellar contract invoke --id $CARBON_CREDIT_CONTRACT_ID --source-account admin --network $NETWORK \
  -- upgrade_contract --admin $ADMIN --new_wasm_hash <previous-wasm-hash>

# 5. Verify: version goes up by one (a rollback is recorded as a new upgrade) and the latest history entry has the previous hash
stellar contract invoke --id $CARBON_CREDIT_CONTRACT_ID --source-account admin --network $NETWORK --send=no -- get_version
stellar contract invoke --id $CARBON_CREDIT_CONTRACT_ID --source-account admin --network $NETWORK --send=no -- get_upgrade_history
```

Repeat for each contract the release upgraded. `carbon_registry`, `carbon_marketplace` and `carbon_oracle` expose the same `upgrade_contract(admin, new_wasm_hash)`. `carbon_marketplace` and `carbon_oracle` have no `get_upgrade_history_page`: use `get_upgrade_history`, which returns only the latest record, and take the earlier hash from the deployment ticket. For `carbon_registry`, if multisig upgrades are enabled, use `propose_upgrade` and `approve_upgrade` instead.

**R1c. Release switched the backend to a new contract ID. Time: 15-30 min.**

1. Restore the previous `CARBON_CREDIT_CONTRACT_ID`, `CARBON_MARKETPLACE_CONTRACT_ID`, `CARBON_REGISTRY_CONTRACT_ID` and `CARBON_ORACLE_CONTRACT_ID` values in the secret store, the frontend config and the oracle config.
2. Restart the backend (R2), the oracle services and the frontend (R4) so they read the restored values.
3. Any writes made to the new contract while it was live stay on-chain and are **not** mirrored to the old one. List them from the new contract's events and hand them to the reconciliation runbook ([reconciliation-mismatch.md](runbooks/reconciliation-mismatch.md)).

### R2. Backend

**Kubernetes. Time: 2-5 min.** `scripts/rollback.sh` sets the canary ingress weight to 0, scales `backend-canary` to 0 and runs `kubectl rollout undo deployment/backend`, which returns to the previous ReplicaSet revision:

```bash
NAMESPACE=carbonledger ./scripts/rollback.sh production   # or: staging
kubectl rollout status deployment/backend -n carbonledger
kubectl get deployment backend -n carbonledger -o jsonpath='{.spec.template.spec.containers[0].image}'
```

If the bad release was not the most recent revision, run `kubectl rollout undo deployment/backend -n carbonledger --to-revision=<N>`, with `<N>` taken from the R0 history.

**Docker Compose. Time: 5-10 min.** Use the last known-good image digest from the deployment record:

```bash
export BACKEND_IMAGE=<previous-backend-image@sha256:digest>
docker pull "$BACKEND_IMAGE"
$COMPOSE up -d --no-deps --force-recreate backend
$COMPOSE ps backend
curl --fail --silent --show-error http://localhost:3001/health/ready
```

If the failed release ran a migration that the previous backend cannot work with, do R3 **before** you send traffic to the rolled-back backend. Additive migrations (new nullable columns, new tables, new indexes) do not need R3. The old code ignores them.

### R3. Database migration revert

**Time: 15-45 min.** Prisma migrations here are forward-only: `prisma migrate` has no `down` command. Reverting means writing and applying the inverse SQL by hand, then telling Prisma the migration was rolled back.

Decide first:

| Failed release's migration | Action |
| --- | --- |
| Additive only (`CREATE TABLE`, `ADD COLUMN` nullable or with default, `CREATE INDEX`) | **Leave it in place.** Roll back the code only. Remove the schema in a later forward migration if needed. |
| Did not finish (`prisma migrate status` shows it failed) | Revert any partial changes, then mark it rolled back (steps 2-4). |
| Destructive (`DROP`, `RENAME`, type change, data rewrite) | Inverse SQL cannot recover dropped data. Use [Disaster Recovery](#disaster-recovery) point-in-time restore after the incident owner approves the data-loss window. |

Steps for a revertible migration:

1. **Freeze writes** to the affected tables. Scale the backend to 0, or put it in maintenance mode, so nothing writes during the revert.
2. **Write the inverse SQL** from the migration's `migration.sql` in `backend/prisma/migrations/<timestamp>_<name>/`. Example for a migration that added columns:

   ```sql
   -- rollback-<timestamp>_<name>.sql
   BEGIN;
   ALTER TABLE "RetirementRecord" DROP COLUMN IF EXISTS "certificateCid";
   DROP INDEX IF EXISTS "RetirementRecord_certificateCid_idx";
   COMMIT;
   ```

   Have a second engineer review it. Run it against staging first (see [Staging rollback drill](#staging-rollback-drill)).
3. **Apply it** in one transaction:

   ```bash
   # Single quotes: POSTGRES_USER/POSTGRES_DB are expanded inside the container
   $COMPOSE exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
     < rollback-<timestamp>_<name>.sql
   ```

4. **Mark the migration as rolled back** so the next `migrate deploy` re-applies it after the fix:

   ```bash
   $COMPOSE exec backend npx prisma migrate resolve --rolled-back <timestamp>_<name>
   $COMPOSE exec backend npx prisma migrate status
   ```

   `migrate status` must not list the migration as applied. Do **not** delete its folder from the repository. The fixed release must ship the same folder, or a corrected migration with a new timestamp.
5. Roll back the backend (R2), then lift the write freeze.

### R4. Frontend

**Kubernetes. Time: 2-5 min.**

```bash
kubectl rollout undo deployment/frontend -n carbonledger          # or --to-revision=<N> from R0
kubectl rollout status deployment/frontend -n carbonledger
```

**Docker Compose. Time: 3-5 min.**

```bash
export FRONTEND_IMAGE=<previous-frontend-image@sha256:digest>
docker pull "$FRONTEND_IMAGE"
$COMPOSE up -d --no-deps --force-recreate frontend
```

If you rolled back contract IDs in R1c, rebuild or redeploy the frontend with the restored `NEXT_PUBLIC_*` contract values. Next.js inlines public environment variables at build time, so restarting the container is not enough.

### R5. Verify and close (10-15 min observation)

```bash
$COMPOSE ps                                   # or: kubectl get pods -n carbonledger
curl --fail --silent --show-error https://api.carbonledger.com/health
curl --fail --silent --show-error https://api.carbonledger.com/health/ready
curl --fail --silent --show-error https://carbonledger.com
$COMPOSE logs --since=10m backend frontend | grep -Ei 'error|fatal|exception' || true
./scripts/run-smoke-tests.sh
```

Watch for 15 minutes: error rate, latency, contract call failures, and oracle freshness. Then notify stakeholders, keep the failed release's artifacts, and open a follow-up incident with the root cause and a redeployment plan. Record which R-steps you ran and how long each took in the ticket. That data keeps the estimates above accurate.

### Staging rollback drill

Run this drill on staging for every release that has a migration or a contract upgrade, and at least once a quarter otherwise. Use `COMPOSE="docker compose -f docker-compose.yml -f docker-compose.staging.yml"`, `NETWORK=testnet` and the `STAGING_*_CONTRACT_ID` values.

1. Deploy the candidate release to staging with `scripts/deploy.sh`.
2. Run R0-R5 for each component the release changes, timing each step.
3. Re-deploy the candidate and run `prisma migrate deploy` to confirm the migration applies again after `--rolled-back`.
4. Record the result below and in the deployment ticket. Update the estimates table if measured times are outside the stated range.

| Date (UTC) | Release | Components rolled back | Measured times | Operator | Result |
| --- | --- | --- | --- | --- | --- |
| *not yet recorded* | | | | | |

## Disaster Recovery

**Estimated time:** 45-120 minutes  
**Use for:** host loss, persistent database corruption, unrecoverable storage loss, or a regional outage.

Recovery targets must be set by the platform owner. Before an incident, document the approved **RPO** (maximum data loss) and **RTO** (maximum recovery time), backup location, DNS owner, secret-store owner, and the exact production contract IDs. Stellar contract state is not recreated from a database backup; use the public ledger and the approved contract IDs as the source of truth for on-chain state.

### 1. Declare the incident

1. Assign an incident commander and recovery operator.
2. Freeze deployments and write down the incident start time in UTC.
3. Confirm whether the original host is still writable. Do not start two writers against the same database.
4. Preserve logs, metrics, backup metadata, and the last successful deployment record.

### 2. Provision a clean recovery host

Install the approved OS, Docker Compose v2, TLS certificates, DNS access, and monitoring agent. Clone the exact last known-good release rather than `main`:

```bash
git clone https://github.com/Carbon-Ledger-stellar/carbonledger.git
cd carbonledger
git checkout <last-known-good-release>
```

Install the production environment from the secret store. Confirm database, Redis, Stellar RPC, frontend URL, and every contract ID before starting services.

### 3. Restore persistent data

Restore PostgreSQL to a new recovery database or volume using the backup provider's verified restore procedure. Validate backup checksum and timestamp first. Do not overwrite the source database until the recovery has been accepted.

Example for a plain SQL backup:

```bash
createdb -h <db-host> -U <db-admin> carbonledger_recovery
psql -v ON_ERROR_STOP=1 -h <db-host> -U <db-admin> \
  -d carbonledger_recovery < <verified-backup.sql
```

For managed PostgreSQL, use the provider's point-in-time restore and record the selected recovery timestamp. Restore Redis only if the application owner confirms that its cache or queue contents are required; otherwise start an empty Redis instance and allow caches to refill.

### 4. Start and verify the recovered stack

Point `DATABASE_URL` at the recovered database, then:

```bash
export COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml"
$COMPOSE up -d
$COMPOSE ps
$COMPOSE exec backend npx prisma migrate deploy
curl --fail --silent --show-error http://localhost:3001/health
curl --fail --silent --show-error http://localhost:3001/health/ready
```

Verify database connectivity, read-only API requests, frontend-to-backend connectivity, oracle service startup, contract IDs, and Grafana ingestion. Reconcile a sample of recent off-chain records against the Stellar ledger before restoring write traffic.

### 5. Restore traffic and observe

1. Switch DNS or load-balancer traffic to the recovered host only after all health gates pass.
2. Keep the original host isolated until the incident commander approves decommissioning.
3. Monitor errors, latency, database connections, Redis, oracle freshness, disk, and logs for at least 30 minutes.
4. Record the actual RPO, RTO, restored backup, release, image digests, and any records that require reconciliation.
5. Schedule a recovery review and update this runbook with any changed commands or ownership details.

## Stale Stellar Sequence Number (`tx_bad_seq`)

Every Stellar account has a sequence number. A transaction is valid only if its sequence is exactly the account's current sequence + 1. If anything else uses the account's next sequence first, the transaction is rejected with `txBAD_SEQ`. A transaction can also expire before it is included; its 30-second time bound (`set_timeout(30)`) then gives `txTOO_LATE`. Both failures are covered here, because the resolution is the same: **rebuild, never resubmit**.

### Symptoms

- Oracle logs show `Transaction failed: <base64 XDR>` (from `build_and_submit` in `oracle/satellite_monitor.py`, and the equivalent path in `oracle/liveness.py`). Decoded, the result code is `tx_bad_seq` or `tx_too_late`.
- The backend `sendTransaction` call (`backend/src/blockchain/blockchain.service.ts`) returns `status: "ERROR"` with the same result codes.
- Oracle updates or other contract writes stop landing, while health checks and read endpoints stay green.
- Failures cluster when several services submit at once (for example, after a restart or during a backlog), or when an operator ran a manual `stellar contract invoke` with a production key.

Decode the result to confirm before acting:

```bash
XDR='<error_result_xdr from the log>'
echo "$XDR" | stellar xdr decode --type TransactionResult --input single-base64 --output json-formatted
# Look for "tx_bad_seq" (stale sequence) or "tx_too_late" (expired time bounds)
```

### Root cause

The client read the account's sequence number, and something else used that sequence before the transaction landed. In this stack the common causes are:

1. **Concurrent signers on one account.** `oracle_verification`, `oracle_price` and `oracle_satellite`, plus their `*_standby` replicas, all sign with `ORACLE_SECRET_KEY`. Each one calls `load_account`, builds and submits on its own, so two submissions in the same ledger can claim the same sequence. A standby that becomes active while the primary is still submitting has the same effect.
2. **Manual use of a production key.** An operator ran `stellar contract invoke --source "$ORACLE_SECRET_KEY"` (or the admin key) while the services were running.
3. **Resubmitting a stored transaction.** A retry sent an old signed XDR rather than rebuilding it. That gives `tx_bad_seq` once the account has moved on, or `tx_too_late` after 30 s.
4. **Lagging RPC.** `load_account` read from an RPC/Horizon node that is behind the network, so it returned an old sequence.

### Resolution

1. **Identify the account.** Use the source account of the failing transaction, usually `ORACLE_PUBLIC_KEY` and sometimes `ADMIN_PUBLIC_KEY`. Set the environment's Horizon URL (`https://horizon.stellar.org` on mainnet, `https://horizon-testnet.stellar.org` on testnet/staging):

   ```bash
   export ACCOUNT=G...                  # source account of the failing transaction
   export HORIZON=https://horizon.stellar.org
   ```

2. **Stop the contention.** Leave exactly one submitter per account running. Stop the standbys and any manual scripts that use the same key:

   ```bash
   $COMPOSE stop oracle_verification_standby oracle_price_standby oracle_satellite_standby
   ```

3. **Fetch the current on-chain sequence** and the most recent transactions from the account:

   ```bash
   curl -s "$HORIZON/accounts/$ACCOUNT" | jq -r '.sequence'
   curl -s "$HORIZON/accounts/$ACCOUNT/transactions?order=desc&limit=10" \
     | jq -r '._embedded.records[] | [.created_at, .source_account_sequence, .successful, .hash] | @tsv'
   ```

4. **Check whether the intended operation already landed** by matching the hashes above against the oracle logs. If it did, **do not retry**: the update is already on-chain, and a retry would duplicate it.

5. **Check RPC lag** if the sequence the service used is behind the Horizon value. Compare the latest ledger from RPC with the one from Horizon:

   ```bash
   curl -s -X POST "$STELLAR_RPC_URL" -H 'Content-Type: application/json' \
     -d '{"jsonrpc":"2.0","id":1,"method":"getLatestLedger"}' | jq '.result.sequence'
   curl -s "$HORIZON/ledgers?order=desc&limit=1" | jq '._embedded.records[0].sequence'
   ```

   If RPC is more than a few ledgers behind, point `STELLAR_RPC_URL` at a healthy endpoint before continuing.

6. **Reset the client's sequence.** On-chain sequence numbers only move forward, so "resetting" means making the client re-read the current value. The services call `load_account` for every transaction, so restarting the single remaining submitter is enough:

   ```bash
   $COMPOSE restart oracle_satellite   # or the affected oracle service
   ```

   Any failed operation must be **rebuilt** through the service's normal path, or for a manual action with a fresh `stellar contract invoke`, which fetches the current sequence itself. Never resubmit a stored signed XDR.

7. **Invalidating in-flight transactions (rare, needs approval on mainnet).** If pre-signed transactions are queued somewhere and must not land, advance the sequence past them with a `BumpSequence` operation. Only do this after the incident owner and a second reviewer approve it:

   ```bash
   stellar tx new bump-sequence --source "$ACCOUNT_SECRET_FROM_SECRET_MANAGER" \
     --bump-to <current sequence + N> --network mainnet
   ```

8. **Verify and restore.** Watch for the next successful transaction from the account (`successful: true` in step 3), confirm the oracle logs show no further `tx_bad_seq`/`tx_too_late`, then start the standbys again (`$COMPOSE start ...`). Record the account, the failing and the successful transaction hashes, and the root cause in the incident ticket.

### Prevention

- **One active submitter per source account.** Standbys must not submit while the primary is healthy. If several services need to write at the same time, give each its own source account (separate keys, or channel accounts) instead of sharing `ORACLE_SECRET_KEY`.
- **Serialize submissions** within a service: build → sign → submit → wait for a final status before the next transaction from the same account.
- **Rebuild on retry.** On `tx_bad_seq` or `tx_too_late`, reload the account and rebuild the transaction, with bounded retries and backoff. Alert after repeated failures instead of retrying forever.
- **Keep time bounds short** (the current 30 s). A stale transaction then expires rather than landing late.
- **No manual use of service keys** while the services are running. Use a separate operator account for ad hoc invocations.
- **Monitor** the rate of `tx_bad_seq`/`tx_too_late` in oracle and backend logs, and RPC ledger lag against Horizon. Alert when either rises.

## Operator Sign-Off

Copy this checklist into the deployment or incident ticket:

```text
Environment:
Release commit:
Backend image digest:
Frontend image digest:
Operator:
Incident/deployment ticket:
Start time (UTC):
End time (UTC):
Database backup ID and timestamp:
Staging health evidence attached: [ ]
Staging screenshots attached: [ ]
Staging screen recording attached: [ ]
API and frontend checks passed: [ ]
Database migration status recorded: [ ]
Monitoring observation window completed: [ ]
Rollback or recovery plan confirmed: [ ]
Approved by:
```

## Related Documents

- [Zero-Downtime Deployment](deployment.md)
- [CarbonLedger Deployment Guide](DEPLOYMENT_GUIDE.md)
- [Deployment Checklist](DEPLOYMENT_CHECKLIST.md)
- [Staging Compose Overlay](../docker-compose.staging.yml)
- [Production Compose Overlay](../docker-compose.prod.yml)
- [Deployment Script](../scripts/deploy.sh)
- [Key Rotation Procedures](KEY_ROTATION_PROCEDURES.md)
