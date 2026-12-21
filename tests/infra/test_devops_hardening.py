"""Regression tests for the DevOps hardening in #1791, #1806, #1807 and #1808.

Static checks only (no cluster or Docker needed); CI also runs nginx -t,
promtool and kubeconform against the same files (.github/workflows/infra-hardening.yml).

Run: pip install pytest pyyaml && pytest tests/infra -q
"""

from __future__ import annotations

import ipaddress
import re
from dataclasses import dataclass, field
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
K8S = ROOT / "deploy" / "kubernetes"
NGINX = ROOT / "infra" / "nginx"


def load_yaml_docs(path: Path) -> list[dict]:
    return [d for d in yaml.safe_load_all(path.read_text()) if d]


# ══════════════════════════════════════════════════════════════════════════════
# #1808 — containers never run as root
# ══════════════════════════════════════════════════════════════════════════════

RUNTIME_DOCKERFILES = [
    "Dockerfile",
    "backend/Dockerfile",
    "frontend/Dockerfile",
    "oracle/Dockerfile",
    "pgbouncer/Dockerfile",
]


def final_stage(dockerfile: str) -> list[str]:
    """Instructions of the last build stage, continuation lines joined."""
    text = re.sub(r"\\\n", " ", (ROOT / dockerfile).read_text())
    lines = [
        ln.strip() for ln in text.splitlines() if ln.strip() and not ln.strip().startswith("#")
    ]
    last_from = max(i for i, ln in enumerate(lines) if ln.upper().startswith("FROM "))
    return lines[last_from:]


@pytest.mark.parametrize("dockerfile", RUNTIME_DOCKERFILES)
def test_dockerfile_runtime_stage_runs_as_non_root(dockerfile):
    stage = final_stage(dockerfile)
    users = [
        (i, ln.split(None, 1)[1]) for i, ln in enumerate(stage) if ln.upper().startswith("USER ")
    ]
    assert users, f"{dockerfile}: final stage has no USER directive"
    idx, user = users[-1]
    name = user.split(":")[0]
    assert name not in ("root", "0"), f"{dockerfile}: final USER is root"

    cmd = [i for i, ln in enumerate(stage) if ln.upper().startswith(("CMD ", "ENTRYPOINT "))]
    if cmd:
        assert idx < cmd[0], f"{dockerfile}: USER must come before CMD/ENTRYPOINT"


@pytest.mark.parametrize(
    "dockerfile", ["Dockerfile", "backend/Dockerfile", "frontend/Dockerfile", "oracle/Dockerfile"]
)
def test_app_images_use_uid_1001(dockerfile):
    stage = "\n".join(final_stage(dockerfile))
    assert re.search(
        r"^USER 1001(:1001)?$", stage, re.M
    ), f"{dockerfile}: expected numeric USER 1001"
    assert "1001" in stage.split("USER")[0], f"{dockerfile}: UID 1001 must be created before USER"


@pytest.mark.parametrize("dockerfile", ["backend/Dockerfile", "frontend/Dockerfile"])
def test_node_app_files_owned_by_app_user(dockerfile):
    copies = [ln for ln in final_stage(dockerfile) if ln.upper().startswith("COPY ")]
    assert copies
    for ln in copies:
        assert "--chown=nodejs:nodejs" in ln, f"{dockerfile}: {ln!r} is not owned by the app user"


APP_DEPLOYMENTS = [
    ("backend.yaml", "backend"),
    ("frontend.yaml", "frontend"),
    ("indexer.yaml", "indexer"),
    ("canary-pause.yaml", "backend-canary"),
]


def deployment(file: str, name: str) -> dict:
    for doc in load_yaml_docs(K8S / file):
        if doc["kind"] == "Deployment" and doc["metadata"]["name"] == name:
            return doc
    raise AssertionError(f"Deployment {name} not found in {file}")


@pytest.mark.parametrize("file,name", APP_DEPLOYMENTS)
def test_k8s_pods_enforce_non_root(file, name):
    pod = deployment(file, name)["spec"]["template"]["spec"]
    psc = pod.get("securityContext", {})
    assert psc.get("runAsNonRoot") is True
    assert psc.get("runAsUser", 0) != 0
    for c in pod["containers"]:
        csc = c.get("securityContext", {})
        assert csc.get("allowPrivilegeEscalation") is False, c["name"]
        assert csc.get("runAsUser", psc["runAsUser"]) != 0, c["name"]
        assert "ALL" in csc.get("capabilities", {}).get("drop", []), c["name"]


