# Observability — Structured Logging and Alerting

Comprehensive observability stack for CarbonLedger with structured logging, alerting, and monitoring dashboards.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Application Services                     │
│  Backend │ Oracle Services │ Frontend                       │
└────────────────┬────────────────────────────────────────────┘
                 │
                 ▼
┌─────────────────────────────────────────────────────────────┐
│              Structured JSON Logging                        │
│  - trace_id, timestamp, service, level, context            │
│  - Secrets automatically redacted                          │
└────────────────┬────────────────────────────────────────────┘
                 │
        ┌────────┴────────┐
        ▼                 ▼
┌──────────────┐   ┌──────────────┐
│   Promtail   │   │  CloudWatch  │
│  (Docker)    │   │  (AWS)       │
└──────┬───────┘   └──────┬───────┘
       │                  │
       └────────┬─────────┘
                ▼
        ┌──────────────┐
        │    Loki      │
        │ (Log Store)  │
        └──────┬───────┘
               │
        ┌──────┴──────┐
        ▼             ▼
    ┌────────┐   ┌─────────┐
    │ Grafana│   │ Alerts  │
    │(Viz)   │   │(Webhook)│
    └────────┘   └─────────┘
```

## Structured Logging

### Log Format

All logs are JSON with consistent structure:

```json
{
  "level": "info",
  "timestamp": "2026-04-28T10:00:00.000Z",
  "service": "carbonledger-backend",
  "correlationId": "550e8400-e29b-41d4-a716-446655440000",
  "context": "ProjectsService",
  "message": "Project registered successfully",
  "project_id": "proj_123",
  "methodology": "VCS"
}
```

### Log Levels

| Level | Usage | Example |
|-------|-------|---------|
| `debug` | Development details | Variable values, function entry/exit |
| `info` | Normal operations | Project registered, credit minted |
| `warn` | Potential issues | Deprecated API, slow query |
| `error` | Failures | Database error, contract call failed |

### Logging from NestJS code

Inside the NestJS app, log through the `@nestjs/common` `Logger`. `main.ts` installs [`AppLogger`](../backend/src/logger/app-logger.ts) as the application logger. It is backed by Winston and writes one JSON object per line with `timestamp`, `level`, `service`, `correlationId` (taken from the current request), `context` and `message`.

```typescript
import { Injectable, Logger } from '@nestjs/common';

@Injectable()
export class ProjectsService {
  private readonly logger = new Logger(ProjectsService.name);

  async register(data: RegisterProjectDto) {
    this.logger.log('Project registered', { project_id: 'proj_123', methodology: 'VCS' });

    try {
      await this.registerOnChain(data);
    } catch (error) {
      // error(message, stack?, metadata?)
      this.logger.error('Failed to register project', (error as Error).stack, { project_id: 'proj_123' });
    }
  }
}
```

Output:

```json
{"level":"info","message":"Project registered","service":"carbonledger-backend","correlationId":"550e8400-e29b-41d4-a716-446655440000","context":"ProjectsService","project_id":"proj_123","methodology":"VCS","timestamp":"2026-04-28T10:00:00.000Z"}
```

Don't call `console.log`, `console.error` or other `console` methods in backend code. Their output is unstructured and has no correlation ID, so log aggregation can't parse it. The `no-console` ESLint rule (`npm run lint` in `backend/`, run in CI) rejects them. Spec files are exempt.

### Using Structured Logger outside NestJS

Standalone scripts that run without the Nest app, such as the indexer entry point and the OpenAPI export, use `StructuredLogger`. It writes the same JSON shape straight to stdout and stderr:

```typescript
import { StructuredLogger } from './logger/structured-logger';

const logger = new StructuredLogger('carbonledger-backend');

// Log with context
logger.info('Project registered', {
  project_id: 'proj_123',
  developer: 'G...',
  methodology: 'VCS'
});

