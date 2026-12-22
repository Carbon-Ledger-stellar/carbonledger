# Kubernetes manifests

## Graceful termination

`backend-deployment.yaml` runs the NestJS API with graceful termination:

| Setting | Value | Why |
|---------|-------|-----|
| `terminationGracePeriodSeconds` | 35 | Must exceed the backend drain window (30 s) plus teardown time. |
| `SHUTDOWN_DRAIN_TIMEOUT_MS` | 30000 | Backend waits up to 30 s for in-flight requests after SIGTERM. |
| `preStop` sleep | 5 s | Lets endpoints controllers deregister the pod before SIGTERM. |
| Readiness probe | `/health/ready` | Reports 503 immediately when the drain starts, so no new traffic is routed. |
| Liveness probe | `/health` | Keeps reporting OK while requests drain. |

Shutdown sequence inside the container: SIGTERM → stop accepting connections → drain in-flight requests (≤ 30 s) → Nest lifecycle teardown (`onModuleDestroy`: Prisma `$disconnect()`, Redis `quit()`; `onApplicationShutdown`: BullMQ worker close) → HTTP server closed → exit.

Apply with:

```bash
kubectl apply -f infra/kubernetes/backend-deployment.yaml
```

The image reference and the `carbonledger-backend-env` Secret (holding `DATABASE_URL`, `JWT_SECRET`, Stellar endpoints, etc.) must be supplied by your CD pipeline.
