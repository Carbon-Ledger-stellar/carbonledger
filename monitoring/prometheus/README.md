# Prometheus

| File | Purpose |
|------|---------|
| `prometheus.yml` | Scrape config for docker-compose (`docker-compose.monitoring.yml`) |
| `alerts.yml`, `alerts/*.yml` | Alerting rules loaded by both docker-compose and Kubernetes |
| `alertmanager.yml` | Alertmanager routing |
| `../../deploy/kubernetes/prometheus.yaml` | Kubernetes StatefulSet, RBAC, config and PVC |

## Retention (#1806)

Prometheus previously kept only 1 day of metrics, which was too short for
post-incident review. It now runs with:

| Flag | Value | Why |
|------|-------|-----|
| `--storage.tsdb.retention.time` | `15d` | Covers a two-week incident review window |
| `--storage.tsdb.retention.size` | `40GB` | Hard cap at 80% of the 50Gi volume, so Prometheus deletes old blocks instead of filling the disk |

If retention ever needs to go well beyond 15 days, add long-term storage
(Thanos sidecar or remote-write to Cortex/Mimir) instead of growing the local
volume.

### Storage estimate

Prometheus stores about **1–2 bytes per sample** after compression. We size for
2 bytes per sample to leave headroom.

```
needed_bytes = retention_seconds × samples_per_second × bytes_per_sample
samples_per_second = active_series / scrape_interval
```

| Input | Estimate |
|-------|----------|
| Active series (3 backend + canary, 2 frontend, indexer, 2 pgbouncer, kubelet/cAdvisor, Prometheus itself) | ~100,000 |
| Scrape interval | 15s, so ~6,700 samples/s |
| Retention | 15 days (1,296,000 s) |
| Bytes per sample | 2 |
| **TSDB blocks** | 1,296,000 × 6,700 × 2 ≈ **17 GB** |
| WAL, head block and compaction scratch space (~30%) | ~5 GB |
| **Total** | **~22 GB** |

The PVC is **50Gi**: about 2× the estimate, so series can grow by roughly
100% before the 40GB size cap starts trimming history. To check actual usage:

```promql
prometheus_tsdb_head_series                                   # active series
rate(prometheus_tsdb_head_samples_appended_total[1h])         # samples/s
prometheus_tsdb_storage_blocks_bytes                          # bytes on disk
```

To resize the volume (the StorageClass must allow volume expansion):

```bash
kubectl -n monitoring patch pvc prometheus-data-prometheus-0 \
  -p '{"spec":{"resources":{"requests":{"storage":"100Gi"}}}}'
```

Then raise `--storage.tsdb.retention.size` to about 80% of the new size.

## Storage alerts

Defined in `alerts/prometheus-storage.yml`:

| Alert | Fires when |
|-------|-----------|
| `PrometheusStorageVolumeAbove80Percent` | The data PVC is more than 80% full for 15 minutes |
| `PrometheusTSDBAbove80PercentOfRetentionSize` | TSDB blocks use more than 80% of `retention.size` (works in docker-compose too) |
| `PrometheusStorageVolumeFillingUp` | The volume is projected to fill within 4 days |

**What to do:** check `prometheus_tsdb_head_series` for a cardinality jump,
usually a new label carrying unbounded values such as a user ID or request
path. If growth is legitimate, resize the PVC as shown above.

## Validating config changes

```bash
docker run --rm -v "$PWD/monitoring/prometheus:/etc/prometheus:ro" \
  --entrypoint promtool prom/prometheus:v2.55.1 check config /etc/prometheus/prometheus.yml
```
