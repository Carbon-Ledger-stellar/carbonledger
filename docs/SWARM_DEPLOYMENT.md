# Docker Swarm Deployment Notes

CarbonLedger's compose files target the **Docker Compose v2 CLI** on a single host (see
[FULL_STACK_DEPLOYMENT.md](./FULL_STACK_DEPLOYMENT.md#0-container-deployment-with-docker-compose)).
They don't contain Swarm-only keys. If you deploy to a Docker Swarm cluster with
`docker stack deploy`, keep the Swarm-specific settings in a separate override file
rather than adding them to the shared compose files.

## Swarm-only keys

These `deploy` sub-keys only take effect under `docker stack deploy`. `docker compose`
ignores them or rejects them:

| Key | Purpose |
|-----|---------|
| `deploy.mode` | `replicated` or `global` scheduling |
| `deploy.replicas` | Number of tasks per service |
| `deploy.placement` | Node constraints and preferences |
| `deploy.update_config` | Rolling update parallelism, delay, failure action |
| `deploy.rollback_config` | Automatic rollback behaviour |
| `deploy.restart_policy` | Swarm restart policy (use `restart:` with Compose) |
| `deploy.endpoint_mode` | `vip` or `dnsrr` service discovery |

## Example override

Create `docker-compose.swarm.yml` (not committed by default):

```yaml
services:
  backend:
    deploy:
      replicas: 3
      update_config:
        parallelism: 1
        delay: 10s
        failure_action: rollback
      restart_policy:
        condition: on-failure
      placement:
        constraints:
          - node.role == worker
```

Deploy it with:

```bash
docker stack deploy \
  -c docker-compose.yml \
  -c docker-compose.swarm.yml \
  carbonledger
```

> `docker stack deploy` does not support `build:`. Push images to a registry first and
> reference them with `image:`.
