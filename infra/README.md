# CarbonLedger Infrastructure

Terraform IaC for all CarbonLedger cloud resources. Closes #74 / #685.

## Structure

```
infra/
├── bootstrap/    # One-time: creates S3 state bucket + DynamoDB lock table
└── main/         # All application resources (compute, DB, Redis, S3, CloudWatch)
    ├── main.tf           – provider + remote backend
    ├── variables.tf      – input variables (all resource types + feature flags)
    ├── networking.tf     – VPC, subnets, routing
    ├── compute.tf        – EC2 app server + IAM role
    ├── database.tf       – RDS PostgreSQL
    ├── redis.tf          – ElastiCache Redis HA (3-node Sentinel)
    ├── storage.tf        – S3 assets, DB backups, IPFS backup buckets
    ├── cloudwatch.tf     – CloudWatch log groups + metric alarms
    ├── backend.hcl       – remote state config (fill in account ID)
    ├── staging.tfvars    – staging workspace sizing
    └── production.tfvars – production workspace sizing
```

---

## Environment Parity Policy

> **Rule:** Staging and production provision the **same resource types**.
> The only allowed differences are instance/node **sizes** and **retention periods**.

This prevents the class of bugs where something works in production but fails
to reproduce in staging due to a missing service.

### Allowed differences (staging vs. production)

| Resource | Staging | Production |
|---|---|---|
| EC2 app server | t3.small | t3.medium |
| RDS PostgreSQL 16 | db.t3.micro | db.t3.small |
| ElastiCache Redis 7 | cache.t3.micro | cache.t3.small |
| CloudWatch log retention | 30 days | 90 days |
| Redis in-transit TLS | false | true |

### NOT allowed differences

| Feature | Both environments |
|---|---|
| Redis HA topology | 3-node Sentinel (`enable_redis_sentinel = true`) |
| S3 IPFS backup bucket | ✓ provisioned |
| S3 DB backup bucket | ✓ provisioned |
| CloudWatch log groups | ✓ backend, frontend, oracle, nginx, contracts |
| CloudWatch alarms | ✓ CPU, storage, Redis evictions, error rate |
| RDS Multi-AZ | ✓ (see database.tf) |

---

## First-time Setup

### 1. Bootstrap remote state

```bash
cd infra/bootstrap
terraform init
terraform apply -var="aws_account_id=<YOUR_ACCOUNT_ID>"
```

Note the `state_bucket` and `lock_table` outputs.

### 2. Fill in backend.hcl

Edit `infra/main/backend.hcl` and replace `<ACCOUNT_ID>` with your AWS account ID.

### 3. Init with remote backend

```bash
cd infra/main
terraform init -backend-config=backend.hcl
```

### 4. Migrate existing local state

If you previously applied Terraform with local state (`terraform.tfstate` in
`infra/main/`), migrate it into the S3 backend once:

```bash
cd infra/main
terraform init -migrate-state -backend-config=backend.hcl
```

Terraform prompts to copy the existing local state to the remote backend;
answer `yes`. Verify the migration with `terraform state list` and confirm the
local `terraform.tfstate` / `terraform.tfstate.backup` files are no longer
needed (keep a copy until the remote state is verified, then delete them).

---

## Remote State Backend

State is stored remotely in **S3** with **DynamoDB** state locking, so team
members share a single source of truth and concurrent applies cannot corrupt
state.

| Setting | Value |
|---|---|
| Backend | `s3` |
| State bucket | created by `infra/bootstrap` (e.g. `carbonledger-terraform-state-<ACCOUNT_ID>`) |
| State key | `carbonledger/<workspace>/terraform.tfstate` |
| DynamoDB lock table | created by `infra/bootstrap` (e.g. `carbonledger-terraform-locks`) |
| Encryption | SSE-S3 / SSE-KMS on the state bucket |
| Versioning | enabled on the state bucket |

The backend block lives in `infra/main/main.tf`; account-specific values are
supplied via `infra/main/backend.hcl`:

```hcl
bucket         = "carbonledger-terraform-state-<ACCOUNT_ID>"
key            = "carbonledger/terraform.tfstate"
region         = "us-east-1"
dynamodb_table = "carbonledger-terraform-locks"
encrypt        = true
```

`terraform init -backend-config=backend.hcl` is required for every new clone
and after any change to `backend.hcl`. Never commit `backend.hcl` with real
account IDs if the repository is public — use a local override or CI secret.

---

## Kubernetes Secrets

Sensitive values (`DATABASE_URL`, `JWT_SECRET`, and any other credentials) must
**not** be stored in ConfigMaps. ConfigMaps are plaintext and readable by anyone
with cluster read access.

- Application secrets are stored in Kubernetes `Secret` objects and injected
  into the backend Deployment via `envFrom` / `secretKeyRef`.
- Secrets are encrypted at rest using the cluster's **KMS provider**
  (`EncryptionConfiguration` with `aescbc`/`kms` on the API server), so etcd
  data is not readable without KMS access.
- Alternatively (preferred for multi-cluster setups), use the **External
  Secrets Operator** to sync from AWS Secrets Manager or HashiCorp Vault into
  Kubernetes Secrets, with automatic rotation.
- ConfigMaps are audited to ensure no secret material remains; only non-sensitive
  configuration (log level, feature flags, public endpoints) belongs there.

