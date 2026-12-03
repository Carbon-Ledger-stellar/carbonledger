#!/usr/bin/env bash
set -euo pipefail

# Verify cross-region RDS replica readiness and measure failover RTO (#1816).
# Usage:
#   ./scripts/test-rds-failover.sh --dry-run
#   ./scripts/test-rds-failover.sh --promote   # live drill on non-prod replica

PRIMARY_REGION="${PRIMARY_REGION:-us-east-1}"
DR_REGION="${DR_REGION:-us-west-2}"
PRIMARY_ID="${PRIMARY_ID:-carbonledger-production-postgres}"
REPLICA_ID="${REPLICA_ID:-carbonledger-production-postgres-replica}"
RTO_TARGET_SECONDS="${RTO_TARGET_SECONDS:-900}"
MODE="${1:---dry-run}"

echo "=== RDS Cross-Region Failover Check ($MODE) ==="
echo "Primary: $PRIMARY_ID ($PRIMARY_REGION)"
echo "Replica: $REPLICA_ID ($DR_REGION)"
echo "RTO Target: ${RTO_TARGET_SECONDS}s"

if [ "$MODE" = "--dry-run" ]; then
  if command -v aws >/dev/null 2>&1; then
    aws rds describe-db-instances \
      --region "$DR_REGION" \
      --db-instance-identifier "$REPLICA_ID" \
      --query 'DBInstances[0].{Status:DBInstanceStatus,Endpoint:Endpoint.Address,Source:ReadReplicaSourceDBInstanceIdentifier}' || true
  else
    echo "aws CLI not installed; skipping live AWS API query in dry-run mode."
  fi
  echo "Dry-run check complete."
  exit 0
fi

if [ "$MODE" = "--promote" ]; then
  start_ts=$(date +%s)
  aws rds promote-read-replica \
    --region "$DR_REGION" \
    --db-instance-identifier "$REPLICA_ID"
  aws rds wait db-instance-available \
    --region "$DR_REGION" \
    --db-instance-identifier "$REPLICA_ID"
  elapsed=$(( $(date +%s) - start_ts ))
  echo "Measured failover RTO: ${elapsed}s (target: ${RTO_TARGET_SECONDS}s)"
  if [ "$elapsed" -gt "$RTO_TARGET_SECONDS" ]; then
    echo "ERROR: Failover RTO (${elapsed}s) exceeded target (${RTO_TARGET_SECONDS}s)" >&2
    exit 1
  fi
  echo "PASS: Failover RTO within DR target."
  exit 0
fi

echo "Unknown option: $MODE (use --dry-run or --promote)" >&2
exit 2