// Log error with stack trace
try {
  await registerProject(data);
} catch (error) {
  logger.error('Failed to register project', error as Error, {
    project_id: 'proj_123'
  });
}
```

### Secret Redaction

Sensitive fields are automatically redacted:

```typescript
logger.info('User login', {
  username: 'alice@example.com',
  password: 'secret123',      // → [REDACTED]
  api_key: 'sk_live_...',     // → [REDACTED]
  private_key: 'S...'         // → [REDACTED]
});
```

## Alerting

### Alert Types

#### 1. Oracle Data Staleness (Warning)

**Trigger**: No oracle data update for 30 days (early warning before 365-day limit)

```json
{
  "severity": "warning",
  "title": "Oracle Data Staleness Warning",
  "message": "Oracle data has not been updated for 35 days. Early warning before 365-day limit.",
  "context": {
    "daysSinceUpdate": 35,
    "lastUpdateTime": "2026-03-24T10:00:00Z",
    "threshold": 30
  }
}
```

#### 2. Soroban Submission Failure Rate (Critical)

**Trigger**: Failure rate > 5% in 1 hour

```json
{
  "severity": "critical",
  "title": "Soroban Submission Failure Rate Exceeded",
  "message": "Soroban submission failure rate is 7.50% in the last 60 minutes, exceeding 5% threshold.",
  "context": {
    "failureCount": 3,
    "totalCount": 40,
    "failureRate": "7.50%",
    "timeWindowMinutes": 60,
    "threshold": "5%"
  }
}
```

#### 3. Authentication Anomaly (Warning)

**Trigger**: Unusual auth patterns detected

```json
{
  "severity": "warning",
  "title": "Authentication Anomaly Detected: Multiple Failed Logins",
  "message": "Unusual authentication activity detected. Review details for potential security issue.",
  "context": {
    "anomalyType": "Multiple Failed Logins",
    "userId": "user_123",
    "failedAttempts": 5,
    "timeWindow": "5 minutes",
    "ipAddress": "192.168.1.1"
  }
}
```

### Configuring Alerts

Set webhook URL in `.env`:

```bash
ADMIN_ALERT_WEBHOOK=https://hooks.slack.com/services/YOUR/WEBHOOK/URL
```

Supported webhook formats:
- Slack
- Discord
- Microsoft Teams
- Custom HTTP endpoints

### Using Alerting Service

```typescript
import { AlertingService } from './logger/alerting.service';

constructor(private alerting: AlertingService) {}

// Check oracle staleness
await this.alerting.checkOracleDataStaleness(lastUpdateTime);

// Check Soroban failure rate
await this.alerting.checkSorobanSubmissionFailureRate(
  failureCount,
  totalCount,
  60 // time window in minutes
);

// Send custom alert
await this.alerting.sendAlert({
  severity: 'critical',
  title: 'Custom Alert',
  message: 'Something important happened',
  context: { details: 'here' }
});
```

## Monitoring Dashboard

### Metrics Endpoint

```bash
GET /api/v1/observability/metrics
```

Response:

```json
{
  "activeListings": 1250,
  "dailyRetirements": 45,
  "oracleStatus": {
    "lastUpdate": "2026-04-28T09:30:00Z",
    "isHealthy": true,
    "daysSinceUpdate": 0
  },
  "sorobanMetrics": {
    "successRate": 0.98,
    "failureCount": 2,
    "totalCount": 100
  }
}
```

### Grafana Dashboards

Access Grafana at `http://localhost:3200` (admin/admin)

#### Pre-built Dashboards

1. **System Health**
   - Service uptime
   - Database connections
   - Memory usage
   - CPU usage

2. **Application Metrics**
   - Active listings count
   - Daily retirements
   - Oracle status
   - Soroban success rate

3. **Error Tracking**
   - Error rate by service
   - Error types
   - Stack traces
   - Affected users

4. **Performance**
   - Request latency
   - Database query time
   - Contract call duration
   - API response times

5. **Service Metrics** (Prometheus): contract calls, DB pool, rate limiting, oracle and indexer.
   See [Prometheus Metrics Reference](#grafana-service-metrics-dashboard).

### Creating Custom Dashboards

1. Visit Grafana: `http://localhost:3200`
2. Click "+" → "Dashboard"
3. Add panels with Loki queries:

```logql
{service="carbonledger-backend", level="error"}
{service="carbonledger-backend"} | json | trace_id="550e8400-e29b-41d4-a716-446655440000"
{service="carbonledger-backend"} | json | status="failed" | stats count() by level
```

## Prometheus Metrics Reference

This section lists every custom Prometheus metric that CarbonLedger services emit, so you don't need to grep the source. Default runtime metrics (`process_*`, `nodejs_*`, `python_*`) are not listed.

### Scrape endpoints

| Service | Endpoint | Defined in |
|---------|----------|-----------|
| Backend (NestJS) | `GET /metrics` on the API port (default `3001`), Prometheus text format, no auth | `backend/src/main.ts`, `backend/src/common/metrics.registry.ts` |
| Indexer | `GET /metrics` on the indexer port (default `4000`) | `indexer/src/api/routes.ts`, `indexer/src/api/rate-limit-middleware.ts` |
| Oracle (Python) | `:8000/metrics` once `start_metrics_server()` is called | `oracle/oracle_logger.py`, `oracle/utils/dlq_service.py` |

### Naming convention

New metrics must follow the [Prometheus naming guidelines](https://prometheus.io/docs/practices/naming/):

1. **`<component>_<what>_<unit>`**, in `snake_case`. Prefix with the component (`oracle_`, `indexer_`, `db_pool_`, `rate_limit_`). Backend business metrics may omit the prefix (for example `contract_calls_total`).
2. **Counters end in `_total`.** Gauges and histograms never do.
3. **Units are base units in the name:** `_seconds`, `_bytes`, `_ratio`. Durations are histograms in seconds. The legacy gauges `db_pool_timeout_ms`, `db_pool_avg_wait_ms` and `db_pool_idle_timeout_ms` predate this rule; keep their names for dashboard compatibility, but don't copy the pattern.
4. **Labels have bounded cardinality.** Use small, known sets (`status`, `tier`, `type`, `entity`). Never use user IDs, wallet addresses, tx hashes or request paths with IDs as label values.
5. **Status labels use `success` / `error`** (oracle uses `success` / `failed`; keep each family consistent).
6. **Document every new metric in the tables below in the same PR**, and add a panel to `logging/grafana/dashboards/service-metrics.json` if it is a key signal.

### Backend metrics

| Name | Type | Labels | Description |
|------|------|--------|-------------|
| `contract_calls_total` | counter | `contract` = `primary`\|`canary`, `status` = `success`\|`error` | Soroban contract calls by routing target (canary rollout) and outcome |
| `db_pool_max` | gauge | — | Configured maximum connections in the Prisma pool |
| `db_pool_timeout_ms` | gauge | — | Milliseconds before pool exhaustion throws `P2024` |
| `db_pool_connect_timeout_s` | gauge | — | Seconds before a new TCP connection is abandoned |
| `db_pool_active_queries` | gauge | — | In-flight database queries right now |
| `db_pool_total_queries_total` | counter | — | Cumulative database queries since process start |
| `db_pool_timeout_errors_total` | counter | — | Cumulative `P2024` pool-exhaustion errors since process start |
| `db_pool_utilization` | gauge | — | `db_pool_active_queries / db_pool_max` (0–1) |
| `db_pool_idle_connections` | gauge | — | Estimated idle pool connections (`pool_max - active_queries`) |
| `db_pool_avg_wait_ms` | gauge | — | Rolling average query wait time over the last 100 queries (ms) |
| `db_pool_idle_timeout_ms` | gauge | — | Configured idle-connection timeout (ms) |
| `db_pool_size_limit` | gauge | — | Hard cap allowed for `db_pool_max` (20) |
| `rate_limit_hits_total` | counter | `tier` = `unauthenticated`\|`authenticated`\|`financial` | Requests that passed rate limiting |
| `rate_limit_blocked_total` | counter | `tier` = `unauthenticated`\|`authenticated`\|`financial` | Requests rejected with HTTP 429 |
| `reconciliation_mismatch_count` | gauge | `entity` | Mismatches between DB and chain in the last reconciliation run ⚠️ |
| `reconciliation_mismatch_total` | counter | `entity` | Cumulative DB/chain mismatches ⚠️ |

> ⚠️ `reconciliation_mismatch_*` are defined in `backend/src/metrics/metrics.service.ts` on a separate
> `prom-client` registry that `/metrics` does not serve yet. The `ReconciliationMismatchDetected`
> alert in `monitoring/prometheus/alerts.yml` won't fire until that registry is exposed.

### Oracle metrics

| Name | Type | Labels | Description |
|------|------|--------|-------------|
| `oracle_transactions_total` | counter | `type` = `price_update`\|`verification`, `status` | Transactions submitted to Soroban |
| `oracle_transaction_duration_seconds` | histogram | `type` | Submission duration (`_bucket`, `_sum`, `_count` series) |
| `oracle_dlq_depth` | gauge | `queue_type` (e.g. `oracle`) | Messages currently in the dead-letter queue |
| `oracle_dlq_processed_total` | counter | `status` = `success`\|`failed` | DLQ entries processed |
| `oracle_dlq_submissions_total` | counter | `status` = `success`\|`retry`\|`failed` | Submissions routed through the DLQ |
| `oracle_errors_total` | counter | `type` = `network`\|`timeout`\|`contract`\|`unknown` | Oracle errors by category |

> `oracle_last_submission_timestamp_seconds` is referenced by the `OracleHeartbeatMissing` alert
> (`monitoring/prometheus/alerts/oracle-heartbeat.yml`) but no service emits it yet. The
> `OracleHeartbeatMetricAbsent` alert covers that case.

### Indexer metrics

| Name | Type | Labels | Description |
|------|------|--------|-------------|
| `indexer_rate_limited_requests_total` | counter | `tier` = `anonymous`\|`api_key` | Requests rejected by the indexer rate limiter |
| `indexer_blocked_ip_events_total` | counter | — | Automatic IP block events |

### Example PromQL queries

```promql
# Soroban call error ratio per routing target (alert if > 5% for 10m)
sum by (contract) (rate(contract_calls_total{status="error"}[5m]))
  / sum by (contract) (rate(contract_calls_total[5m]))

# Canary vs primary error-rate delta (used for canary rollback decisions)
(sum(rate(contract_calls_total{contract="canary",status="error"}[10m])) / sum(rate(contract_calls_total{contract="canary"}[10m])))
  - (sum(rate(contract_calls_total{contract="primary",status="error"}[10m])) / sum(rate(contract_calls_total{contract="primary"}[10m])))

# DB pool saturation (alert if > 0.8 for 5m)
max_over_time(db_pool_utilization[5m])

# Pool-exhaustion errors in the last 15 minutes
increase(db_pool_timeout_errors_total[15m])

# Average query wait time
db_pool_avg_wait_ms

# Share of requests blocked by rate limiting, per tier
sum by (tier) (rate(rate_limit_blocked_total[5m]))
  / (sum by (tier) (rate(rate_limit_hits_total[5m])) + sum by (tier) (rate(rate_limit_blocked_total[5m])))

# Reconciliation mismatches by entity
max by (entity) (reconciliation_mismatch_count)

# Oracle submission failure ratio by type
sum by (type) (rate(oracle_transactions_total{status!="success"}[15m]))
  / sum by (type) (rate(oracle_transactions_total[15m]))

# Oracle p95 submission latency
histogram_quantile(0.95, sum by (le, type) (rate(oracle_transaction_duration_seconds_bucket[5m])))

# Oracle DLQ backlog
max by (queue_type) (oracle_dlq_depth)

# Oracle errors per minute by category
sum by (type) (rate(oracle_errors_total[5m])) * 60

# Indexer rate-limit rejections and IP blocks
sum by (tier) (rate(indexer_rate_limited_requests_total[5m]))
increase(indexer_blocked_ip_events_total[1h])
```

### Grafana service metrics dashboard

The dashboard `logging/grafana/dashboards/service-metrics.json` (title **CarbonLedger — Service Metrics**, uid `carbonledger-metrics`) is provisioned automatically. It plots the metrics above with the PromQL queries shown, using the `Prometheus` datasource (uid `prometheus`).

![CarbonLedger — Service Metrics Grafana dashboard](./assets/grafana-service-metrics.png)

_Screenshot taken with Grafana 10.4 and Prometheus 2.53 scraping a sample exporter that emits the metric names and labels above. Values are illustrative._

## Tracking Metrics

### Track Soroban Submissions

```typescript
import { MonitoringService } from './logger/monitoring.service';

constructor(private monitoring: MonitoringService) {}

try {
  await submitToSoroban(data);
  await this.monitoring.trackSorobanSubmission(contractId, 'success');
} catch (error) {
  await this.monitoring.trackSorobanSubmission(
    contractId,
    'failed',
    error.message
  );
}
```

### Track Oracle Updates

```typescript
try {
  await updateOracleData(data);
  await this.monitoring.trackOracleUpdate('verification', true);
} catch (error) {
  await this.monitoring.trackOracleUpdate(
    'verification',
    false,
    error.message
  );
}
```

## Log Aggregation

### Loki Query Examples

```logql
# All errors in last hour
{service="carbonledger-backend", level="error"} | since=1h

# Errors by service
{level="error"} | json | stats count() by service

# Trace specific request
{trace_id="550e8400-e29b-41d4-a716-446655440000"}

# Performance analysis
{service="carbonledger-backend"} | json | stats avg(duration_ms) by endpoint

# Failed Soroban submissions
{service="carbonledger-backend"} | json | status="failed"
```

### Viewing Logs

**In Grafana:**
1. Click "Explore"
2. Select "Loki" datasource
3. Enter LogQL query
4. View results with trace_id links

**In Docker:**
```bash
docker-compose logs --follow backend
docker-compose logs --follow oracle_verification
```

## Performance Considerations

### Log Volume

- **Backend**: ~100-500 logs/minute in production
- **Oracle Services**: ~50-200 logs/minute
- **Retention**: 30 days in Loki (configurable)

### Storage

- **Loki**: ~5-10GB per month
- **Grafana**: ~1GB
- **PostgreSQL**: Monitoring tables grow ~1MB/day

### Optimization

```bash
# Reduce log level in production
LOG_LEVEL=warn

# Increase Loki retention
# Edit logging/loki/loki.yml: retention_period: 30d

# Archive old logs to S3
# Configure Loki S3 backend
```

## Troubleshooting

### Logs Not Appearing in Grafana

```bash
# Check Promtail is running
docker-compose logs promtail

# Verify Loki is healthy
curl http://localhost:3100/ready

# Check Docker socket permissions
ls -la /var/run/docker.sock
```

### High Memory Usage

```bash
# Reduce Loki cache
# Edit logging/loki/loki.yml: cache_config.enable_fifocache: false

# Reduce log retention
# Edit logging/loki/loki.yml: retention_period: 7d
```

### Alerts Not Sending

```bash
# Verify webhook URL
echo $ADMIN_ALERT_WEBHOOK

# Test webhook
curl -X POST $ADMIN_ALERT_WEBHOOK \
  -H "Content-Type: application/json" \
  -d '{"text":"Test alert"}'

# Check backend logs
docker-compose logs backend | grep -i alert
```

## Best Practices

1. **Always include trace_id** for request tracing
2. **Redact secrets** automatically (handled by StructuredLogger)
3. **Use appropriate log levels** (don't log everything as info)
4. **Include context** for debugging (user_id, project_id, etc.)
5. **Monitor alert fatigue** (adjust thresholds as needed)
6. **Archive logs** for compliance (30+ days retention)
7. **Test alerts** regularly to ensure they work

## References

- [Loki Documentation](https://grafana.com/docs/loki/)
- [Grafana Dashboards](https://grafana.com/docs/grafana/latest/dashboards/)
- [Winston Logger](https://github.com/winstonjs/winston)
- [Structured Logging Best Practices](https://www.kartar.net/2015/12/structured-logging/)
