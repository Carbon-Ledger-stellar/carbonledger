#!/usr/bin/env bash
# End-to-end backup → restore test against the CURRENT database schema.
#
# Builds a scratch database from backend/prisma/schema.prisma, seeds sentinel
# rows, then runs the production scripts unchanged:
#   scripts/backup-db.sh          (pg_dump → "S3")
#   scripts/test-restore-monthly.sh → scripts/restore-db.sh  ("S3" → pg_restore)
# S3 is replaced by a local directory through a small `aws` shim on PATH, so the
# test needs no cloud credentials. Finally it compares the schema and per-table
# row counts of the source and restored databases.
#
# Used by .github/workflows/restore-test.yml (monthly + on schema changes) and
# runnable locally — see docs/BACKUP_RESTORE.md#restore-verification.
#
# Required env:
#   DATABASE_URL       Maintenance connection (e.g. .../postgres) for a role
#                      that can CREATE/DROP databases.
# Optional env:
#   RESTORE_DB_OWNER   Owner of the created databases (default: carbonledger)
#   SKIP_SCHEMA_PUSH   "true" if the source DB schema is applied by the caller
#   SOURCE_DB          Name of the scratch source DB (default: carbonledger_restore_ci_src)
#   REPORT_FILE        Where to write the JSON summary (default: ./restore-test-report.json)
#
# Exit codes: 0 = passed, 1 = failed.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
SOURCE_DB="${SOURCE_DB:-carbonledger_restore_ci_src}"
RESTORE_DB_OWNER="${RESTORE_DB_OWNER:-carbonledger}"
REPORT_FILE="${REPORT_FILE:-${PWD}/restore-test-report.json}"
WORK_DIR="$(mktemp -d)"
export FAKE_S3_ROOT="${WORK_DIR}/s3"
export BACKUP_S3_BUCKET="carbonledger-restore-ci"
export TEST_LOG_DIR="${WORK_DIR}/logs"
export RESTORE_DB_OWNER

: "${DATABASE_URL:?DATABASE_URL must point at a maintenance database}"

db_url() {
  # db_url NAME → DATABASE_URL with its database name replaced by NAME.
  local base="${DATABASE_URL%%\?*}" query=""
  [[ "${DATABASE_URL}" == *\?* ]] && query="?${DATABASE_URL#*\?}"
  echo "${base%/*}/$1${query}"
}

log() { echo "[ci-restore-test] $*"; }
fail() { echo "[ci-restore-test] FAIL: $*" >&2; exit 1; }

RESTORED_DB="${SOURCE_DB}_restored"