Example:

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: carbonledger-backend-secrets
type: Opaque
stringData:
  DATABASE_URL: "postgres://..."
  JWT_SECRET: "..."
```

---

## Backend Deployment Resources & Autoscaling

The backend Deployment sets explicit `resources.requests` and
`resources.limits` on every container so a runaway pod cannot exhaust node
resources. Values are derived from observed **p95** usage in Prometheus and
should be revisited after load testing.

```yaml
resources:
  requests:
    cpu: "250m"
    memory: "256Mi"
  limits:
    cpu: "1000m"
    memory: "512Mi"
```

The `HorizontalPodAutoscaler` scales on metrics (CPU utilization and/or custom
Prometheus metrics) rather than static replica counts:

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: carbonledger-backend
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: carbonledger-backend
  minReplicas: 2
  maxReplicas: 10
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
```

Limits must be validated under load (e.g. k6/Locust) before promoting to
production; adjust requests/limits and HPA targets based on the results.

---

## Deploying

```bash
# Staging
terraform workspace new staging   # first time only
terraform workspace select staging
terraform apply -var-file=staging.tfvars \
  -var="db_username=carbonledger" \
  -var="db_password=<SECRET>"

# Production
terraform workspace new production   # first time only
terraform workspace select production
terraform apply -var-file=production.tfvars \
  -var="db_username=carbonledger" \
  -var="db_password=<SECRET>"
```

---

## CI — Terraform plan review

Any same-repository PR that touches `infra/` triggers the `Terraform Plan`
workflow, which runs a plan for both workspaces and adds the rendered plans to
the GitHub Actions job summaries. Fork PRs run formatting and validation without
AWS credentials. For an apply, dispatch the workflow from `main`; the plan is
created first and the selected environment's required reviewers must approve
the apply job. The exact saved plan is applied, and artifacts expire after one
day.

Example PR comment:

```
### Terraform Plan — staging
Plan: 2 to add, 1 to change, 0 to destroy.

### Terraform Plan — production  
Plan: 2 to add, 1 to change, 0 to destroy.
```

---

## Drift Check

```bash
# Check for drift (should always show "No changes" on a clean deploy)
terraform plan -var-file=staging.tfvars    -var="db_username=x" -var="db_password=x"
terraform plan -var-file=production.tfvars -var="db_username=x" -var="db_password=x"
```

---

## Resources Provisioned

| Resource | Staging | Production |
|---|---|---|
| EC2 app server | t3.small | t3.medium |
| RDS PostgreSQL 16 | db.t3.micro | db.t3.small |
| ElastiCache Redis 7 (3-node HA) | cache.t3.micro | cache.t3.small |
| S3 assets bucket | ✓ | ✓ |
| S3 DB backups bucket | ✓ | ✓ |
| S3 IPFS backup bucket | ✓ | ✓ |
| CloudWatch log groups (5) | ✓ | ✓ |
| CloudWatch metric alarms (6) | ✓ | ✓ |
| SNS alarm topic | ✓ | ✓ |
| S3 state bucket | shared | shared |
| DynamoDB lock table | shared | shared |

All resources are tagged with `Project=carbonledger`, `Environment=<workspace>`, `ManagedBy=terraform`.

---

## Redis HA Details

Both environments provision a **3-node Redis Sentinel cluster** via ElastiCache:

```
┌─────────────────────────────────────────────┐
│  ElastiCache Replication Group              │
│                                             │
│  Primary (AZ-a)  ──replication──▶  Replica (AZ-b)  │
│                  ──replication──▶  Replica (AZ-c)  │
│                                             │
│  automatic_failover_enabled = true          │
│  multi_az_enabled = true                    │
│  num_cache_clusters = 3                     │
└─────────────────────────────────────────────┘
```

With 3 nodes, ElastiCache can promote a replica to primary even if one AZ is lost,
achieving the same HA guarantee as a standalone Redis Sentinel deployment.

The `enable_redis_sentinel` variable defaults to `true` and **must not be set to
`false` in either staging or production** to maintain environment parity.

---

## CloudWatch Log Groups

| Group | Source |
|---|---|
| `/carbonledger/<env>/backend` | NestJS backend (Pino JSON → CloudWatch agent) |
| `/carbonledger/<env>/frontend` | Next.js (stdout) |
| `/carbonledger/<env>/oracle` | Python oracle services |
| `/carbonledger/<env>/nginx` | Nginx access + error logs |
| `/carbonledger/<env>/contracts` | Stellar contract event indexer |

Configure the CloudWatch agent on the EC2 instance to ship logs to these groups.
See `scripts/setup-cloudwatch.sh` for the agent configuration (now superseded by
Terraform for resource provisioning; the script handles agent installation).

---

## CloudWatch Alarms

| Alarm | Threshold | Action |
|---|---|---|
| EC2 CPU high | > 80% for 5 min | SNS → email |
| RDS CPU high | > 80% for 5 min | SNS → email |
| RDS free storage low | < 2 GiB | SNS → email |
| Redis CPU high | > 70% for 5 min | SNS → email |
| Redis evictions | > 0 | SNS → email |
| Backend error rate high | > 10 errors/5 min | SNS → email |

Set `cloudwatch_alarm_email` in the relevant `.tfvars` to receive email alerts.