# ══════════════════════════════════════════════════════════════════════════════
# #1791 — nginx security headers
# ══════════════════════════════════════════════════════════════════════════════


def directives_by_block(text: str) -> list[tuple[str, list[str]]]:
    """Simple nginx parser: (block header, [direct directives]) for every block."""
    text = re.sub(r"#[^\n]*", "", text)
    result: list[tuple[str, list[str]]] = []
    stack: list[tuple[str, list[str]]] = []
    buf = ""
    in_quote = False
    for ch in text:
        if ch == '"':
            in_quote = not in_quote
        if in_quote:
            buf += ch
            continue
        if ch == "{":
            stack.append((buf.strip(), []))
            buf = ""
        elif ch == "}":
            result.append(stack.pop())
            buf = ""
        elif ch == ";":
            if stack:
                stack[-1][1].append(buf.strip())
            buf = ""
        else:
            buf += ch
    return result


NGINX_CONF = (NGINX / "nginx.conf").read_text()
SECURITY_HEADERS = (NGINX / "security-headers.conf").read_text()


def header_value(name: str) -> str:
    m = re.search(rf'^add_header\s+{name}\s+"([^"]+)"\s+always;', SECURITY_HEADERS, re.M | re.I)
    assert m, f"{name} missing from security-headers.conf"
    return m.group(1)


def test_hsts_header():
    value = header_value("Strict-Transport-Security")
    max_age = int(re.search(r"max-age=(\d+)", value).group(1))
    assert max_age >= 31536000
    assert "includeSubDomains" in value


def test_x_frame_options_header():
    assert header_value("X-Frame-Options") in ("DENY", "SAMEORIGIN")


def test_nosniff_header():
    assert header_value("X-Content-Type-Options") == "nosniff"


def test_every_block_with_add_header_reincludes_security_headers():
    """nginx drops inherited add_header directives in any block that defines its own."""
    blocks = directives_by_block(NGINX_CONF)
    checked = 0
    for header, directives in blocks:
        if header.startswith(("http", "server", "location", "if")):
            if any(d.startswith("add_header") for d in directives) or header.startswith("http"):
                checked += 1
                assert (
                    "include security-headers.conf" in directives
                ), f"block '{header}' loses security headers"
    assert checked >= 4


def test_every_server_and_location_gets_security_headers():
    """Every block that serves a response either includes the headers or adds none of its own."""
    for header, directives in directives_by_block(NGINX_CONF):
        if header.startswith(("server", "location")):
            has_own = any(d.startswith("add_header") for d in directives)
            assert not has_own or "include security-headers.conf" in directives, header


def test_proxy_hide_header_reincluded_where_overridden():
    for header, directives in directives_by_block(NGINX_CONF):
        if any(d.startswith("proxy_hide_header") for d in directives):
            assert "include proxy-hide-headers.conf" in directives, header


def test_csp_on_api_and_frontend():
    blocks = directives_by_block(NGINX_CONF)
    api = next(d for h, d in blocks if h == "location /api/")
    assert any(
        d.startswith("add_header Content-Security-Policy") and "default-src 'none'" in d
        for d in api
    )
    # `location /` exists in both servers; the proxying one is the frontend
    frontend = next(
        d for h, d in blocks if h == "location /" and any(x.startswith("proxy_pass") for x in d)
    )
    assert "add_header Content-Security-Policy $csp_fallback always" in frontend


def test_csp_fallback_only_when_upstream_has_none():
    m = re.search(
        r"map \$upstream_http_content_security_policy \$csp_fallback \{(.*?)\}", NGINX_CONF, re.S
    )
    assert m
    body = m.group(1)
    fallback = re.search(r'^\s*""\s+"([^"]+)";', body, re.M).group(1)
    assert "default-src 'self'" in fallback and "frame-ancestors 'none'" in fallback
    assert "object-src 'none'" in fallback
    assert re.search(r'^\s*default\s+"";', body, re.M)


# ══════════════════════════════════════════════════════════════════════════════
# #1806 — Prometheus retention and storage alerts
# ══════════════════════════════════════════════════════════════════════════════


def retention_days(args: list[str]) -> int:
    flag = next(a for a in args if a.startswith("--storage.tsdb.retention.time="))
    value = flag.split("=", 1)[1]
    m = re.fullmatch(r"(\d+)([dwy])", value)
    assert m, f"unexpected retention format {value}"
    return int(m.group(1)) * {"d": 1, "w": 7, "y": 365}[m.group(2)]


