# Database Backup & Restore Guide

## Overview

This document describes the automated PostgreSQL backup and restore infrastructure for CarbonLedger.

### Key Features

- **Automated Daily Backups**: Runs at 02:00 UTC every day
- **Hourly Pause Events Backups**: Dedicated hourly backup of the `pause_events` audit table
- **Encrypted Storage**: Backups stored in AWS S3 with AES-256 encryption
- **30-Day Retention**: Automatic cleanup after 30 days via S3 lifecycle policy
- **1-Year Pause Events Retention**: `pause_events` backups retained for 365 days
- **Monthly Restore Tests**: Validates backup integrity on the 1st of each month at 03:00 UTC
- **Metrics Tracking**: Monitors backup size, duration, and restore time
- **SLA Monitoring**: Restore time must complete in under 30 minutes
- **Alerting**: Slack/Discord webhook notifications on backup or restore failures

---

## Automated Scheduling (CronJobs)

The backup and restore-test jobs are scheduled automatically. Two deployment options are supported; use whichever matches the environment.

### Option A: Kubernetes CronJobs

| CronJob | Schedule | Purpose |
|---------|----------|---------|
| `carbonledger-db-backup` | `0 2 * * *` (daily, 02:00 UTC) | Full-database `pg_dump` to object storage |
| `carbonledger-pause-events-backup` | `0 * * * *` (hourly) | `pause_events` table dump to object storage |
| `carbonledger-restore-test` | `0 3 1 * *` (monthly, 1st at 03:00 UTC) | Restore test against the latest backup |

