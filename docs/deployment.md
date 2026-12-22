# Deployment Guide

## Overview

The Carbon Ledger project uses GitHub Actions for continuous deployment.

## Environments

| Environment | URL | Purpose |
|-------------|-----|---------|
| Staging | staging.carbonledger.com | Pre-production testing |
| Production | carbonledger.com | Live production |

## Graceful Termination

Pods and containers stop without dropping requests:

1. SIGTERM arrives (pod deletion, rolling update, `docker stop`).
2. The backend immediately reports `503` on `/health/ready`, so load balancers and Kubernetes endpoints stop routing new traffic to it.
3. It stops accepting new connections and waits for in-flight requests to complete — up to `SHUTDOWN_DRAIN_TIMEOUT_MS` (default 30 s). Keep-alive sockets are closed so idle ones do not block the drain.
4. Nest lifecycle teardown then runs: Prisma disconnects, Redis quits, BullMQ workers close, and the HTTP server shuts down.
5. The process exits before the container grace period ends: `terminationGracePeriodSeconds: 35` in Kubernetes (`infra/kubernetes/backend-deployment.yaml`) and `stop_grace_period: 35s` in docker-compose.

If requests are still running when the drain window expires, their sockets are force-closed so shutdown still finishes within the grace period.

## Deployment Process

1. **Push to main** → Triggers workflow
2. **Tests** → Lint, unit tests, contract tests
3. **Build** → Docker images built and pushed
4. **Migrations** → Database migrations run
5. **Staging deploy** → Deploy to staging environment
6. **Production deploy** → Deploy to production (if staging succeeds)

### Image Tags and Digests

Production deployments never reference the `latest` tag. Every image is referenced by an immutable identifier — either a semver tag (for example `app:1.4.2`) or a digest (`app@sha256:...`) — so that a given deployment is reproducible and can be rolled back to an exact artifact.

The tag is injected at deploy time through the CI `IMAGE_TAG` environment variable, which the workflow sets from the release version or the commit SHA before rendering `docker-compose.prod.yml`:

```bash
# Set by CI at deploy time; never hardcode "latest"
export IMAGE_TAG="1.4.2"   # or the commit SHA / digest
docker compose -f docker-compose.prod.yml up -d
```

`docker-compose.prod.yml` references images as `app:${IMAGE_TAG}` so the value is always supplied by the pipeline.

A CI policy check rejects any change that reintroduces a `latest` tag in `docker-compose.prod.yml` or the Kubernetes manifests. If the check fails, the pipeline stops before deploying.

## Kubernetes Deployment

The manifests under `deploy/kubernetes` describe the full application stack. This section explains how to apply them manually, how configuration is injected, and how to verify and roll back a deployment.

### Prerequisites

Before applying the manifests, ensure you have:

- **kubectl** installed and configured for the target cluster (`kubectl config current-context` should point at the intended environment).
- **Cluster access** with permissions to create namespaces, deployments, services, secrets, and config maps.
- **Container images** built and pushed to the registry referenced by the manifests (see the build step above).
- **A namespace** for the environment. The manifests target the `carbonledger` namespace; create it first if it does not exist:

  ```bash
  kubectl create namespace carbonledger --dry-run=client -o yaml | kubectl apply -f -
  ```