def prometheus_statefulset() -> dict:
    return next(d for d in load_yaml_docs(K8S / "prometheus.yaml") if d["kind"] == "StatefulSet")


def test_k8s_prometheus_retention_at_least_15_days():
    args = prometheus_statefulset()["spec"]["template"]["spec"]["containers"][0]["args"]
    assert retention_days(args) >= 15
    assert any(a.startswith("--storage.tsdb.retention.size=") for a in args)


def test_compose_prometheus_retention_at_least_15_days():
    compose = yaml.safe_load((ROOT / "docker-compose.monitoring.yml").read_text())
    args = compose["services"]["prometheus"]["command"]
    assert retention_days(args) >= 15


def parse_size(s: str) -> float:
    m = re.fullmatch(r"(\d+(?:\.\d+)?)(GB|Gi|TB|Ti)", s)
    assert m, s
    n, unit = float(m.group(1)), m.group(2)
    return n * {"GB": 1e9, "Gi": 2**30, "TB": 1e12, "Ti": 2**40}[unit]


def test_retention_size_cap_fits_volume():
    sts = prometheus_statefulset()
    args = sts["spec"]["template"]["spec"]["containers"][0]["args"]
    cap = parse_size(next(a for a in args if "retention.size=" in a).split("=", 1)[1])
    volume = parse_size(
        sts["spec"]["volumeClaimTemplates"][0]["spec"]["resources"]["requests"]["storage"]
    )
    # Cap must leave room for WAL/compaction: at most 80% of the volume.
    assert cap <= 0.8 * volume
    # And the volume must hold the documented ~22GB estimate.
    assert volume >= 22e9


def test_storage_alert_at_80_percent():
    rules = yaml.safe_load(
        (ROOT / "monitoring/prometheus/alerts/prometheus-storage.yml").read_text()
    )
    alerts = {r["alert"]: r for g in rules["groups"] for r in g["rules"]}
    vol = alerts["PrometheusStorageVolumeAbove80Percent"]
    assert "kubelet_volume_stats_used_bytes" in vol["expr"] and "> 0.80" in vol["expr"]
    # The PVC regex must match the StatefulSet's PVC name (<template>-<sts>-<ordinal>)
    sts = prometheus_statefulset()
    pvc = (
        f'{sts["spec"]["volumeClaimTemplates"][0]["metadata"]["name"]}-{sts["metadata"]["name"]}-0'
    )
    pattern = re.search(r'persistentvolumeclaim=~"([^"]+)"', vol["expr"]).group(1)
    assert re.fullmatch(pattern, pvc)
    assert "PrometheusTSDBAbove80PercentOfRetentionSize" in alerts


def test_k8s_rules_configmap_matches_repo_rules():
    cm = next(
        d
        for d in load_yaml_docs(K8S / "prometheus.yaml")
        if d["kind"] == "ConfigMap" and d["metadata"]["name"] == "prometheus-rules"
    )
    embedded = yaml.safe_load(cm["data"]["prometheus-storage.yml"])
    source = yaml.safe_load(
        (ROOT / "monitoring/prometheus/alerts/prometheus-storage.yml").read_text()
    )
    assert embedded == source


# ══════════════════════════════════════════════════════════════════════════════
# #1807 — NetworkPolicy simulator
# ══════════════════════════════════════════════════════════════════════════════
#
# Implements the Kubernetes NetworkPolicy semantics needed here (pod/namespace
# selectors with matchLabels, ipBlock with except, ports+protocols, policyTypes,
# additive union of policies, both-sides check) and asserts a flow matrix.

POLICIES = [
    d for d in load_yaml_docs(K8S / "network-policies.yaml") if d["kind"] == "NetworkPolicy"
]
NAMESPACE = "carbonledger"
NS_LABELS = {
    "carbonledger": {"kubernetes.io/metadata.name": "carbonledger"},
    "ingress-nginx": {"kubernetes.io/metadata.name": "ingress-nginx"},
    "monitoring": {"kubernetes.io/metadata.name": "monitoring"},
    "kube-system": {"kubernetes.io/metadata.name": "kube-system"},
    "default": {"kubernetes.io/metadata.name": "default"},
}


@dataclass(frozen=True)
class Pod:
    namespace: str
    labels: dict = field(default_factory=dict, hash=False)
    ip: str = "10.244.0.10"


@dataclass(frozen=True)
class External:
    ip: str


def app(component: str, ip: str) -> Pod:
    return Pod(NAMESPACE, {"app": "carbonledger", "component": component}, ip)


