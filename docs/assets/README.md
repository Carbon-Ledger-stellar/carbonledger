# Documentation Assets

This folder holds every image used in the `docs/` guides. Each asset is committed to the
repository so that anyone can see it, including external contributors without accounts
on design tools.

| Asset | Source | Used in |
|-------|--------|---------|
| [`architecture.svg`](./architecture.svg) | [`src/architecture.mmd`](./src/architecture.mmd) (copy of `/architecture.mmd`) | [IMPLEMENTATION_GUIDE.md](../IMPLEMENTATION_GUIDE.md#design-references) |
| [`temporal-versioning.svg`](./temporal-versioning.svg) | [`src/temporal-versioning.mmd`](./src/temporal-versioning.mmd) | [IMPLEMENTATION_GUIDE.md](../IMPLEMENTATION_GUIDE.md#design-references) |
| [`grafana-service-metrics.png`](./grafana-service-metrics.png) | `logging/grafana/dashboards/service-metrics.json` | [OBSERVABILITY_GUIDE.md](../OBSERVABILITY_GUIDE.md#grafana-service-metrics-dashboard) |

## Design file access policy

1. **Docs must not depend on logged-in tools.** Don't link a guide to a Figma, Miro,
   Lucid or Google Drive file that needs an account. Export the frame or diagram as
   **SVG** (preferred) or **PNG** and commit it here.
2. **Keep the editable source next to the export** when it is text-based (Mermaid, PlantUML,
   draw.io XML) under `docs/assets/src/`, so reviewers can diff changes.
3. **Hosted design files are optional extras.** If a guide also links to a Figma file, it
   must be shared as *Anyone with the link → can view*. Put the link after the committed
   image, never in place of it.
4. **No sensitive data in images.** Exports must not show real wallet secrets, API keys,
   personal data or internal hostnames.
5. **Naming:** lowercase, hyphen-separated, descriptive (`temporal-versioning.svg`, not
   `Frame 12.png`). Keep PNGs below roughly 500 KB.
6. **Reviews:** a PR that changes a diagram updates both the source and the export.

## Regenerating Mermaid diagrams

From the repository root (requires Docker):

```bash
for n in architecture temporal-versioning; do
  docker run --rm -u "$(id -u):$(id -g)" -v "$PWD/docs/assets:/data" \
    minlag/mermaid-cli:11.4.2 \
    -c /data/src/mermaid-config.json \
    -i "/data/src/$n.mmd" -o "/data/$n.svg" -b white
done
```

`mermaid-config.json` turns off HTML labels so the SVG text renders when GitHub serves the
file as an image.