- **Secrets prepared** (see [Secrets and ConfigMaps](#secrets-and-configmaps)) — database credentials, API keys, and other sensitive values must exist before the workloads start.

### Applying the Manifests

Apply the manifests in dependency order so that configuration and storage exist before the workloads that consume them:

1. **Namespace** (if not already created)
2. **ConfigMaps** — non-sensitive configuration
3. **Secrets** — sensitive configuration
4. **PersistentVolumeClaims** — storage for stateful components
5. **Services** — stable networking endpoints
6. **Deployments / StatefulSets** — the application workloads
7. **Ingress** — external routing

Apply each group in turn:

```bash
# 1. Namespace
kubectl apply -f deploy/kubernetes/namespace.yaml

# 2. ConfigMaps
kubectl apply -f deploy/kubernetes/configmap.yaml

# 3. Secrets (see below for how these are created)
kubectl apply -f deploy/kubernetes/secrets.yaml

# 4. Persistent storage
kubectl apply -f deploy/kubernetes/pvc.yaml

# 5. Services
kubectl apply -f deploy/kubernetes/services.yaml

# 6. Workloads
kubectl apply -f deploy/kubernetes/deployment.yaml

# 7. Ingress
kubectl apply -f deploy/kubernetes/ingress.yaml
```

Alternatively, apply the whole directory at once once the namespace and secrets exist. `kubectl apply` is idempotent, so re-running it is safe:

```bash
kubectl apply -f deploy/kubernetes/ -n carbonledger
```

### Secrets and ConfigMaps

Configuration is split into two kinds of objects:

- **ConfigMaps** hold non-sensitive settings such as log levels, feature flags, service URLs, and tuning parameters. They are safe to commit and review. ConfigMaps must not contain secrets — `DATABASE_URL`, `JWT_SECRET`, and any other credential belong in a Secret, never in a ConfigMap.
- **Secrets** hold sensitive values such as `DATABASE_URL`, `JWT_SECRET`, database passwords, API keys, and signing keys. They are stored base64-encoded and should **never** be committed with real values. Use placeholder values in the repository and inject real values at deploy time.

Secrets must be protected at rest. Either enable encryption at rest in the cluster using a KMS provider (configure `EncryptionConfiguration` with a KMS v2 provider on the API server), or use the External Secrets Operator to sync values from AWS Secrets Manager or Vault into Kubernetes Secrets. With External Secrets Operator, the manifests reference an `ExternalSecret` rather than a literal `Secret`:

```yaml
apiVersion: external-secrets.io/v1beta1
kind: ExternalSecret
metadata:
  name: carbonledger-secrets
  namespace: carbonledger
spec:
  refreshInterval: 1h
  secretStoreRef:
    name: aws-secrets-manager
    kind: ClusterSecretStore
  target:
    name: carbonledger-secrets
  data:
    - secretKey: DATABASE_URL
      remoteRef:
        key: carbonledger/production
        property: database_url
    - secretKey: JWT_SECRET
      remoteRef:
        key: carbonledger/production
        property: jwt_secret
```

Audit the ConfigMap whenever configuration changes and confirm no secret values have been added to it:

```bash
kubectl get configmap carbonledger-config -n carbonledger -o yaml
```

Both objects are consumed by the workloads in the same two ways:

- **As environment variables** via `envFrom` / `valueFrom`, so the application reads them as normal environment variables:

  ```yaml
  envFrom:
    - configMapRef:
        name: carbonledger-config
    - secretRef:
        name: carbonledger-secrets
  ```

- **As mounted files** via `volumes` / `volumeMounts`, for values that are better read from disk (for example TLS certificates or larger config files):

  ```yaml
  volumeMounts:
    - name: config
      mountPath: /etc/carbonledger
      readOnly: true
  ```

**Creating secrets securely.** Do not store real secret values in the repository. Create them from the command line or from a secret manager:

```bash
kubectl create secret generic carbonledger-secrets \
  --namespace carbonledger \
  --from-literal=DATABASE_URL='postgres://user:pass@host:5432/db' \
  --from-literal=API_KEY='...' \
  --dry-run=client -o yaml | kubectl apply -f -
```

After changing a ConfigMap or Secret, restart the affected workloads so they pick up the new values (environment variables are only read at container start):

```bash
kubectl rollout restart deployment/backend -n carbonledger
```

### Resource Requests, Limits, and Autoscaling

Every container in the backend Deployment declares `resources.requests` and `resources.limits` for both CPU and memory. Requests guarantee scheduling headroom; limits cap a runaway pod so it cannot consume the whole node. The values are derived from observed p95 usage in Prometheus and should be revisited when usage drifts:

```yaml
resources:
  requests:
    cpu: 250m
    memory: 512Mi
  limits:
    cpu: "1"
    memory: 1Gi
```

The `HorizontalPodAutoscaler` scales the backend on metrics rather than CPU alone, using the custom metrics exposed to Prometheus (for example requests per second):

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: backend
  namespace: carbonledger
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: backend
  minReplicas: 2
  maxReplicas: 10
  metrics:
    - type: Pods
      pods:
        metric:
          name: http_requests_per_second
        target:
          type: AverageValue
          averageValue: "100"
```

Limits should be validated under load before being tightened; watch for `OOMKilled` restarts and CPU throttling in `kubectl describe pod` and Prometheus.

### Verification

After applying the manifests, confirm the rollout succeeded and the pods are healthy:

```bash
# Check object status
kubectl get pods,svc,ingress -n carbonledger

# Wait for the deployment to finish rolling out
kubectl rollout status deployment/backend -n carbonledger

# Inspect a pod or deployment for events and configuration issues
kubectl describe deployment/backend -n carbonledger
kubectl describe pod -l app=carbonledger -n carbonledger

# Check application logs
kubectl logs -l app=carbonledger -n carbonledger
```

A healthy deployment shows all pods in `Running` state with `READY` containers, and `kubectl rollout status` reports the rollout as complete.

### Rollback

#### Automatic Rollback

If production deployment fails, the workflow automatically rolls back.

#### Manual Rollback

Rollbacks always target a specific, immutable image tag or digest — never `latest`:

```bash
# Rollback to previous version
./scripts/rollback.sh production

# Rollback to a specific version (semver tag, commit SHA, or digest)
./scripts/rollback.sh production 1.4.1
./scripts/rollback.sh production <commit-sha-or-digest>

kubectl logs -l app=carbonledger
kubectl rollout history deployment/backend
```

#### Kubernetes Rollback

Kubernetes keeps a revision history for each Deployment, so you can roll back without re-applying manifests:

```bash
# View the revision history
kubectl rollout history deployment/backend -n carbonledger

# Roll back to the previous revision
kubectl rollout undo deployment/backend -n carbonledger

# Roll back to a specific revision
kubectl rollout undo deployment/backend -n carbonledger --to-revision=3

# Confirm the rollback completed
kubectl rollout status deployment/backend -n carbonledger
```

If the change also touched ConfigMaps, Secrets, or other objects, roll back by re-applying the previous version of the manifests from version control:

```bash
# Check out the last known-good commit
git checkout <previous-good-commit> -- deploy/kubernetes/

# Re-apply the previous manifests
kubectl apply -f deploy/kubernetes/ -n carbonledger

# Restart workloads to pick up reverted configuration
kubectl rollout restart deployment/backend -n carbonledger
kubectl rollout status deployment/backend -n carbonledger
```

After any rollback, re-run the verification steps above to confirm the application is healthy.

## Terraform Remote Backend

Terraform state is stored remotely in S3 with DynamoDB state locking, so team members share a single source of truth and concurrent applies cannot corrupt state.

### Backend Setup

Create the state bucket and lock table once per environment (these are bootstrapped outside Terraform):

```bash
aws s3api create-bucket --bucket carbonledger-tfstate --region us-east-1
aws s3api put-bucket-versioning --bucket carbonledger-tfstate \
  --versioning-configuration Status=Enabled
aws dynamodb create-table \
  --table-name carbonledger-tflock \
  --attribute-definitions AttributeName=LockID,AttributeType=S \
  --key-schema AttributeName=LockID,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST
```

Configure the backend in `backend.hcl` (not committed with account-specific values):

```hcl
bucket         = "carbonledger-tfstate"
key            = "production/terraform.tfstate"
region         = "us-east-1"
dynamodb_table = "carbonledger-tflock"
encrypt        = true
```

### Initializing and Migrating State

Initialize Terraform against the remote backend:

```bash
terraform init -backend-config=backend.hcl
```

If state already exists locally, migrate it into the remote backend:

```bash
terraform init -backend-config=backend.hcl -migrate-state
```

Confirm the migration succeeded and that no local state remains:

```bash
terraform state list
ls terraform.tfstate   # should not exist after migration
```

State locking is enabled through the DynamoDB table; a second concurrent `terraform apply` will fail fast with a lock error rather than corrupting state.