FRONTEND = app("frontend", "10.244.1.1")
BACKEND = app("backend", "10.244.1.2")
INDEXER = app("indexer", "10.244.1.3")
PGBOUNCER = app("pgbouncer", "10.244.1.4")
JAEGER = Pod(NAMESPACE, {"app.kubernetes.io/name": "jaeger"}, "10.244.1.5")
INGRESS = Pod("ingress-nginx", {"app.kubernetes.io/name": "ingress-nginx"}, "10.244.2.1")
PROMETHEUS = Pod("monitoring", {"app.kubernetes.io/name": "prometheus"}, "10.244.3.1")
GRAFANA = Pod("monitoring", {"app.kubernetes.io/name": "grafana"}, "10.244.3.2")
KUBE_DNS = Pod("kube-system", {"k8s-app": "kube-dns"}, "10.96.0.10")
ROGUE = Pod("default", {"app": "attacker"}, "10.244.9.9")
RDS = External("10.0.12.34")
REDIS = External("10.0.13.5")
STELLAR_RPC = External("54.164.10.20")
METADATA = External("169.254.169.254")


def labels_match(selector: dict | None, labels: dict) -> bool:
    if selector is None:
        return True
    if selector.get("matchExpressions"):
        raise NotImplementedError("matchExpressions not supported by this simulator")
    return all(labels.get(k) == v for k, v in (selector.get("matchLabels") or {}).items())


def peer_matches(peer: dict, other, policy_ns: str) -> bool:
    if "ipBlock" in peer:
        ip = ipaddress.ip_address(other.ip)
        block = peer["ipBlock"]
        if ip not in ipaddress.ip_network(block["cidr"]):
            return False
        return not any(ip in ipaddress.ip_network(e) for e in block.get("except", []))
    if isinstance(other, External):
        return False
    if "namespaceSelector" in peer:
        if not labels_match(peer["namespaceSelector"], NS_LABELS[other.namespace]):
            return False
    elif other.namespace != policy_ns:
        return False
    return labels_match(peer.get("podSelector"), other.labels)


def port_matches(ports: list | None, port: int, proto: str) -> bool:
    if not ports:
        return True
    return any(p.get("protocol", "TCP") == proto and p.get("port") in (None, port) for p in ports)


def direction_allowed(pod, other, port: int, proto: str, direction: str) -> bool:
    """Is traffic allowed on `pod`'s side (direction = Ingress | Egress)?"""
    if isinstance(pod, External) or pod.namespace != NAMESPACE:
        return True  # no policies outside the carbonledger namespace in this model
    selecting = [
        p
        for p in POLICIES
        if labels_match(p["spec"]["podSelector"], pod.labels)
        and direction in p["spec"]["policyTypes"]
    ]
    if not selecting:
        return True
    key, peer_key = ("ingress", "from") if direction == "Ingress" else ("egress", "to")
    for pol in selecting:
        for rule in pol["spec"].get(key, []) or []:
            peers = rule.get(peer_key)
            if (
                not peers
                or any(peer_matches(pr, other, pol["metadata"]["namespace"]) for pr in peers)
            ) and port_matches(rule.get("ports"), port, proto):
                return True
    return False


def allowed(src, dst, port: int, proto: str = "TCP") -> bool:
    return direction_allowed(src, dst, port, proto, "Egress") and direction_allowed(
        dst, src, port, proto, "Ingress"
    )


def test_policies_are_in_namespace_and_have_types():
    names = {p["metadata"]["name"] for p in POLICIES}
    assert "default-deny-all" in names
    for p in POLICIES:
        assert p["metadata"]["namespace"] == NAMESPACE
        assert p["spec"]["policyTypes"]


def test_default_deny_selects_all_pods_both_directions():
    deny = next(p for p in POLICIES if p["metadata"]["name"] == "default-deny-all")
    assert deny["spec"]["podSelector"] == {}
    assert set(deny["spec"]["policyTypes"]) == {"Ingress", "Egress"}
    assert "ingress" not in deny["spec"] and "egress" not in deny["spec"]