Each CronJob runs the corresponding script from `scripts/` (see [Components](#components)) and inherits the same environment variables (`DATABASE_URL`, `BACKUP_S3_BUCKET`, optional `ADMIN_ALERT_WEBHOOK`).

### Option B: systemd Timers

On hosts without Kubernetes, the same schedules are provided by systemd timers:

- `carbonledger-db-backup.timer` — daily at 02:00 UTC
- `carbonledger-pause-events-backup.timer` — hourly at minute 0
- `carbonledger-restore-test.timer` — monthly on the 1st at 03:00 UTC

### Retention (30 days)

Full-database backups are written by `scripts/backup-db.sh` to `s3://{BACKUP_S3_BUCKET}/daily/{TIMESTAMP}.dump` and retained for **30 days**. The rule in `infra/main/storage.tf` has **no prefix filter**, so it applies to every object in the bucket (see [Known gaps](#known-gaps-not-yet-corrected)):

```terraform
rule {
  id     = "expire-after-30-days"
  status = "Enabled"

  expiration {
    days = 30
  }

  noncurrent_version_expiration {
    noncurrent_days = 30
  }
}
```

### Monthly Restore Test

The restore test runs on the 1st of each month at 03:00 UTC. It downloads the latest full-database backup, restores it into a scratch database, and asserts:

- `pg_restore --list` succeeds (backup is not corrupt)
- `restore-db.sh` exits successfully (a failed restore fails the test)
- Every required table is present: `"CarbonProject"`, `"CreditBatch"`, `"RetirementRecord"`, `"MarketListing"`, `"User"`, `"AuditLog"`, `pause_events`
- Restore completes within the 30-minute SLA

A separate CI job runs the same scripts end to end against the current schema; see [Restore Verification](#restore-verification).

A JSON report is written to `/tmp/restore-test-report-TIMESTAMP.json` and a webhook notification is sent on completion or failure.

---

## Pause Events Backup Strategy

The `pause_events` table is the immutable audit trail for all pause/unpause actions. To guarantee this audit trail is never lost, it has a dedicated backup strategy that is independent of the full-database backup.

### Requirements

| Requirement | Value |
|-------------|-------|
| Backup frequency | **Hourly** (top of every hour, `0 * * * *`) |
| Retention | **1 year (365 days)** |
| Scope | `pause_events` table only |
| Format | `pg_dump --format=custom --table=pause_events` |
| Storage | `s3://{BACKUP_S3_BUCKET}/pause-events/YYYY/MM/DD/pause_events-HH.dump` |
| Encryption | AES-256 server-side encryption |

### Why a separate strategy?

- The full-database backup runs daily and is retained for only 30 days, which is insufficient for audit requirements.
- Hourly granularity limits the maximum data-loss window for pause audit records to one hour.
- A table-scoped dump is small and cheap to store for a full year.

### Backup Script: `scripts/backup-pause-events.sh`

**Runs**: Hourly at minute 0 via systemd timer (`carbonledger-pause-events-backup.timer`)

- `DATABASE_URL`: PostgreSQL connection string
- `BACKUP_S3_BUCKET`: S3 bucket name for backups

**Optional Environment Variables**:
- `ADMIN_ALERT_WEBHOOK`: Slack/Discord webhook for notifications

**Process**:
1. Dumps only the `pause_events` table using `pg_dump --format=custom --table=pause_events`
2. Uploads to S3 under the `pause-events/` prefix with `STANDARD_IA` storage class
3. Records metrics (row count, size, dump time, upload time) in `backup_metrics`
4. Alerts on failure

**Retention**:
- A dedicated S3 lifecycle rule (`expire-pause-events-after-365-days`) expires objects under the `pause-events/` prefix after **365 days**.
- This rule is scoped to the `pause-events/` prefix so it does not affect the 30-day retention of full-database backups.

```terraform
rule {
  id     = "expire-pause-events-after-365-days"
  status = "Enabled"

  filter {
    prefix = "pause-events/"
  }

  expiration {
    days = 365
  }

  noncurrent_version_expiration {
    noncurrent_days = 365
  }
}
```

### Restoring Pause History

> **Note:** a dedicated `pause_events`-only restore script has not been written
> yet. Pause history is restored as part of a full database restore with
> `scripts/restore-db.sh`, which takes the flags shown below. Restore into a
> scratch database and copy the `pause_events` rows across if you only need
> pause history.

> **Not yet implemented:** `scripts/restore-pause-events.sh` and `scripts/test-restore-pause-events-monthly.sh` are not in the repository, and the 365-day retention rule is not in Terraform. See [Known gaps](#known-gaps-not-yet-corrected). Until they exist, restore pause history from a full `daily/` backup with `pg_restore --data-only --table=pause_events`.

```bash
# Restore the most recent full backup into the live database
./scripts/restore-db.sh

# Restore a specific backup into a scratch database
./scripts/restore-db.sh \
  --backup-key "s3://${BACKUP_S3_BUCKET}/daily/2026-08-29T02:00:00Z.dump" \
  --target-db pause_events_restore

# Verify a backup without restoring
./scripts/restore-db.sh \
  --backup-key "s3://${BACKUP_S3_BUCKET}/daily/2026-08-29T02:00:00Z.dump" \
  --verify-only
```

**Restore process**:
1. Downloads the selected `pause_events` dump from S3
2. Verifies integrity with `pg_restore --list`
3. Restores into the target database (or the live database with `--data-only --table=pause_events`)
4. Validates the restored row count against the recorded `backup_metrics` row count
5. Records restore metrics and alerts on failure

### Tested Restoration Process

Pause history is covered by the full-database restore test. A pause-events-specific test (asserting the checks below against the hourly `pause_events` backups) has not been written yet:

- **Monthly restore test**: `scripts/test-restore-monthly.sh` runs on the 1st of each month at 03:00 UTC and restores the latest full backup into a temporary database.
- The planned pause-events test would restore the latest hourly `pause_events` backup and assert:
  - `pg_restore --list` succeeds (backup is not corrupt)
  - The restored `pause_events` row count matches the count recorded at backup time
  - The most recent `pause_events` row timestamp is within the expected hourly window
- A JSON report is written to `/tmp/pause-events-restore-test-report-TIMESTAMP.json` and a webhook notification is sent.

**Exit Codes**:
- `0`: Test passed
- `1`: Test failed (critical error)
- `2`: Test passed with warnings (e.g. row-count drift)

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                     CarbonLedger Database                           │
│                     (PostgreSQL 16 on AWS RDS)                      │
└──────────────────────────┬──────────────────────────────────────────┘
                           │
                ┌──────────┴──────────┐
                │                     │
         [Daily Backup]         [Manual Restore]
         (02:00 UTC)                    │
                │                       │
         ┌──────▼────────────┐     ┌────▼────────────────┐
         │  pg_dump custom   │     │ Restore from S3     │
         │  format (binary)  │     │ or latest backup    │
         └──────┬────────────┘     └──────────────────────┘
                │
         ┌──────▼────────────────────┐
         │ AWS S3 Backup Bucket      │
         │ - AES-256 Encryption      │
         │ - Versioning Enabled      │
         │ - 30-day lifecycle        │
         │ - STANDARD_IA tier        │
         └──────┬────────────────────┘
                │
         ┌──────▼──────────────────────┐
         │ Monthly Restore Test        │
         │ (1st of month, 03:00 UTC)   │
         │ - Validates backup          │
         │ - Tests restore time < 30m  │
         │ - Verifies data integrity   │
         └─────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│              Pause Events Audit Backup (Hourly)                     │
│                                                                     │
│  [Hourly Backup]  (0 * * * *, every hour)                           │
│         │                                                           │
│  ┌──────▼──────────────────────────┐                                │
│  │ pg_dump --table=pause_events    │                                │
│  │ custom format (binary)          │                                │
│  └──────┬──────────────────────────┘                                │
│         │                                                           │
│  ┌──────▼──────────────────────────┐                                │
│  │ S3 prefix: pause-events/        │                                │
│  │ - AES-256 Encryption            │                                │
│  │ - 365-day lifecycle retention   │                                │
│  └──────┬──────────────────────────┘                                │
│         │                                                           │
│  ┌──────▼──────────────────────────┐                                │
│  │ Monthly Pause Restore Test      │                                │
│  │ (1st of month, 03:00 UTC)       │                                │
│  │ - Verifies row count + recency  │                                │
│  └─────────────────────────────────┘                                │
└─────────────────────────────────────────────────────────────────────┘
```

---

## Components

### 1. Backup Script: `scripts/backup-db.sh`

**Runs**: Daily at 02:00 UTC via systemd timer

**Environment Variables Required**:
- `DATABASE_URL`: PostgreSQL connection string
- `BACKUP_S3_BUCKET`: S3 bucket name for backups

**Optional Environment Variables**:
- `ADMIN_ALERT_WEBHOOK`: Slack/Discord webhook for notifications

**Process**:
1. Dumps database using `pg_dump --format=custom` (binary format)
2. Uploads to `s3://{BACKUP_S3_BUCKET}/daily/{TIMESTAMP}.dump` with `STANDARD_IA` storage class
3. Tracks metrics: backup size, dump time, upload time
4. Logs metrics to JSON file for monitoring
5. Alerts on failure

**Output**:
- Metrics logged to: `/var/log/carbonledger/backup-metrics.json`
- Logs to: `/var/log/carbonledger/backup.log`

### 2. Restore Script: `scripts/restore-db.sh`

> **Warning:** the default `--target-db` is `carbonledger`, the production database name, and the script **drops and recreates** the target. For anything except a declared full recovery, always pass `--target-db` with a scratch name.

**Environment Variables**:
- `DATABASE_URL` (required): a maintenance connection, e.g. `postgresql://user:pass@host:5432/postgres?sslmode=require`. It must not point at the target database, which is dropped. Credentials, port and query string are reused for the target database.
- `BACKUP_S3_BUCKET` (required)
- `RESTORE_DB_OWNER` (optional, default `carbonledger`): role that owns the recreated database
- `RESTORE_WEBHOOK` (optional): Slack/Discord webhook for failure alerts

**Usage**:
```bash
# Restore the latest daily/ backup into a scratch database
./scripts/restore-db.sh --target-db carbonledger_restore_check

# Restore a specific backup into a named database
./scripts/restore-db.sh --backup-key s3://bucket/daily/2026-12-18T02:00:00Z.dump --target-db staging_db

# Verify a backup without restoring
./scripts/restore-db.sh --backup-key s3://bucket/daily/2026-12-18T02:00:00Z.dump --verify-only
```

**Steps performed**:
1. Finds the newest `*.dump` under `s3://{BACKUP_S3_BUCKET}/daily/` (or uses `--backup-key`)
2. Downloads it and verifies integrity with `pg_restore --list`
3. Drops and recreates the target database, owned by `RESTORE_DB_OWNER`
4. Restores with `pg_restore --dbname <target URL>`
5. Checks connectivity and reports database size
6. Fails if the restore takes longer than the 30-minute SLA

**Restore Time Targets**:
- Download time: Typically < 5 minutes (depends on backup size)
- Restore time: Target < 30 minutes (SLA)
- Verification time: Typically < 2 minutes
- **Total restore time SLA: < 30 minutes**

**After a production recovery**, run `npx prisma migrate status` from `backend/` against the restored database before reopening traffic. It confirms that the restored `_prisma_migrations` history matches the deployed release.

### 3. Monthly Restore Test: `scripts/test-restore-monthly.sh`

**Runs**: 1st of each month at 03:00 UTC via systemd timer

**Process**:
1. Finds latest backup under `s3://{BACKUP_S3_BUCKET}/daily/`
2. Creates temporary database `carbonledger_restore_test_<timestamp>`
3. Runs `restore-db.sh` from the same directory (override with `RESTORE_SCRIPT`) and fails if it exits non-zero
4. Validates restore time against 30-minute SLA
5. Verifies every required table exists and logs its row count; a missing table fails the test
6. Generates JSON report
7. Sends webhook notification (`RESTORE_TEST_WEBHOOK`)
8. Cleans up temporary database

**Report Location**: `/tmp/restore-test-report-TIMESTAMP.json`
**Log Location**: `/var/log/carbonledger/` (override with `TEST_LOG_DIR`; falls back to `/tmp` if not writable)

**Exit Codes**:
- `0`: Test passed, restore time within SLA
- `1`: Test failed (critical error)
- `2`: Test passed but restore time exceeded SLA (warning)

---

## Restore Verification

### How to run the restore test

`scripts/ci-restore-test.sh` exercises the production scripts unchanged, against a database built from the current `backend/prisma/schema.prisma`:

1. Creates a scratch source database and applies the schema with `prisma db push`
2. Seeds sentinel rows in `"User"` and `pause_events`
3. Runs `scripts/backup-db.sh` (S3 is replaced by a local directory through an `aws` shim)
4. Runs `scripts/test-restore-monthly.sh`, which calls `scripts/restore-db.sh`
5. Restores again into a named database and compares it with the source: `pg_dump --schema-only` must be identical, every table's row count must match, and the sentinel rows must be present

```bash
# Needs psql/pg_dump/pg_restore 16, bc, and `npm ci` in backend/
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres \
RESTORE_DB_OWNER=carbonledger \
  scripts/ci-restore-test.sh
```

**Automated schedule**: `.github/workflows/restore-test.yml` runs it on the 1st of each month at 04:00 UTC, on every pull request that touches the Prisma schema, migrations or backup/restore scripts, and on demand (`workflow_dispatch`). The JSON report is uploaded as the `restore-test-report` artifact and kept for 90 days. The run is listed in [DR_TESTING_SCHEDULE.md](DR_TESTING_SCHEDULE.md#automated-restore-test-monthly).

### Test results

| Date (UTC) | Commit | Schema source | PostgreSQL | Result |
|---|---|---|---|---|
| 2026-12-18 | `a62b559` + fixes in this change | `backend/prisma/schema.prisma` (41 tables) | 16.16 | **Passed.** Backup with `backup-db.sh`, restore with `test-restore-monthly.sh` / `restore-db.sh`. Schema dump identical, row counts identical for all 41 tables, sentinel rows restored, restore time 1 s. |

Record each manual or production restore test in this table. Scheduled CI runs keep their reports as workflow artifacts.

**Scope of the 2026-12-18 test:** the schema came from the current `schema.prisma`, not from a copy of the production database (production data is not available to CI). A production-scale restore, which is what tests the 30-minute SLA, remains part of the Q3 "Data Integrity & PITR" exercise in [DR_TESTING_SCHEDULE.md](DR_TESTING_SCHEDULE.md).

### Deviations found and corrected (2026-12-18)

| Documented / scripted behaviour | Actual problem | Correction |
|---|---|---|
| This guide, from "Components" onward | The file had been truncated to a `/* … truncated … */` placeholder, so the restore procedure was missing | Restored from git history (`2683e99`) and corrected below |
| Lifecycle rule scoped to `backups/` | Backups are written to `daily/`; the real rule has no prefix | Retention section now matches `backup-db.sh` and `infra/main/storage.tf` |
| `restore-db.sh` connects with `--host <parsed host> --username carbonledger` | The port, password and `?sslmode=` from `DATABASE_URL` were dropped, so restores to non-default ports or TLS-only RDS failed or hit the wrong server | `pg_restore --dbname <full target URL>`; query string preserved |
| `restore-db.sh` creates the DB `WITH OWNER carbonledger` | This failed where that role does not exist | Configurable with `RESTORE_DB_OWNER` (default unchanged) |
| Monthly test checks `migrations`, `carbon_credits`, `marketplace_listings`, `users` | None of these tables exist in the schema, and missing tables were skipped silently, so the check always passed | Now checks the real Prisma table names; a missing table fails the test |
| Monthly test calls `restore-db.sh … \|\| true` | A failed restore was hidden | The exit status is checked; a failure fails the test |
| Monthly test hard-codes `/opt/carbonledger/scripts/restore-db.sh` and `/var/log/carbonledger` | The test could not run outside that layout | Resolved relative to the script; log dir is configurable with a `/tmp` fallback |

### Known gaps (not yet corrected)

These were found during the same review. They need infrastructure or code changes beyond this document:

- **Pause-events retention:** `infra/main/storage.tf` has no `pause-events/` rule, and the bucket-wide 30-day rule also expires `pause-events/` objects. The 365-day retention described above is **not enforced** yet.
- **Pause-events restore tooling:** `scripts/restore-pause-events.sh`, `scripts/test-restore-pause-events-monthly.sh` and the `carbonledger-pause-events-backup` systemd units referenced above are not in the repository. No Kubernetes CronJob manifests exist either. Only the systemd units in `scripts/systemd/` are provided.
- **`backup_metrics` table:** migration `20260829000001_add_backup_metrics` exists, but there is no model in `schema.prisma`. Restore-metric inserts are best-effort (`|| true`) and are skipped on databases built from the schema.
- **Migration replay:** `prisma migrate deploy` on an empty database stops at `20260828000000_add_performance_indexes` (`CREATE INDEX CONCURRENTLY cannot run inside a transaction block`). This does not affect restores, because `pg_dump` captures the built schema. It does affect rebuilding a database from migrations, which is why the CI test uses `prisma db push`.

---

## Systemd Configuration

### Backup Timer

**File**: `scripts/systemd/carbonledger-backup.service`
- Executes: `/opt/carbonledger/scripts/backup-db.sh`
- User: `carbonledger`
- Environment: Loads from `/opt/carbonledger/.env`
- Output: Appended to `/var/log/carbonledger/backup.log`

**File**: `scripts/systemd/carbonledger-backup.timer`
- Schedule: `*-*-* 02:00:00 UTC` (daily at 02:00 UTC)
- Persistent: Yes (will catch up if system reboots)

**Installation**:
```bash
sudo cp scripts/systemd/carbonledger-backup.* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable carbonledger-backup.timer
sudo systemctl start carbonledger-backup.timer
```

**Verification**:
```bash
# Check timer status
sudo systemctl status carbonledger-backup.timer

# List scheduled runs
sudo systemctl list-timers carbonledger-backup.timer

# View recent logs
sudo journalctl -u carbonledger-backup.service -n 50 -f
```

### Restore Test Timer

**File**: `scripts/systemd/carbonledger-restore-test.service`
- Executes: `/opt/carbonledger/scripts/test-restore-monthly.sh`
- Timeout: 60 minutes (allows for large restore operations)

**File**: `scripts/systemd/carbonledger-restore-test.timer`
- Schedule: `*-*-01 03:00:00 UTC` (1st of month at 03:00 UTC)
- Persistent: Yes

**Installation**:
```bash
sudo cp scripts/systemd/carbonledger-restore-test.* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable carbonledger-restore-test.timer
sudo systemctl start carbonledger-restore-test.timer
```

---

## AWS Infrastructure (Terraform)

### S3 Backup Bucket Configuration

**Location**: `infra/main/storage.tf`

**Features**:
- **Name**: `{project}-db-backups-{workspace}` (e.g., `carbonledger-db-backups-production`)
- **Encryption**: AES-256 server-side encryption
- **Versioning**: Enabled (keeps previous versions for 30 days)
- **Lifecycle Policy**: a single bucket-wide rule, `expire-after-30-days`, which expires current objects and noncurrent versions after 30 days (see [Retention](#retention-30-days) and [Known gaps](#known-gaps-not-yet-corrected))
- **Access Control**: All public access blocked
- **Storage Class**: `STANDARD_IA` (infrequent access for cost optimization)

**IAM Policy**:
- App EC2 role has permissions to:
  - `s3:GetObject` (download backups)
  - `s3:PutObject` (upload backups)
  - `s3:DeleteObject` (for cleanup)
  - `s3:ListBucket` (find backups)

---

## Database Schema

### backup_metrics Table

Tracks backup and restore operations for monitoring and auditing. It is created by migration `backend/prisma/migrations/20260829000001_add_backup_metrics/migration.sql`. There is no Prisma model (see [Known gaps](#known-gaps-not-yet-corrected)).

**Columns**:
| Column | Type | Description |
|--------|------|-------------|
| `id` | SERIAL | Primary key |
| `backup_key` | TEXT | S3 path to backup (unique) |
| `backup_size_bytes` | BIGINT | Size in bytes |
| `dump_time_seconds` | INTEGER | Time to dump database |
| `upload_time_seconds` | INTEGER | Time to upload to S3 |
| `download_time_seconds` | INTEGER | Time to download from S3 |
| `restore_time_seconds` | INTEGER | Time to restore backup |
| `verify_time_seconds` | INTEGER | Time to verify restored DB |
| `restored_at` | TIMESTAMP | When backup was restored (NULL if not restored) |
| `created_at` | TIMESTAMP | When row was created (backup time) |
| `updated_at` | TIMESTAMP | When row was last updated |

---

## Monitoring & Alerting

### Backup Metrics

Metrics are logged to `/var/log/carbonledger/backup-metrics.json` in newline-delimited JSON format.

### Alerts

- **Backup failure**: `backup-db.sh` posts to `ADMIN_ALERT_WEBHOOK`.
- **Restore failure**: `restore-db.sh` posts to `RESTORE_WEBHOOK`.
- **Monthly restore test**: `test-restore-monthly.sh` posts success, warning or failure to `RESTORE_TEST_WEBHOOK`.
- **CI restore test failure**: the `Backup Restore Test` workflow fails and notifies through normal GitHub Actions notifications.
