#!/usr/bin/env python3
"""Generate the alert threshold table in docs/PAUSE_MONITORING_GUIDE.md.

The table is built from the pause-related Prometheus rule files (any rule
file under monitoring/prometheus/ or logging/prometheus/rules/ whose name
contains "pause"), so the on-call guide cannot drift from the rules
Prometheus actually evaluates. The generated block lives between these markers in the guide:

    <!-- BEGIN GENERATED: alert-thresholds -->
    <!-- END GENERATED: alert-thresholds -->

Usage:
    python3 scripts/generate_alert_thresholds.py           # print the table
    python3 scripts/generate_alert_thresholds.py --write   # update the guide
    python3 scripts/generate_alert_thresholds.py --check   # exit 1 on drift (CI)

Requires PyYAML (pip install pyyaml).
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import yaml

REPO_ROOT = Path(__file__).resolve().parent.parent
GUIDE_PATH = REPO_ROOT / "docs" / "PAUSE_MONITORING_GUIDE.md"

# Prometheus rule files that define pause-related alerts. Files without a
# top-level `groups:` key (e.g. Alertmanager config) are skipped.
RULE_GLOBS = [
    "monitoring/prometheus/**/*pause*.yml",
    "monitoring/prometheus/**/*pause*.yaml",
    "logging/prometheus/rules/*pause*.yml",
    "logging/prometheus/rules/*pause*.yaml",
]

BEGIN_MARKER = "<!-- BEGIN GENERATED: alert-thresholds -->"
END_MARKER = "<!-- END GENERATED: alert-thresholds -->"

SEVERITY_ORDER = {"critical": 0, "warning": 1, "info": 2}


def find_rule_files() -> list[Path]:
    files: set[Path] = set()
    for pattern in RULE_GLOBS:
        files.update(REPO_ROOT.glob(pattern))
    return sorted(files)


def load_alerts(path: Path) -> list[dict]:
    with path.open(encoding="utf-8") as fh:
        doc = yaml.safe_load(fh)
    if not isinstance(doc, dict) or "groups" not in doc:
        return []
    alerts = []
    for group in doc["groups"] or []:
        for rule in group.get("rules") or []:
            if "alert" not in rule:
                continue  # recording rule
            alerts.append(
                {
                    "alert": rule["alert"],
                    "severity": (rule.get("labels") or {}).get("severity", "—"),
                    "expr": " ".join(str(rule["expr"]).split()),
                    "for": rule.get("for", "0m"),
                    "file": path.relative_to(REPO_ROOT).as_posix(),
                }
            )
    return alerts


def escape_cell(text: str) -> str:
    return text.replace("|", "\\|")


def render_table(alerts: list[dict]) -> str:
    alerts = sorted(
        alerts,
        key=lambda a: (a["file"], SEVERITY_ORDER.get(a["severity"], 9), a["alert"]),
    )
    lines = [
        BEGIN_MARKER,
        "<!-- Do not edit by hand. Run: python3 scripts/generate_alert_thresholds.py --write -->",
        "",
        "| Alert | Severity | Fires when | For | Rule file |",
        "|-------|----------|------------|-----|-----------|",
    ]
    for a in alerts:
        lines.append(
            f"| `{a['alert']}` | {a['severity']} | `{escape_cell(a['expr'])}` "
            f"| {a['for']} | [`{a['file']}`](../{a['file']}) |"
        )
    lines.append("")
    lines.append(END_MARKER)
    return "\n".join(lines)


def splice(guide: str, table: str) -> str:
    start = guide.find(BEGIN_MARKER)
    end = guide.find(END_MARKER)
    if start == -1 or end == -1 or end < start:
        raise SystemExit(
            f"error: {GUIDE_PATH.relative_to(REPO_ROOT)} is missing the "
            f"'{BEGIN_MARKER}' / '{END_MARKER}' markers"
        )
    return guide[:start] + table + guide[end + len(END_MARKER):]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--write", action="store_true", help="update the guide in place")
    mode.add_argument("--check", action="store_true", help="fail if the guide is out of date")
    args = parser.parse_args()

    alerts = [a for f in find_rule_files() for a in load_alerts(f)]
    if not alerts:
        print("error: no alerting rules found", file=sys.stderr)
        return 1
    table = render_table(alerts)

    if not (args.write or args.check):
        print(table)
        return 0

    current = GUIDE_PATH.read_text(encoding="utf-8")
    updated = splice(current, table)

    if args.check:
        if current != updated:
            print(
                "error: alert thresholds in docs/PAUSE_MONITORING_GUIDE.md do not "
                "match the Prometheus rule files.\n"
                "Run: python3 scripts/generate_alert_thresholds.py --write",
                file=sys.stderr,
            )
            return 1
        print(f"ok: {len(alerts)} alert thresholds in sync")
        return 0

    GUIDE_PATH.write_text(updated, encoding="utf-8")
    print(f"updated {GUIDE_PATH.relative_to(REPO_ROOT)} ({len(alerts)} alerts)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