cleanup() {
  for db in "${SOURCE_DB}" "${RESTORED_DB}"; do
    psql "${DATABASE_URL}" -q -c "DROP DATABASE IF EXISTS \"${db}\" WITH (FORCE);" >/dev/null 2>&1 || true
  done
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

for bin in psql pg_dump pg_restore bc; do
  command -v "${bin}" >/dev/null || fail "${bin} is required"
done

# ── 1. aws CLI shim: maps s3://BUCKET/KEY to ${FAKE_S3_ROOT}/BUCKET/KEY ──────
mkdir -p "${WORK_DIR}/bin" "${FAKE_S3_ROOT}" "${TEST_LOG_DIR}"
cat > "${WORK_DIR}/bin/aws" <<'SHIM'
#!/usr/bin/env bash
set -euo pipefail
to_path() { echo "${FAKE_S3_ROOT}/${1#s3://}"; }
[[ "$1" == "s3" ]] || { echo "aws shim: only 's3' is supported" >&2; exit 2; }
case "$2" in
  cp)
    src="$3"; dst="$4"
    [[ "${src}" == s3://* ]] && src="$(to_path "${src}")"
    if [[ "${dst}" == s3://* ]]; then dst="$(to_path "${dst}")"; mkdir -p "$(dirname "${dst}")"; fi
    cp "${src}" "${dst}"
    ;;
  ls)
    root="$(to_path "$3")"
    bucket_root="${FAKE_S3_ROOT}/$(echo "${3#s3://}" | cut -d/ -f1)"
    [[ -d "${root}" ]] || exit 0
    n=0
    while IFS= read -r f; do
      n=$((n + 1))
      printf '%s %s %s\n' "$(date -u -r "${f}" '+%Y-%m-%d %H:%M:%S')" \
        "$(stat -c%s "${f}")" "${f#"${bucket_root}/"}"
    done < <(find "${root}" -type f | sort)
    if [[ " $* " == *" --summarize "* ]]; then
      printf '\nTotal Objects: %s\n   Total Size: 0\n' "${n}"
    fi
    ;;
  *) echo "aws shim: unsupported command s3 $2" >&2; exit 2 ;;
esac
SHIM
chmod +x "${WORK_DIR}/bin/aws"
export PATH="${WORK_DIR}/bin:${PATH}"

# ── 2. Build the source database from the current Prisma schema ────────────
log "Creating source database ${SOURCE_DB}"
psql "${DATABASE_URL}" -q -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS \"${SOURCE_DB}\" WITH (FORCE);" \
  -c "CREATE DATABASE \"${SOURCE_DB}\" WITH OWNER \"${RESTORE_DB_OWNER}\";"
SOURCE_URL="$(db_url "${SOURCE_DB}")"

if [[ "${SKIP_SCHEMA_PUSH:-false}" != "true" ]]; then
  log "Applying backend/prisma/schema.prisma with prisma db push"
  (cd "${REPO_ROOT}/backend" && DATABASE_URL="${SOURCE_URL}" npx prisma db push --skip-generate)
fi

log "Seeding sentinel rows"
psql "${SOURCE_URL}" -q -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO "User" (id, "publicKey", email, role)
VALUES ('restore-ci-user', 'GRESTORECI0000000000000000000000000000000000000000000000', 'restore-ci@example.invalid', 'admin');
INSERT INTO pause_events (id, contract, action, admin, reason, "txHash", "occurredAt", "updatedAt")
VALUES ('restore-ci-pause', 'credit', 'pause', 'GRESTORECI0000000000000000000000000000000000000000000000',
        'restore CI sentinel', 'restore-ci-tx', NOW(), NOW());
SQL

# ── 3. Run the production backup script against the source DB ──────────────
log "Running scripts/backup-db.sh"
sudo_mkdir() { mkdir -p "$1" 2>/dev/null || sudo mkdir -p "$1"; [[ -w "$1" ]] || sudo chown "$(id -u)" "$1"; }
sudo_mkdir /var/log/carbonledger
DATABASE_URL="${SOURCE_URL}" bash "${SCRIPT_DIR}/backup-db.sh"
BACKUP_KEY="$(find "${FAKE_S3_ROOT}/${BACKUP_S3_BUCKET}/daily" -name '*.dump' | head -1)"
[[ -n "${BACKUP_KEY}" ]] || fail "backup-db.sh did not upload a dump under daily/"

# ── 4. Run the production monthly restore test (which calls restore-db.sh) ──
log "Running scripts/test-restore-monthly.sh"
# The monthly test drops its scratch DB on exit, so a second restore below
# (straight through restore-db.sh) gives us a database to compare against.
RESTORE_START=$(date +%s)
MONTHLY_STATUS=0
bash "${SCRIPT_DIR}/test-restore-monthly.sh" || MONTHLY_STATUS=$?
RESTORE_END=$(date +%s)
[[ ${MONTHLY_STATUS} -eq 0 ]] || fail "test-restore-monthly.sh exited with status ${MONTHLY_STATUS}"

log "Restoring into ${RESTORED_DB} for schema and row-count comparison"
bash "${SCRIPT_DIR}/restore-db.sh" \
  --backup-key "s3://${BACKUP_S3_BUCKET}/daily/$(basename "${BACKUP_KEY}")" \
  --target-db "${RESTORED_DB}" > "${WORK_DIR}/restore.log" 2>&1 \
  || { cat "${WORK_DIR}/restore.log"; fail "restore-db.sh failed"; }
RESTORED_URL="$(db_url "${RESTORED_DB}")"

# ── 5. Compare source and restored databases ────────────────────────────────
log "Comparing schemas"
pg_dump --schema-only --no-owner --no-privileges "${SOURCE_URL}" | grep -v '^--' | grep -v '^\\' > "${WORK_DIR}/src.sql"
pg_dump --schema-only --no-owner --no-privileges "${RESTORED_URL}" | grep -v '^--' | grep -v '^\\' > "${WORK_DIR}/dst.sql"
grep -q 'CREATE TABLE' "${WORK_DIR}/src.sql" || fail "source schema dump is empty"
diff -u "${WORK_DIR}/src.sql" "${WORK_DIR}/dst.sql" || fail "restored schema differs from source schema"

log "Comparing per-table row counts"
COUNT_SQL="SELECT format('SELECT %L || '' '' || count(*) FROM %I.%I;', table_name, table_schema, table_name)
           FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
           ORDER BY table_name"
row_counts() { psql "$1" -tA -v ON_ERROR_STOP=1 -c "${COUNT_SQL}" | psql "$1" -tA -v ON_ERROR_STOP=1; }
row_counts "${SOURCE_URL}" > "${WORK_DIR}/src.counts"
row_counts "${RESTORED_URL}" > "${WORK_DIR}/dst.counts"
diff -u "${WORK_DIR}/src.counts" "${WORK_DIR}/dst.counts" || fail "row counts differ after restore"
TABLE_COUNT=$(wc -l < "${WORK_DIR}/src.counts")
[[ ${TABLE_COUNT} -gt 0 ]] || fail "no tables found to compare"

SENTINELS=$(psql "${RESTORED_URL}" -tA -c \
  "SELECT (SELECT count(*) FROM \"User\" WHERE id = 'restore-ci-user') + (SELECT count(*) FROM pause_events WHERE id = 'restore-ci-pause');")
[[ "${SENTINELS}" == "2" ]] || fail "sentinel rows missing after restore (found ${SENTINELS}/2)"

cat > "${REPORT_FILE}" <<EOF
{
  "tested_at": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "schema_source": "backend/prisma/schema.prisma",
  "git_commit": "$(git -C "${REPO_ROOT}" rev-parse --short HEAD 2>/dev/null || echo unknown)",
  "postgres_server_version": "$(psql "${DATABASE_URL}" -tA -c 'SHOW server_version;')",
  "tables_compared": ${TABLE_COUNT},
  "schema_match": true,
  "row_counts_match": true,
  "sentinel_rows_restored": true,
  "monthly_test_exit_code": ${MONTHLY_STATUS},
  "monthly_test_seconds": $((RESTORE_END - RESTORE_START)),
  "status": "PASSED"
}
EOF
cat "${REPORT_FILE}"
log "PASSED: ${TABLE_COUNT} tables restored with matching schema and row counts"
