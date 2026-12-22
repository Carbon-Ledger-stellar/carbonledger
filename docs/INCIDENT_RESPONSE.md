# Incident Response Guide

**Version:** 1.1  
**Last Updated:** December 18, 2026

**Contents:** [Severity Levels](#severity-levels-p1p4) · [Triage Flowchart](#initial-triage-flowchart) · [Escalation Paths & Contacts](#escalation-paths--contacts) · [Workflow](#incident-response-workflow) · [Tabletop Exercise](#tabletop-exercise) · [Quick Fixes](#common-incidents--quick-fixes)

---

## Severity Levels (P1–P4)

Assign a severity in the first 5 minutes, using the **highest** row where **any** criterion is true. If unsure between two levels, pick the higher one; downgrading later is cheap. Re-evaluate every time new impact data arrives, and post each change in the incident channel with the criterion that triggered it.

P1–P4 map directly onto the Critical/High/Medium tiers used in [runbooks/escalation.md](runbooks/escalation.md) and the per-scenario runbooks.

| | **P1 — Critical** | **P2 — High** | **P3 — Medium** | **P4 — Low** |
|---|---|---|---|---|
| **On-chain integrity** | Any confirmed unauthorised mint, transfer or retirement; double-counting confirmed; admin or oracle key compromised | Suspected (unconfirmed) integrity issue under active investigation; contract paused as a precaution | Oracle data stale beyond SLA for ≥ 1 project; circuit breaker tripped | None |
| **Funds / revenue at risk** | Any USDC leaving contracts to unexpected addresses, **or** ≥ $10,000 of trades blocked or at risk | $1,000–$10,000 of trades blocked, or marketplace purchases failing > 25% | < $1,000 of trades affected; fee or price display wrong but settlement correct | No financial impact |
| **Users affected** | ≥ 50% of active users cannot log in, view credits or transact | 10–50% of active users affected, **or** a core flow (purchase, retirement, certificate) is down for everyone | < 10% of users, or a non-core feature (search, notifications, analytics, export) is down | Single user, or cosmetic |
| **Availability / performance** | API or frontend fully down (health checks failing ≥ 2 consecutive minutes) | API 5xx rate > 5% for 5 min, **or** p95 latency > 5× baseline | API 5xx rate 1–5%, or p95 latency 2–5× baseline | Within SLO; degradation only in internal tools |
| **Data** | Confirmed loss or corruption of production data, or personal data exposed | Backup or replication failed and RPO at risk; data inconsistency between DB and chain on > 10 records | Inconsistency on ≤ 10 records with a known reconciliation path | None |
| **Security** | Active exploitation, credential leak, or reproducible exploit in the wild | Credible vulnerability report with no evidence of exploitation | Low-risk vulnerability (needs unlikely preconditions) | Hardening suggestion |
| **Example** | Fraudulent mints detected; DB primary lost with no failover | Retirement flow failing; Horizon/RPC outage blocking all writes | Certificate PDFs delayed > 1 h; one oracle feed stale | Typo on status page; flaky internal dashboard |

**Response targets by severity**

| | P1 | P2 | P3 | P4 |
|---|---|---|---|---|
| Acknowledge | Immediately, 24×7 page | < 1 h business hours / < 2 h off-hours (page) | < 4 h | Next business day |
| Mitigation target | 15 min | 2 h | 1 business day | Next planned release |
| Incident commander | Required (not the hands-on engineer) | Required | On-call engineer | Not required |
| Status page | Within 15 min | Within 30 min | Only if customer-visible | No |
| Update cadence | Every 15 min | Every 30 min | Daily until resolved | On resolution |
| Post-mortem | Required, within 24 h | Required, within 48 h | Optional, within 1 week | No |

**Notes**

- "Active users" means distinct authenticated users in the trailing 24 h (Grafana *Users* panel). If the panel itself is down, estimate from API request logs.
- Dollar thresholds are measured as the USDC value of listings or purchases that are blocked or at risk during the incident window. Use the marketplace volume panel for the same hours of the previous week as the baseline.
- Any incident involving on-chain integrity, funds leaving contracts, or exposed credentials is **at least P2** even when no user-visible impact exists yet.
- A P3 that is unresolved after its mitigation target, or whose impact grows, is upgraded to P2.

---

## Initial Triage Flowchart

Follow this in order. Stop at the first "yes".

```mermaid
flowchart TD
    A[Alert or report received] --> B{"Confirmed unauthorised on-chain change,<br/>funds leaving contracts, key compromise,<br/>or active exploit?"}
    B -- Yes --> P1["P1: page Security Lead + Contracts Lead,<br/>consider pause per PAUSE_OPERATIONS_GUIDE"]
    B -- No --> C{"API/frontend fully down, at least 50% of users affected,<br/>at least $10k of trades at risk, or production data lost?"}
    C -- Yes --> P1b["P1: page on-call + domain lead,<br/>appoint incident commander"]
    C -- No --> D{"Core flow down for everyone, 10-50% of users affected,<br/>5xx rate above 5%, suspected integrity issue,<br/>or credible vulnerability report?"}
    D -- Yes --> P2["P2: page on-call,<br/>notify domain lead"]
    D -- No --> E{"Any user-visible impact,<br/>stale oracle, or small data inconsistency?"}
    E -- Yes --> P3["P3: ticket, on-call works it<br/>in business hours"]
    E -- No --> P4["P4: backlog ticket"]
    P1 & P1b & P2 & P3 & P4 --> F["Post severity + triggering criterion<br/>in the incidents channel"]
    F --> G{New impact data?}
    G -- Yes --> A
```

Text version, for when the diagram does not render:

1. Confirmed unauthorised on-chain change, funds leaving contracts, key compromise, or active exploit? → **P1** (security path).
2. Full outage, ≥ 50% of users affected, ≥ $10k at risk, or production data lost? → **P1**.
3. Core flow down, 10–50% of users affected, 5xx > 5%, suspected integrity issue, or credible vulnerability report? → **P2**.
4. Any user-visible impact, a stale oracle, or a small data inconsistency? → **P3**.
5. Otherwise → **P4**.

---

## Escalation Paths & Contacts

Escalate on time, not on hope: if the threshold passes with no confirmed mitigation, escalate. You do not need permission.

| Severity | Tier 1 (immediately) | Tier 2 | Tier 3 | Tier 4 |
|---|---|---|---|---|
| **P1** | On-call engineer + domain lead (both paged) | Incident commander appointed at **0 min**; CTO informed at **15 min** | CTO + Security Lead actively engaged at **30 min** | Legal/Compliance at **60 min**, or immediately if funds or personal data are involved |
| **P2** | On-call engineer (paged) | Domain lead at **1 h** | Engineering Manager at **2 h** | Legal/Compliance only if regulatory impact |
| **P3** | On-call engineer (ticket) | Domain lead at **1 business day** | Engineering Manager if unresolved after **1 week** | — |
| **P4** | Team backlog | — | — | — |

**Domain lead by incident type** (full routing in [runbooks/escalation.md](runbooks/escalation.md)):

| Incident type | Primary | Escalate to | Runbook |
|---|---|---|---|
| Contract exploit / suspicious mints | Security Lead + Contracts Lead | CTO → Legal/Compliance → Stellar Development Foundation | [contract-exploit.md](runbooks/contract-exploit.md), [PAUSE_OPERATIONS_GUIDE.md](PAUSE_OPERATIONS_GUIDE.md) |
| Double counting | Contracts Lead | CTO + Registry Integrity → Legal → Verra / Gold Standard | [double-counting.md](runbooks/double-counting.md) |
| Key compromise | Security Lead | CTO → Legal → SDF (admin key) / Pinata (IPFS key) | [key-compromise.md](runbooks/key-compromise.md) |
| API / frontend outage | Backend Lead | Engineering Manager → CTO | [DEPLOYMENT_RUNBOOKS.md § Rollback](DEPLOYMENT_RUNBOOKS.md#rollback) |
| Database | Backend Lead / Infrastructure | CTO → Legal (if data loss) | [database-corruption.md](runbooks/database-corruption.md) |
| Oracle | Oracle Engineer | Backend Lead → CTO | [oracle-failure.md](runbooks/oracle-failure.md) |

**Contact list** — the authoritative, maintained list of people is [runbooks/contacts.md](runbooks/contacts.md). Personal phone numbers stay in the secure vault, never in this repository.

| Channel | Use |
|---|---|
| PagerDuty | All P1/P2 pages; the on-call schedule decides who is woken |
| Slack `#incidents` | Declaration, severity changes, status updates (all severities) |
| Slack `#critical-alerts` | Automated alerts |
| Slack `#security-incidents` (private) | Any incident with a security component; never discuss exploit details in public channels |
| `incident-response@` mailing list | Email fallback if Slack is unavailable |
| `security@carbonledger.io` | External vulnerability reports (inbound) |
| security@stellar.org | Soroban/Stellar protocol issues |
| status.carbonledger.io | Customer-facing updates |

---

## Incident Response Workflow

### Phase 1: Detection & Alerting (0-5 min)

1. **Automatic Alert Triggered**
   - Health check failure detected
   - Alert sent to #critical-alerts Slack channel
   - PagerDuty page sent to on-call engineer
   - Status page updated to "Investigating"

2. **Initial Triage**
   - Check alert details: component, error code, affected region
   - Verify alert is not a false positive
   - Review related logs in last 5 minutes

3. **Initial Communication**
   ```
   Post to #incidents:
   🚨 INCIDENT DECLARED
   Service: [Component]
   Severity: [P1/P2/P3/P4] — criterion: [which row of the severity table]
   Impact: [Users affected, features down]
   On-Call: [Name]
   Time: [Timestamp]
   ```

### Phase 2: Investigation (5-15 min)

1. **Gather Information**
   - Logs: `kubectl logs <pod-name> --tail=100`
   - Metrics: Check CPU, memory, network, disk in monitoring dashboard
   - Dependencies: Verify database, Redis, Stellar connectivity
   - Error pattern: Full-text search logs for error codes

2. **Identify Scope**
   - Affected services: API, web, background jobs
   - Geographic impact: Region(s), CDN nodes
   - User impact: Percentage affected, critical functionality down

3. **Determine Category**
   - Infrastructure failure (database, cache, load balancer)
   - Application error (code bug, deployment issue)
   - Dependency failure (Stellar, third-party API)
   - Security incident (DDoS, intrusion attempt)

### Phase 3: Mitigation (Immediate)

**If Database Issue:**
1. Check replication lag: `SELECT now() - pg_last_xact_replay_timestamp();`
2. Check connection count: `SELECT count(*) FROM pg_stat_activity;`
3. Attempt graceful recovery: restart connection pool
4. If fails, initiate failover (see Failover Runbooks)

**If API Issue:**
1. Check logs for crash pattern
2. Kill unhealthy pods: `kubectl delete pod <pod-name>`
3. Monitor for auto-restart and recovery
4. If persistent, rollback last deployment

**If Cache Issue:**
1. Monitor without cache: confirm app functions
2. Restart Redis: `kubectl delete pod <redis-pod>`
3. Allow cache rebuild from database
4. Monitor performance recovery

**If Stellar Connectivity:**
1. Verify network connectivity: `curl https://horizon-testnet.stellar.org`
2. Check IP allowlist (if any)
3. Switch to backup Horizon URL (if configured)
4. Queue operations (don't fail user requests)

### Phase 4: Recovery & Verification (15-60 min)

1. **Health Checks**
   ```bash
   # API health
   curl https://api.carbonledger.io/health | jq
   
   # Database connectivity
   kubectl exec <pod> -- npm run health:db
   
   # Sample transactions
   curl https://api.carbonledger.io/projects?limit=1
   ```

2. **Functionality Verification**
   - Test registration flow (if impacted)
   - Test credit operations (if impacted)
   - Test retirement flow (if impacted)
   - Verify no data corruption

3. **Performance Baseline**
   - Response times normalize
   - CPU/memory return to baseline
   - No error rate spike

### Phase 5: Communication & Closure (60+ min)

1. **Final Update**
   ```
   ✅ RESOLVED
   Service: [Component]
   Duration: [Total time]
   Root Cause: [Brief description]
   Impact: [Final tally - users affected, data affected]
   Timeline:
   - [Time] Initial detection
   - [Time] Mitigation started
   - [Time] Service recovered
   Next: RCA scheduled for [time]
   ```

2. **Schedule Post-Mortem**
   - Within 24 hours for P1 incidents
   - Within 48 hours for P2 incidents
   - Format: 1 hour meeting with engineering team
   - Output: Written RCA document

3. **Status Page**
   - Resolve incident on status.carbonledger.io
   - Post final timeline and resolution
   - Link to public RCA (if applicable)

---

## Incident Categories & Response Times

Superseded by [Severity Levels (P1–P4)](#severity-levels-p1p4). Older documents that say Critical, High or Medium mean P1, P2 and P3.

---

## Common Incidents & Quick Fixes

### Issue: High Database Connection Count

**Detection:**
```
Alert: "Database connection pool exhausted (45/50)"
```

**Quick Fix:**
```bash
# 1. Check active queries
kubectl exec <db-pod> -- psql -c "SELECT count(*) FROM pg_stat_activity WHERE state = 'active';"

# 2. Kill idle connections older than 10 minutes
kubectl exec <db-pod> -- psql -c \
  "SELECT pg_terminate_backend(pid) FROM pg_stat_activity 
   WHERE state = 'idle' AND now() - pg_stat_activity.query_start > interval '10 minutes';"

# 3. Restart connection pooler
kubectl rollout restart deployment/pgbouncer

# 4. Monitor recovery
kubectl get pods -l app=pgbouncer -w
```

### Issue: Memory Leak in API

**Detection:**
```
Alert: "API memory usage 85% (6GB/8GB)"
Pattern: Memory increases 2-3% every 5 minutes
```

**Quick Fix:**
```bash
# 1. Trigger graceful shutdown
kubectl exec <api-pod> -- kill -SIGTERM 1

# 2. Let pod restart (auto-replacement)
kubectl get pod <api-pod> --watch

# 3. If recurs, identify which request
kubectl logs <api-pod> --since=10m | grep -E "POST|PUT|DELETE"

# 4. Rollback if recent deployment
git revert <commit-hash>
git push
# Wait for CI/CD deployment
```

### Issue: Stellar Network Unavailable

**Detection:**
```
Error: "Failed to connect to Horizon: timeout"
```

**Quick Fix:**
```bash
# 1. Check connectivity
curl -v https://horizon-testnet.stellar.org/

# 2. If Horizon is down, check status
# https://stellar.statuspage.io/

# 3. Switch to backup Horizon (if configured)
kubectl set env deployment/api \
  STELLAR_HORIZON_URL=https://horizon-backup.example.com

# 4. Re-queue failed operations (after 5 min)
kubectl exec <queue-pod> -- npm run queue:reprocess
```

### Issue: Redis Replication Lag

**Detection:**
```
Alert: "Redis replication lag 30 seconds"
```

**Quick Fix:**
```bash
# 1. Check replication status
redis-cli info replication

# 2. If slave connection broken
redis-cli slaveof [master-ip] 6379

# 3. Monitor lag recovery
watch -n 1 "redis-cli info replication | grep offset"

# 4. If lag grows, restart slave
kubectl delete pod <redis-slave-pod>
```

### Issue: IPFS Node Connectivity

**Detection:**
```
Error: "IPFS gateway timeout"
```

**Quick Fix:**
```bash
# 1. Check node health
curl http://ipfs.local:5001/api/v0/id

# 2. Check pinned content
curl http://ipfs.local:5001/api/v0/pin/ls

# 3. Restart node if stuck
kubectl rollout restart deployment/ipfs

# 4. Check for pin queue backup
kubectl logs <ipfs-pod> | tail -50
```

---

## Escalation Matrix

See [Escalation Paths & Contacts](#escalation-paths--contacts).

---

## Tabletop Exercise

These severity definitions must be checked in a tabletop exercise before they are treated as final, and again every 6 months or after any P1. Allow 60 minutes and 4–6 people, including at least two on-call engineers who did not write this document.

**Format.** The facilitator reads each scenario aloud. Each participant writes down a severity and the escalation they would trigger **independently**, without discussing it. Then the group reveals its answers and discusses differences. If two people pick different severities, the definition is ambiguous: fix the table, not the people.

| # | Scenario | Expected severity | Expected first escalation |
|---|---|---|---|
| 1 | Grafana shows 40 `SerialNumberConflict` errors in 10 minutes. No new mints succeeded. | P2 (suspected integrity) | On-call + Contracts Lead |
| 2 | A researcher emails a working proof-of-concept that mints credits without the oracle. | P1 (reproducible exploit) | Security Lead + Contracts Lead paged; pause considered |
| 3 | Certificate PDF generation queue is 3 hours behind; retirements themselves succeed. | P3 | On-call ticket |
| 4 | Stellar RPC provider is down; all purchases and retirements fail; browsing works. Marketplace normally does $4k/hour. | P2 (core flow down for everyone); P1 after 2.5 h when > $10k blocked | On-call paged, Backend Lead at 1 h |
| 5 | Nightly backup job failed twice in a row; production is healthy. | P2 (RPO at risk) | On-call paged |
| 6 | Status page has a typo in the maintenance banner. | P4 | Backlog |
| 7 | 12% of users get 500s on login after a deploy; rollback is available. | P2 | On-call paged, rollback per DEPLOYMENT_RUNBOOKS |
| 8 | Admin secret key found in a public CI log. No suspicious transactions yet. | P1 (key compromise) | Security Lead paged immediately |

**Record each run here** (and file the detailed notes alongside the post-mortems):

| Date (UTC) | Facilitator | Participants (roles) | Scenarios where answers diverged | Changes made to this document |
|---|---|---|---|---|
| *not yet run* | | | | |

---

## Post-Incident Process

### 1. Immediate (Day 1)

- [ ] Incident severity confirmed
- [ ] Stakeholders notified
- [ ] Preliminary root cause identified
- [ ] Workaround or fix applied
- [ ] RCA meeting scheduled

### 2. RCA Meeting (Within 24 hours)

**Attendees:** On-call engineer, engineer who deployed, manager

**Agenda:**
- Timeline of events
- Root cause analysis (5 whys)
- How was it detected?
- What mitigation was applied?
- Why wasn't this caught in testing?

**Output:**
- Written RCA document (1-2 pages)
- Action items with assigned owners
- Timeline for fixes

### 3. Action Items

**Categories:**
1. **Preventative:** Changes to prevent recurrence
2. **Detective:** Improvements to catch earlier
3. **Responsive:** Faster mitigation procedures

**Examples:**
- Add new alerting threshold
- Implement feature flag for fast rollback
- Add integration test for scenario
- Update runbook procedures
- Schedule training session

### 4. Public Communication

**If customer-facing:**
- Post to status page with timeline
- Send email to affected customers
- Include prevention measures taken
- Link to public RCA (if sharing)

**If internal only:**
- Post summary to #incidents
- Share lessons learned email
- Track metrics (MTTR, recovery success)

---

## Incident Metrics & Tracking

### Metrics to Log

```json
{
  "incident_id": "INC-2026-08-001",
  "service": "api",
  "severity": "P1",
  "detection_time": "2026-08-28T14:30:00Z",
  "mitigation_time": "2026-08-28T14:42:00Z",
  "resolution_time": "2026-08-28T15:15:00Z",
  "mttr_minutes": 45,
  "root_cause": "Connection pool exhaustion",
  "user_impact": "500 users affected for 45 minutes",
  "data_loss": "none",
  "prevention_items": 3
}
```

### KPIs

- **Mean Time to Detection (MTTD):** < 5 minutes
- **Mean Time to Mitigation (MTTM):** < 15 minutes
- **Mean Time to Resolution (MTTR):** < 1 hour
- **Mean Time Between Failures (MTBF):** > 30 days
- **Incident recurrence rate:** < 5% same-root-cause within 30 days

---

## Tools & Resources

### Monitoring & Logs
- **Monitoring Dashboard:** [Link to Grafana/DataDog]
- **Log Aggregation:** [Link to ELK/Datadog]
- **APM Tracing:** [Link to Jaeger/Datadog APM]
- **On-Call Schedule:** [Link to PagerDuty]

### Runbooks & Procedures
- **Database Failover:** `docs/FAILOVER_RUNBOOKS.md#database-failover`
- **API Recovery:** `docs/FAILOVER_RUNBOOKS.md#api-recovery`
- **Emergency Rollback:** `scripts/rollback.sh [environment]` (stops canary traffic and runs `kubectl rollout undo` on the backend)

### Communication
- **Status Page:** status.carbonledger.io
- **Slack Channels:** #incidents, #critical-alerts, #sre-on-call
- **Email Lists:** incident-response@, stakeholders@
- **Escalation:** [Phone numbers in secure vault]

---

**Next Review:** August 28, 2027

