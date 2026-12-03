# RDS Cross-Region Failover Runbook (#1816)

## Architecture

- **Primary Region (`var.aws_region`, default `us-east-1`):** `aws_db_instance.postgres` (`infra/main/database.tf`).
- **Secondary DR Region (`var.dr_region`, default `us-west-2`):** Cross-region read replica `aws_db_instance.postgres_replica` (`infra/main/database-dr.tf`).
- **Automated DNS Failover:** Route 53 health check `aws_route53_health_check.db_primary` monitors `/health/ready` every 30s (`failure_threshold = 3`) and shifts `var.db_failover_domain` from `PRIMARY` to `SECONDARY` automatically when unhealthy.

## Targets

- **Database Failover RTO Target:** < 15 minutes (900s), within the overall platform DR RTO of < 1 hour (`docs/disaster-recovery-plan.md`).
- **RPO Target:** < 5 minutes (asynchronous RDS cross-region replication lag).

## Failover Procedure

1. **Verify primary outage and replica health:**
   ```bash
   ./scripts/test-rds-failover.sh --dry-run
   ```
2. **Promote the DR read replica to standalone primary:**
   ```bash
   START_TS=$(date +%s)
   aws rds promote-read-replica \
     --region "${DR_REGION:-us-west-2}" \
     --db-instance-identifier "${REPLICA_ID:-carbonledger-production-postgres-replica}"
   aws rds wait db-instance-available \
     --region "${DR_REGION:-us-west-2}" \
     --db-instance-identifier "${REPLICA_ID:-carbonledger-production-postgres-replica}"
   echo "Promotion RTO: $(( $(date +%s) - START_TS ))s"
   ```
3. **Confirm Route 53 DNS failover & application readiness:**
   - Route 53 switches `var.db_failover_domain` to the `SECONDARY` record once 3 consecutive `/health/ready` probes fail (~90s).
   - Verify `curl -f https://carbonledger.com/health/ready` returns `{"status":"ok","checks":{"db":"ok"}}`.
4. **Re-establish replication after recovery:**
   - Re-provision a new read replica from the promoted instance back to the recovered region via Terraform (`terraform apply`).

## Testing & RTO Measurement

Run `./scripts/test-rds-failover.sh` during scheduled DR drills to check replica status, replication lag, Route 53 health check state, and verify promotion completes within the 900s RTO budget.
