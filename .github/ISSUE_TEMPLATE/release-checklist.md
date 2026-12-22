---
name: Mainnet Release
about: Pre-deployment checklist and go/no-go record for a Stellar mainnet release
title: "[RELEASE] vX.Y.Z mainnet deployment"
labels: release
assignees: ''

---

<!--
This template mirrors the "Pre-deployment checklist" in docs/MAINNET_DEPLOYMENT.md.
If you change one, change the other. Each owner ticks their own items and links evidence.
-->

## Release details

| Field | Value |
|---|---|
| Release version | |
| Release commit | |
| Deployment window (UTC) | |
| Backend image digest | |
| Frontend image digest | |
| WASM SHA-256 hashes | |
| Audit report | |

## Owners

| Role | Person |
|---|---|
| Release Manager | |
| Deployment Operator | |
| Second Reviewer | |
| Security Lead | |
| DevOps / SRE Lead | |
| QA Lead | |
| Smart Contract Lead | |
| Product Owner | |
| On-call engineer | |

## Roles

Each item has one responsible owner. The owner checks the box and links the evidence. One person may hold several roles, except that the **Deployment Operator** and **Second Reviewer** must be different people.

| Role | Responsibility |
|---|---|
| **Release Manager** | Owns the release issue, the schedule and the go/no-go call |
| **Deployment Operator** | Runs sections 1–6 on the production host |
| **Second Reviewer** | Independently checks transaction details, contract IDs and hashes before any signing key is used |
| **Security Lead** | Audit status, secret rotation, key custody |
| **DevOps / SRE Lead** | Infrastructure, backups, monitoring and alerting, rollback readiness |
| **QA Lead** | Test and smoke-test evidence |
| **Smart Contract Lead** | WASM build reproducibility, contract IDs and initialization arguments |
| **Product Owner** | Stakeholder sign-off and user communication |

### A. Release scope and approvals

- [ ] **(Release Manager)** Release issue opened from the Mainnet Release template. It records the release commit, deployment owner, rollback owner and deployment window.
- [ ] **(Security Lead)** Security review/audit is complete for the exact contract WASM and application images in this release. The report is linked.
- [ ] **(Smart Contract Lead)** WASM SHA-256 hashes, image digests and release commit are recorded in the release issue. They match what was audited.
- [ ] **(Product Owner)** Stakeholder sign-off received from Product, Engineering lead, Security and Operations. Approvals are linked or quoted in the release issue.

### B. Secrets and keys

- [ ] **(Security Lead)** Production secrets rotated for this release per [KEY_ROTATION_PROCEDURES.md](../blob/main/docs/KEY_ROTATION_PROCEDURES.md). This covers `JWT_SECRET`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `GRAFANA_PASSWORD`, webhook secrets, and any secret that was ever present in a testnet/staging environment, shell history or CI log. The rotation date is recorded.
- [ ] **(Security Lead)** Mainnet admin and oracle secret keys are available only from the approved secret manager or signing process. None is committed, printed or shared over chat.
- [ ] **(Deployment Operator)** No production value contains a testnet URL, a `.env.example` placeholder or the development JWT fallback.
- [ ] **(Smart Contract Lead)** The deployer account is funded with enough XLM for deployment, initialization, and fees/rent.

### C. Testing

- [ ] **(QA Lead)** CI is green on the release commit: unit, integration and contract tests.
- [ ] **(QA Lead)** The release is deployed to staging (https://staging.carbonledger.com) and has run without new errors for at least 24 hours.
- [ ] **(QA Lead)** Smoke tests passed against staging with `scripts/run-smoke-tests.sh` or the `Smoke Tests (Post-Deploy)` workflow. The run is linked.
- [ ] **(QA Lead)** The release workflow is rehearsed end to end on testnet with the same WASM and images.

### D. Infrastructure, data and rollback

- [ ] **(DevOps / SRE Lead)** Production host has Docker Compose v2, `cargo`, `stellar` CLI, `curl`, `jq`, and enough disk and RAM.
- [ ] **(DevOps / SRE Lead)** Production database backup completed within the last 24 hours. The latest monthly restore test passed (see [BACKUP_RESTORE.md](../blob/main/docs/BACKUP_RESTORE.md#restore-verification)).
- [ ] **(DevOps / SRE Lead)** Database migrations reviewed for backward compatibility. During a rolling deployment, use additive changes only.
- [ ] **(DevOps / SRE Lead)** DNS, TLS certificates, firewall rules and `CORS_ORIGINS` point to production hosts.
- [ ] **(DevOps / SRE Lead)** Grafana, Loki, alert routing, error-log notifications and on-call escalation are reachable. The on-call engineer is named for the window.
- [ ] **(DevOps / SRE Lead)** The previous image digests and last known-good contract IDs are recorded as the rollback target (section 6).
- [ ] **(Product Owner)** Maintenance and rollback communications are drafted, and stakeholders know the window.

### Go/no-go decision

The Release Manager holds a go/no-go check with every role owner no more than **1 hour** before the window opens, and records the outcome in the release issue.

**GO** only if **all** of the following are true:

1. Every checklist item in A–D is checked by its owner, with evidence linked.
2. CI is green on the exact release commit, and smoke tests on staging passed within the last 24 hours.
3. There are no open Critical or High severity incidents ([INCIDENT_RESPONSE.md](../blob/main/docs/INCIDENT_RESPONSE.md)), and no critical or high security findings are unresolved for this release.
4. A production backup newer than 24 hours exists, and the latest restore test passed.
5. Deployment Operator, Second Reviewer, Release Manager and on-call engineer are all available for the entire window plus the observation period.
6. The Security Lead and Product Owner have both explicitly said **GO**.

**NO-GO** if any criterion above is not met. A NO-GO is also automatic if any of these is true:

- Contract IDs, WASM hashes or image digests differ from what was audited and recorded
- Any secret is suspected of exposure since rotation
- Staging or testnet shows an unexplained error-rate increase
- Stellar mainnet or Soroban RPC has a degraded status

On NO-GO, the Release Manager records the reason and the failed criterion and reschedules. Do not start a partial deployment.

**Abort during deployment:** stop and follow section 6 if a health check fails twice, a migration errors, a contract ID differs from the approved record, or the Second Reviewer withholds approval for a transaction.

## Go/no-go record

| | |
|---|---|
| Decision (GO / NO-GO) | |
| Decided at (UTC) | |
| Decided by (Release Manager) | |
| Security Lead says GO | [ ] |
| Product Owner says GO | [ ] |
| If NO-GO: failed criterion and reason | |

## Completion record

Fill in after deployment (see section "Completion record" in `docs/MAINNET_DEPLOYMENT.md`).

- Contract IDs:
- Deployment and initialization transaction hashes:
- Migration names and backup/PITR reference:
- Health-check results and monitoring start time:
- Alerts, mitigations or rollback actions:
