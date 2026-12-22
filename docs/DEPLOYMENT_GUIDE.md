# CarbonLedger Deployment Guide

This guide covers deployment procedures for all CarbonLedger environments, including the new staging environment and enhanced log aggregation system.

## Table of Contents

1. [Environment Overview](#environment-overview)
2. [Staging Environment Setup](#staging-environment-setup)
3. [Log Aggregation System](#log-aggregation-system)
4. [Deployment Workflows](#deployment-workflows)
5. [Kubernetes Manifests](#kubernetes-manifests)
6. [Monitoring and Alerting](#monitoring-and-alerting)
7. [Troubleshooting](#troubleshooting)

## Environment Overview

CarbonLedger supports multiple deployment environments:

- **Development**: Local development with hot reloading
- **Staging**: Pre-production testing on Stellar testnet with separate contracts
- **Testnet**: Shared testing environment on Stellar testnet
- **Production**: Live environment on Stellar mainnet

### Environment Separation

Each environment uses:
- Separate PostgreSQL databases
- Isolated contract instances (even on the same Stellar network)
- Environment-specific configuration
- Dedicated monitoring and logging

## Staging Environment Setup

The staging environment provides isolated testing without affecting the shared testnet environment.

### Prerequisites

1. **Server Requirements**:
   - Ubuntu 20.04+ or similar Linux distribution
   - Docker 20.10+ and Docker Compose v2
   - 4GB+ RAM, 50GB+ storage
   - SSL certificates for HTTPS endpoints

2. **Required Secrets**:
   - Staging-specific Stellar keypairs
   - Separate contract addresses deployed to testnet
   - Database credentials
   - JWT secrets

### Configuration Files

1. **Environment Variables**: Copy `.env.staging.example` to `.env.staging` and fill in values:
   ```bash
   cp .env.staging.example .env.staging
   # Edit .env.staging with staging-specific values
   ```

2. **Docker Compose**: Use the staging overlay:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.staging.yml up -d
   ```

### Staging Deployment Process

1. **Initial Setup**:
   ```bash
   # Clone repository
   git clone https://github.com/dev-fatima-24/carbonledger.git
   cd carbonledger
   
   # Checkout staging branch
   git checkout develop
   
   # Configure environment
   cp .env.staging.example .env.staging
   # Edit .env.staging with your values
   
   # Deploy contracts to testnet (separate instances)
   cd contracts
   ./deploy-staging.sh  # Creates separate contract instances
   
   # Update .env.staging with new contract addresses
   ```

2. **Deploy Services**:
   ```bash
   # Pull latest images
   docker compose -f docker-compose.yml -f docker-compose.staging.yml pull
   
   # Start services
   docker compose -f docker-compose.yml -f docker-compose.staging.yml up -d
   
   # Run database migrations
   docker compose -f docker-compose.yml -f docker-compose.staging.yml \
     exec backend npx prisma migrate deploy
   
   # Seed staging database
   docker compose -f docker-compose.yml -f docker-compose.staging.yml \
     exec backend npx ts-node prisma/seed-staging.ts
   ```

3. **Verify Deployment**:
   ```bash
   # Check service health
   curl https://staging-api.carbonledger.com/health
   curl https://staging.carbonledger.com
   
   # Verify contract addresses
   curl https://staging-api.carbonledger.com/api/v1/health | jq '.contracts'
   ```

### GitHub Actions Staging Workflow

The staging deployment is automated via GitHub Actions:

- **Trigger**: Push to `develop` branch
- **Process**: 
  1. Run full test suite
  2. Build and push Docker images
  3. Deploy to staging server via SSH
  4. Run smoke tests
  5. Deploy Storybook

**Required GitHub Secrets**:
```
STAGING_SSH_HOST=staging.carbonledger.com
STAGING_SSH_USER=deploy
STAGING_SSH_KEY=<private_key>
STAGING_URL=https://staging.carbonledger.com
STAGING_API_URL=https://staging-api.carbonledger.com/api/v1
STORYBOOK_STAGING_URL=https://storybook-staging.carbonledger.com
STAGING_REGISTRY_CONTRACT_ID=<contract_id>
STAGING_CREDIT_CONTRACT_ID=<contract_id>
STAGING_MARKETPLACE_CONTRACT_ID=<contract_id>
STAGING_ORACLE_CONTRACT_ID=<contract_id>
STAGING_USDC_CONTRACT_ID=<contract_id>
```

## Log Aggregation System

The enhanced log aggregation system provides centralized logging, search capabilities, and alerting.

### Architecture

- **Loki**: Log storage and indexing
- **Promtail**: Log collection from Docker containers
- **Grafana**: Visualization, dashboards, and alerting
- **Docker Logging Driver**: JSON structured logging

### Features

1. **Centralized Storage**: All service logs in one location
2. **Searchable by**:
   - Service name
   - Log level (error, warn, info, debug)
   - Correlation ID
   - Time range
   - Custom fields (user_id, request_id, etc.)

3. **30-Day Retention**: Automatic log cleanup after 30 days
4. **Real-time Alerting**: Alerts on error patterns
5. **Correlation Tracking**: Request tracing across services

### Log Format

Services should emit structured JSON logs:

```json
{
  "timestamp": "2024-05-29T10:30:00.123Z",
  "level": "error",
  "service": "backend",
  "message": "Database connection failed",
  "correlationId": "req_abc123",
  "userId": "user_456",
  "context": {
    "method": "POST",
    "endpoint": "/api/v1/projects",
    "duration_ms": 1250
  }
}
```

### Querying Logs

**Grafana LogQL Examples**:

```logql
# All error logs in last hour
{service=~".+"} | json | level="error"

# Backend errors with correlation ID
{service="backend"} | json | level="error" | correlation_id != ""

# Database connection errors across all services
{service=~".+"} | json | message=~".*database.*connection.*"

# High-latency requests (>5 seconds)
{service="backend"} | json | duration_ms > 5000

# Logs for specific user session
{service=~".+"} | json | user_id="user_123"

# Error rate by service (last 5 minutes)
sum by (service) (count_over_time({service=~".+"} | json | level="error" [5m]))
```

### Alerting Rules

**Configured Alerts**:

1. **High Error Rate**: >10 errors/minute across all services
2. **Service-Specific Errors**: Backend service errors
3. **Oracle Health**: Oracle service degradation
4. **Database Issues**: Connection/query problems

**Alert Destinations**:
- Slack/Discord webhooks
- Email notifications
- PagerDuty integration (production)

### Accessing Logs

1. **Grafana Dashboard**: https://grafana.carbonledger.com
   - Username: admin
   - Password: (from GRAFANA_PASSWORD env var)

2. **Direct Loki API**:
   ```bash
   # Query API directly
   curl -G -s "http://loki:3100/loki/api/v1/query_range" \
     --data-urlencode 'query={service="backend"}' \
     --data-urlencode 'start=2024-05-29T10:00:00Z' \
     --data-urlencode 'end=2024-05-29T11:00:00Z'
   ```

## Deployment Workflows

### Staging Deployment

### Canary and Blue-Green Release Strategy

Backend releases use a canary deployment on staging and production:

1. Apply the immutable SHA-tagged backend image as `backend-canary`.
2. Route 5% of traffic to the canary and observe readiness plus 5xx, latency,
   and application metrics.
3. Promote through 25%, 50%, and 100% only if every metrics gate passes.
4. When 100% passes, replace the stable backend without sending traffic to it
   (the canary remains the traffic-bearing deployment), then set canary traffic
   to 0% and retain the stable revision.

The Kubernetes stable backend uses `Recreate`; it is never mixed in-place with
a newer image during a rollout. NGINX ingress controls canary weight, and
`backend-canary` has its own readiness and liveness probes.

#### Zero-5xx staging gate

The staging canary must pass health checks and the automated metrics gate:

```bash
kubectl apply -f deploy/kubernetes/canary-pause.yaml
kubectl rollout status deployment/backend-canary -n carbonledger --timeout=5m
kubectl annotate ingress backend-canary -n carbonledger \
  nginx.ingress.kubernetes.io/canary-weight=5 --overwrite
curl --fail https://staging.carbonledger.com/health
node scripts/canary-rollout.js 5
```

A deploy is rejected if any 5xx/health gate fails. The staging Compose overlay
also defines an isolated `backend-canary` service for direct canary health
tests.

#### Rollback

Rollback is a traffic first, revision second operation:

```bash
./scripts/rollback.sh production
# or: NAMESPACE=carbonledger ROLLBACK_TIMEOUT=300s ./scripts/rollback.sh staging
```

The script immediately sets canary weight to 0 and scales the canary to zero,
then executes `kubectl rollout undo backend` and waits at most five minutes.

Manual emergency rollback:

```bash
kubectl annotate ingress backend-canary -n carbonledger \
  nginx.ingress.kubernetes.io/canary-weight=0 --overwrite
kubectl scale deployment backend-canary -n carbonledger --replicas=0
kubectl rollout undo deployment/backend -n carbonledger
kubectl rollout status deployment/backend -n carbonledger --timeout=300s
```

```mermaid
graph TD
    A[Push to develop] --> B[GitHub Actions Trigger]
    B --> C[Run Tests]
    C --> D[Build Images]
    D --> E[Deploy to Staging]
    E --> F[Run Migrations]
    F --> G[Smoke Tests]
    G --> H[Deploy Storybook]
```

### Production Deployment

```mermaid
graph TD
    A[Create Release] --> B[Manual Approval]
    B --> C[Build Production Images]
    C --> D[Blue-Green Deployment]
    D --> E[Health Checks]
    E --> F[Switch Traffic]
    F --> G[Monitor Metrics]
```

## Kubernetes Manifests

The production and staging clusters run from the manifests in
[`deploy/kubernetes/`](../deploy/kubernetes/). Everything lives in the
`carbonledger` namespace. This section explains what each manifest does,
what it needs first, the order to apply them in, and how to roll each one back.

### Cluster prerequisites

None of the manifests creates these. Set them up before applying anything:

| Prerequisite | Why it is needed | How to set it up |
|--------------|------------------|------------------|
| `carbonledger` namespace | Every manifest hard-codes `namespace: carbonledger` | `kubectl create namespace carbonledger` |
| `db-secret` Secret | PgBouncer, backend, canary and indexer read database credentials from it. Keys: `host` (Postgres/RDS endpoint), `username`, `password` and `url` (a full `postgresql://` URL for the indexer, which connects directly) | See the command below |
| Redis reachable as `redis:6379` | Backend, canary and indexer use `REDIS_URL=redis://redis:6379`, and none of these manifests creates Redis. Either point an `ExternalName` Service at ElastiCache or install Redis as a Service named `redis` | `kubectl create service externalname redis -n carbonledger --external-name <elasticache-endpoint>` |
| PostgreSQL | Provisioned by Terraform ([`infra/main/database.tf`](../infra/main/database.tf)). Its endpoint goes in `db-secret.host` | n/a |
| ingress-nginx controller | `ingress.yaml` and the canary Ingress use `ingressClassName: nginx` and NGINX canary annotations | [ingress-nginx install guide](https://kubernetes.github.io/ingress-nginx/deploy/) |
| cert-manager with a `letsencrypt-prod` ClusterIssuer | Both Ingresses request the `carbonledger-tls` certificate through `cert-manager.io/cluster-issuer: letsencrypt-prod` | [cert-manager install guide](https://cert-manager.io/docs/installation/) |
| metrics-server | Required by the canary HorizontalPodAutoscaler | [metrics-server install guide](https://github.com/kubernetes-sigs/metrics-server#installation) |
| Pull access to `ghcr.io/carbon-ledger-stellar/carbonledger/*` | Backend, frontend and indexer images | Add an `imagePullSecret` if the packages are private |

Create the database Secret. Never commit real values:

```bash
kubectl create secret generic db-secret -n carbonledger \
  --from-literal=host=<postgres-host> \
  --from-literal=username=<db-user> \
  --from-literal=password=<db-password> \
  --from-literal=url='postgresql://<db-user>:<db-password>@<postgres-host>:5432/carbonledger'
```

### What each manifest does

| Manifest | Resources | Purpose | Depends on |
|----------|-----------|---------|------------|
| [`pgbouncer.yaml`](../deploy/kubernetes/pgbouncer.yaml) | ConfigMap `pgbouncer-config`, Deployment `pgbouncer` (2 replicas plus a Prometheus exporter sidecar), Service `pgbouncer:5432`, PDB `pgbouncer-pdb` | Connection pooler in transaction mode. Backend pods connect to `pgbouncer:5432` instead of Postgres, which keeps server-side connections below `max_connections`. An init container builds `userlist.txt` from `db-secret` | `db-secret` (`host`, `username`, `password`), PostgreSQL |
| [`backend.yaml`](../deploy/kubernetes/backend.yaml) | Deployment `backend` (3 replicas, `Recreate`), Service `backend:80 → 3000` | Stable NestJS API. `DATABASE_URL` points at `pgbouncer`, and the probes call `/health` | `pgbouncer` Service, `db-secret` (`username`, `password`), Redis |
| [`indexer.yaml`](../deploy/kubernetes/indexer.yaml) | Deployment `indexer` (1 replica, `Recreate`), Service `indexer-service:3001` | Reads Soroban contract events and writes them to PostgreSQL. It runs one replica so two indexers never process the same ledgers. `Recreate` stops the old pod before the new one starts. The liveness probe restarts the pod if the indexer loop stalls | `db-secret` (`url`), Redis, PostgreSQL |
| [`frontend.yaml`](../deploy/kubernetes/frontend.yaml) | Deployment `frontend` (2 replicas, rolling update with `maxUnavailable: 0`), Service `frontend:80 → 3000` | Next.js web app. It calls the API at `https://api.carbonledger.com` | Nothing, to start. To work, it needs the backend reachable through the Ingress |
| [`pdb.yaml`](../deploy/kubernetes/pdb.yaml) | PDBs `backend-pdb` (`minAvailable: 2`) and `frontend-pdb` (`minAvailable: 1`) | Limits voluntary evictions such as node drains and cluster upgrades, so the backend and frontend keep a safe number of pods. CI ([`pdb-validation.yml`](../.github/workflows/pdb-validation.yml)) checks that `replicas > minAvailable` | `backend` and `frontend` Deployments (it selects their pods by label) |
| [`ingress.yaml`](../deploy/kubernetes/ingress.yaml) | Ingress `carbonledger` | Public routing with TLS. `carbonledger.com` and `www.carbonledger.com` go to `frontend`; `api.carbonledger.com` goes to `backend` | `frontend` and `backend` Services, ingress-nginx, cert-manager |
| [`canary-pause.yaml`](../deploy/kubernetes/canary-pause.yaml) | Deployment `backend-canary`, Service `backend-canary`, canary Ingress `backend-canary` (NGINX `canary-weight`), PDB `backend-canary-pdb`, HPA `backend-canary-hpa` (1–10 replicas at 70% CPU) | Used only during a release. It runs a new backend image beside the stable one and sends a percentage of `api.carbonledger.com` traffic to it. See [Canary and Blue-Green Release Strategy](#canary-and-blue-green-release-strategy) | Everything above, especially the `carbonledger` Ingress for the same host, plus metrics-server |

> **Note:** the stable `backend` Service selects `app: carbonledger, component: backend`. Canary pods have those labels too, plus `track: canary`. So while a canary is running, the stable Service also sends some requests to canary pods. Keep this in mind when you compare canary and stable metrics.

### Apply order

On a new cluster, apply the manifests in this order. Each step waits for the previous one to become healthy.

```bash
NS=carbonledger

# 0. Prerequisites: namespace, db-secret, Redis (see above)

# 1. Connection pooler: the backend cannot reach the database without it
kubectl apply -f deploy/kubernetes/pgbouncer.yaml
kubectl rollout status deployment/pgbouncer -n $NS --timeout=5m

# 2. Stable backend API
kubectl apply -f deploy/kubernetes/backend.yaml
kubectl rollout status deployment/backend -n $NS --timeout=5m

# 3. Event indexer (independent of the backend; needs only the database)
kubectl apply -f deploy/kubernetes/indexer.yaml
kubectl rollout status deployment/indexer -n $NS --timeout=5m

# 4. Frontend
kubectl apply -f deploy/kubernetes/frontend.yaml
kubectl rollout status deployment/frontend -n $NS --timeout=5m

# 5. Disruption budgets, once the pods they protect exist
kubectl apply -f deploy/kubernetes/pdb.yaml
kubectl get pdb -n $NS            # ALLOWED DISRUPTIONS should be >= 1

# 6. Public Ingress last, once every backing Service has ready endpoints
kubectl apply -f deploy/kubernetes/ingress.yaml
kubectl get certificate -n $NS -w # wait until carbonledger-tls is Ready

# 7. Only during a backend release: deploy/kubernetes/canary-pause.yaml
```

Why this order:

1. **PgBouncer first.** The backend's `DATABASE_URL` points at `pgbouncer:5432`, and its `/health` endpoint doesn't check the database. If PgBouncer is missing, backend pods report healthy but every query fails.
2. **Backend before frontend.** The frontend starts without the backend, but its API calls fail until the backend is up. With the backend started first, the frontend works as soon as it is ready.
3. **Indexer is independent.** It connects straight to Postgres using `db-secret.url`, so it can go anywhere after the prerequisites. Applying it on its own step makes a failure easy to trace to it.
4. **PDBs after workloads.** A PDB that matches no pods does nothing. Applying it once the Deployments exist lets you check right away that `ALLOWED DISRUPTIONS` is at least 1.
5. **Ingress last.** Users don't hit hostnames that return 503 while the backends start, and cert-manager's HTTP-01 challenge reaches a working ingress.
6. **Canary only at release time.** `canary-pause.yaml` adds a canary Ingress for `api.carbonledger.com`. ingress-nginx needs the main Ingress for that host to exist first.

To **update** an existing cluster, apply only the manifest that changed. Other workloads reach it through its Service name, so nothing else needs re-applying.

> **Single-node clusters (kind, minikube):** `pgbouncer` has a `topologySpreadConstraint` with `whenUnsatisfiable: DoNotSchedule`, so on one node its second replica stays `Pending`. For local testing, scale it to 1: `kubectl scale deployment/pgbouncer -n carbonledger --replicas=1`.

### Rollback by manifest

Kubernetes keeps earlier ReplicaSets for each Deployment, so `kubectl rollout undo` restores the previous pod template (image, env and probes). ConfigMaps, Services, Ingresses and PDBs have no revision history. Roll those back by re-applying the previous version of the file from git:

```bash
# Re-apply a manifest as it was at the last good commit
git show <last-good-sha>:deploy/kubernetes/<file>.yaml | kubectl apply -f -
```

| Manifest | Rollback procedure | Notes |
|----------|--------------------|-------|
| `pgbouncer.yaml` | For a Deployment change: `kubectl rollout undo deployment/pgbouncer -n carbonledger`. For a pool-settings (ConfigMap) change: re-apply the previous file from git, then run `kubectl rollout restart deployment/pgbouncer -n carbonledger`. PgBouncer reads `pgbouncer.ini` only when it starts | A restart drops open client connections. The backend reconnects, but in-flight transactions fail, so restart outside peak hours. After rotating `db-secret`, restart PgBouncer so the init container regenerates `userlist.txt` |
| `backend.yaml` | Run `./scripts/rollback.sh production`. It sets canary traffic to 0, scales the canary to 0, then runs `kubectl rollout undo deployment/backend`. Without a canary, run `kubectl rollout undo deployment/backend -n carbonledger`, then `kubectl rollout status deployment/backend -n carbonledger --timeout=300s` | The strategy is `Recreate`, so the API is briefly unavailable during the undo. If the bad release ran a migration that isn't backward-compatible, roll back the schema first (see [zero-downtime-migrations.md](zero-downtime-migrations.md)) |
| `indexer.yaml` | `kubectl rollout undo deployment/indexer -n carbonledger` | To confirm it is processing events again, check `kubectl logs deployment/indexer -n carbonledger` |
| `frontend.yaml` | `kubectl rollout undo deployment/frontend -n carbonledger` | No downtime: it's a rolling update with `maxUnavailable: 0` |
| `pdb.yaml` | Re-apply the previous file from git. If a PDB blocks an urgent node drain, delete it for the drain (`kubectl delete pdb backend-pdb -n carbonledger`) and re-apply it afterwards | Don't leave the cluster without PDBs. Re-apply `pdb.yaml` as soon as the drain finishes |
| `ingress.yaml` | Re-apply the previous file from git | ingress-nginx reloads within seconds. If the TLS hosts changed, check `kubectl get certificate -n carbonledger` |
| `canary-pause.yaml` | Run `kubectl annotate ingress backend-canary -n carbonledger nginx.ingress.kubernetes.io/canary-weight=0 --overwrite`, then `kubectl scale deployment backend-canary -n carbonledger --replicas=0`. `scripts/rollback.sh` runs both. To remove the canary entirely: `kubectl delete -f deploy/kubernetes/canary-pause.yaml` | Set the weight to 0 **before** scaling down. Otherwise NGINX briefly routes canary traffic to a Service with no endpoints, which returns 503s |

To see what a rollback would restore before you run it:

```bash
kubectl rollout history deployment/<name> -n carbonledger
kubectl rollout history deployment/<name> -n carbonledger --revision=<n>
```

### Validation

The [Kubernetes Manifests workflow](../.github/workflows/k8s-manifests.yml) tests this guide whenever `deploy/kubernetes/` changes. It creates a fresh [kind](https://kind.sigs.k8s.io/) cluster and the prerequisites, applies each manifest in the order above, and checks that every resource the tables list was created. This catches schema errors, wrong API versions, wrong names and ordering mistakes. It doesn't wait for pods to become ready, because the images need registry credentials and a real database.

## Monitoring and Alerting

### Key Metrics

1. **Application Health**:
   - Service uptime
   - Response times
   - Error rates
   - Database connection pool usage

2. **Business Metrics**:
   - Carbon credit transactions
   - Oracle price updates
   - User registrations
   - Project verifications

3. **Infrastructure**:
   - CPU/Memory usage
   - Disk space
   - Network I/O
   - Container restarts

### Alert Thresholds

| Metric | Warning | Critical |
|--------|---------|----------|
| Error Rate | >5/min | >10/min |
| Response Time | >2s | >5s |
| CPU Usage | >70% | >90% |
| Memory Usage | >80% | >95% |
| Disk Space | >80% | >95% |

## Troubleshooting

### Common Issues

1. **Service Won't Start**:
   ```bash
   # Check logs
   docker compose logs <service_name>
   
   # Check health
   docker compose ps
   
   # Restart service
   docker compose restart <service_name>
   ```

2. **Database Connection Issues**:
   ```bash
   # Check PostgreSQL logs
   docker compose logs postgres
   
   # Test connection
   docker compose exec backend npx prisma db pull
   
   # Check connection pool
   curl http://localhost:3001/health/db
   ```

3. **Log Aggregation Issues**:
   ```bash
   # Check Loki status
   curl http://localhost:3100/ready
   
   # Check Promtail logs
   docker compose logs promtail
   
   # Verify log ingestion
   curl -G "http://localhost:3100/loki/api/v1/query" \
     --data-urlencode 'query={service="backend"}'
   ```

4. **Contract Deployment Issues**:
   ```bash
   # Check Stellar network status
   curl https://horizon-testnet.stellar.org/
   
   # Verify contract addresses
   soroban contract invoke --id <contract_id> --source <keypair> -- --help
   
   # Check oracle service logs
   docker compose logs oracle_verification
   ```

### Log Analysis

**Finding Root Causes**:

1. **Use Correlation IDs**: Track requests across services
2. **Check Error Context**: Look for stack traces and error codes
3. **Monitor Resource Usage**: CPU/memory spikes during errors
4. **Verify External Dependencies**: Stellar network, IPFS, APIs

**Performance Issues**:

1. **Database Queries**: Check slow query logs
2. **API Response Times**: Monitor endpoint latency
3. **Memory Leaks**: Watch for gradual memory increases
4. **Connection Pools**: Monitor database connection usage

### Emergency Procedures

1. **Service Outage**:
   - Check service health endpoints
   - Review recent deployments
   - Check resource usage
   - Scale services if needed
   - Rollback if necessary

2. **Data Issues**:
   - Stop affected services
   - Create database backup
   - Investigate data corruption
   - Restore from backup if needed
   - Resume services

3. **Security Incident**:
   - Isolate affected systems
   - Review access logs
   - Rotate compromised credentials
   - Update security configurations
   - Monitor for further issues

## Support and Maintenance

### Regular Tasks

1. **Daily**:
   - Check service health
   - Review error logs
   - Monitor resource usage

2. **Weekly**:
   - Update dependencies
   - Review security alerts
   - Backup verification

3. **Monthly**:
   - Security patches
   - Performance optimization
   - Capacity planning

### Contact Information

- **Development Team**: dev@carbonledger.com
- **DevOps/Infrastructure**: devops@carbonledger.com
- **Security Issues**: security@carbonledger.com
- **Emergency Hotline**: +1-XXX-XXX-XXXX

---

*Last Updated: May 29, 2026*
*Version: 2.0.0*