ALLOWED_FLOWS = [
    ("ingress -> frontend", INGRESS, FRONTEND, 3000),
    ("ingress -> backend", INGRESS, BACKEND, 3000),
    ("ingress -> backend-canary", INGRESS, BACKEND, 3001),
    ("frontend -> backend", FRONTEND, BACKEND, 3000),
    ("backend -> pgbouncer", BACKEND, PGBOUNCER, 5432),
    ("indexer -> pgbouncer", INDEXER, PGBOUNCER, 5432),
    ("pgbouncer -> RDS", PGBOUNCER, RDS, 5432),
    ("indexer -> RDS", INDEXER, RDS, 5432),
    ("backend -> redis", BACKEND, REDIS, 6379),
    ("indexer -> redis", INDEXER, REDIS, 6379),
    ("backend -> jaeger", BACKEND, JAEGER, 4318),
    ("backend -> stellar rpc", BACKEND, STELLAR_RPC, 443),
    ("indexer -> stellar rpc", INDEXER, STELLAR_RPC, 443),
    ("frontend -> public api", FRONTEND, STELLAR_RPC, 443),
    ("prometheus -> backend metrics", PROMETHEUS, BACKEND, 9100),
    ("prometheus -> backend /metrics", PROMETHEUS, BACKEND, 3001),
    ("prometheus -> indexer", PROMETHEUS, INDEXER, 3001),
    ("prometheus -> pgbouncer exporter", PROMETHEUS, PGBOUNCER, 9127),
]


@pytest.mark.parametrize("desc,src,dst,port", ALLOWED_FLOWS, ids=[f[0] for f in ALLOWED_FLOWS])
def test_required_flows_allowed(desc, src, dst, port):
    assert allowed(src, dst, port), desc


@pytest.mark.parametrize(
    "pod", [FRONTEND, BACKEND, INDEXER, PGBOUNCER, JAEGER], ids=lambda p: str(p.labels)
)
def test_dns_allowed_for_every_pod(pod):
    assert allowed(pod, KUBE_DNS, 53, "UDP")
    assert allowed(pod, KUBE_DNS, 53, "TCP")


DENIED_FLOWS = [
    # lateral movement
    ("frontend -> pgbouncer", FRONTEND, PGBOUNCER, 5432),
    ("frontend -> RDS", FRONTEND, RDS, 5432),
    ("frontend -> redis", FRONTEND, REDIS, 6379),
    ("frontend -> indexer", FRONTEND, INDEXER, 3001),
    ("backend -> indexer", BACKEND, INDEXER, 3001),
    ("backend -> RDS directly", BACKEND, RDS, 5432),
    ("indexer -> backend", INDEXER, BACKEND, 3000),
    ("pgbouncer -> backend", PGBOUNCER, BACKEND, 3000),
    ("pgbouncer -> internet", PGBOUNCER, STELLAR_RPC, 443),
    ("jaeger -> backend", JAEGER, BACKEND, 3000),
    # outside the namespace
    ("rogue pod -> backend", ROGUE, BACKEND, 3000),
    ("rogue pod -> pgbouncer", ROGUE, PGBOUNCER, 5432),
    ("ingress -> pgbouncer", INGRESS, PGBOUNCER, 5432),
    ("ingress -> indexer", INGRESS, INDEXER, 3001),
    ("grafana -> backend", GRAFANA, BACKEND, 3001),
    ("prometheus -> backend db port", PROMETHEUS, PGBOUNCER, 5432),
    # egress restrictions
    ("backend -> cloud metadata", BACKEND, METADATA, 80),
    ("backend -> cloud metadata https", BACKEND, METADATA, 443),
    ("backend -> internet http", BACKEND, STELLAR_RPC, 80),
    ("backend -> internet ssh", BACKEND, STELLAR_RPC, 22),
    ("backend -> private 443", BACKEND, RDS, 443),
    ("indexer -> internet smtp", INDEXER, STELLAR_RPC, 25),
    ("backend -> dns on other pod", BACKEND, ROGUE, 53),
    ("frontend -> jaeger", FRONTEND, JAEGER, 4318),
    ("jaeger -> internet", JAEGER, STELLAR_RPC, 443),
]


@pytest.mark.parametrize("desc,src,dst,port", DENIED_FLOWS, ids=[f[0] for f in DENIED_FLOWS])
def test_unexpected_flows_denied(desc, src, dst, port):
    assert not allowed(src, dst, port), desc


def test_every_app_component_has_a_policy():
    """New components must get an explicit policy (default deny would silently break them)."""
    components = set()
    for f in K8S.glob("*.yaml"):
        for d in load_yaml_docs(f):
            if d["kind"] == "Deployment" and d["metadata"].get("namespace") == NAMESPACE:
                components.add(d["spec"]["template"]["metadata"]["labels"]["component"])
    covered = {
        p["spec"]["podSelector"].get("matchLabels", {}).get("component")
        for p in POLICIES
        if p["spec"]["podSelector"]
    }
    assert components <= covered, components - covered
