# DR Test Results — [Quarter YYYY]: [Test Name]

> Copy this file to `docs/dr-test-results/YYYY-QN-<test-name>.md`, fill it in within 48 hours of the test, and add a row to the [Results Log](../DR_TESTING_SCHEDULE.md#results-log).
> Targets come from [DISASTER_RECOVERY_PLAN.md §2](../DISASTER_RECOVERY_PLAN.md#2-recovery-time-objective-rto--recovery-point-objective-rpo). Pass/fail rules come from [DR_TESTING_SCHEDULE.md](../DR_TESTING_SCHEDULE.md#test-scope-and-passfail-criteria).

## Summary

| Field | Value |
|-------|-------|
| Test type | Database Failover / Full System Failover / Data Integrity & PITR / Full Production Simulation |
| Date & window (UTC) | |
| Environment | Staging / production clone / other: |
| Coordinator | |
| Participants | |
| **Overall result** | **PASS / FAIL** |

## Scope

- **In scope:**
- **Out of scope:**
- **Deviations from the planned procedure:**

## Results Against Targets

| Component / Metric | Target | Achieved | Pass/Fail | Notes |
|--------------------|--------|----------|-----------|-------|
| Detection time | ≤ 5 min | | | |
| PostgreSQL RTO | ≤ 15 min | | | |
| PostgreSQL RPO | ≤ 5 min | | | |
| Redis RTO | ≤ 2 min | | | |
| API backend RTO | ≤ 10 min | | | |
| Frontend RTO | ≤ 5 min | | | |
| Aggregate RTO | ≤ 60 min | | | |
| Aggregate RPO | ≤ 30 min | | | |
| Data integrity (row counts / checksums) | 100% | | | |
| _Add rows for components exercised by this test_ | | | | |

Mark components that were not exercised as `N/A`.

## Timeline (UTC)

| Time | Event |
|------|-------|
| | Failure injected |
| | Failure detected (alert fired) |
| | Failover started |
| | Service restored |
| | Validation complete |
| | Primary restored / test closed |

## Issues Found

| # | Severity (Critical/High/Medium/Low) | Description | Runbook section affected |
|---|-------------------------------------|-------------|--------------------------|
| 1 | | | |

## Action Items

| Action | Owner | Issue link | Due |
|--------|-------|------------|-----|
| | | | |

## Lessons Learned

-

## Sign-off

| Role | Name | Date |
|------|------|------|
| Test Coordinator (SRE Lead) | | |
| Reviewer (Engineering Manager) | | |
