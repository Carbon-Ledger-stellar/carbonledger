#!/usr/bin/env python3
"""Validate environment URLs referenced by deployment checklists.

The environment registry is .github/environments/*.yml. Each file may define
`url`, `api_url`, `grafana_url`, `storybook_url` (any key ending in `url`) and a
`decommissioned: [name, ...]` list.

Static checks (always run, used in CI):
  1. No checklist mentions a decommissioned environment (e.g. staging-v1).
     A line that deliberately names one (to say it is gone) must carry the
     marker `<!-- env-check: historical -->`.
  2. Every carbonledger.* URL in a checklist uses a host registered in an
     environment file.
  3. Every registered staging URL appears in docs/DEPLOYMENT_CHECKLIST.md, so
     the staging section cannot silently lose its targets.

Live check (--live, run by operators from a host that can reach staging):
  4. Every registered staging URL answers with HTTP < 400; for `api_url`,
     `/health` is requested.

Usage:
  python3 scripts/check_checklist_env_urls.py [--live] [FILE ...]

Exit status: 0 = ok, 1 = validation errors.
"""

from __future__ import annotations

import argparse
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

REPO_ROOT = Path(__file__).resolve().parent.parent
ENV_DIR = REPO_ROOT / ".github" / "environments"
DEFAULT_FILES = [
    "docs/DEPLOYMENT_CHECKLIST.md",
    ".github/ISSUE_TEMPLATE/release-checklist.md",
]
PRIMARY_CHECKLIST = "docs/DEPLOYMENT_CHECKLIST.md"
URL_RE = re.compile(r"https?://[A-Za-z0-9.-]*carbonledger\.(?:com|io|org)[^\s)\"'`<>]*")
ALLOW_MARKER = "<!-- env-check: historical -->"
KEY_RE = re.compile(r"^([A-Za-z_]+):\s*(.*?)\s*$")


def load_environments() -> dict[str, dict[str, object]]:
    """Parse the flat top-level keys of each environment file (stdlib only)."""
    envs: dict[str, dict[str, object]] = {}
    for path in sorted(ENV_DIR.glob("*.yml")):
        data: dict[str, object] = {}
        for line in path.read_text().splitlines():
            m = KEY_RE.match(line)
            if not m:
                continue
            key, value = m.group(1), m.group(2)
            if value.startswith("[") and value.endswith("]"):
                data[key] = [v.strip() for v in value[1:-1].split(",") if v.strip()]
            else:
                data[key] = value.strip("'\"")
        envs[path.stem] = data
    return envs


def env_urls(env: dict[str, object]) -> dict[str, str]:
    return {
        k: v for k, v in env.items()
        if k.endswith("url") and isinstance(v, str) and v.startswith("http")
    }


def static_check(files: list[str], envs: dict[str, dict[str, object]]) -> list[str]:
    errors: list[str] = []
    registered_hosts = {
        urlparse(u).hostname for env in envs.values() for u in env_urls(env).values()
    }
    decommissioned = {
        name for env in envs.values() for name in env.get("decommissioned", []) or []
    }

    for rel in files:
        path = REPO_ROOT / rel
        if not path.exists():
            errors.append(f"{rel}: file not found")
            continue
        for lineno, line in enumerate(path.read_text().splitlines(), start=1):
            historical = ALLOW_MARKER in line
            for name in decommissioned if not historical else ():
                if re.search(rf"(?<![\w-]){re.escape(name)}(?![\w-])", line):
                    errors.append(
                        f"{rel}:{lineno}: references decommissioned environment '{name}'"
                    )
            for url in URL_RE.findall(line):
                host = urlparse(url).hostname
                if host not in registered_hosts:
                    errors.append(
                        f"{rel}:{lineno}: {url} uses host '{host}', which is not "
                        f"registered in .github/environments/*.yml"
                    )

    staging = envs.get("staging", {})
    if PRIMARY_CHECKLIST in files and (REPO_ROOT / PRIMARY_CHECKLIST).exists():
        text = (REPO_ROOT / PRIMARY_CHECKLIST).read_text()
        for key, url in env_urls(staging).items():
            if url not in text:
                errors.append(
                    f"{PRIMARY_CHECKLIST}: staging {key} {url} is not referenced; "
                    f"the staging section must list every current staging endpoint"
                )
    return errors


def live_check(envs: dict[str, dict[str, object]], timeout: float) -> list[str]:
    errors: list[str] = []
    for key, url in env_urls(envs.get("staging", {})).items():
        target = url.rstrip("/") + "/health" if key == "api_url" else url
        req = urllib.request.Request(target, method="GET",
                                     headers={"User-Agent": "checklist-url-check"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                status = resp.status
        except urllib.error.HTTPError as exc:
            status = exc.code
        except (urllib.error.URLError, OSError) as exc:
            errors.append(f"live: {target} unreachable: {exc}")
            continue
        if status >= 400:
            errors.append(f"live: {target} returned HTTP {status}")
        else:
            print(f"live: {target} -> HTTP {status}")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("files", nargs="*", default=DEFAULT_FILES)
    parser.add_argument("--live", action="store_true",
                        help="also request every registered staging URL")
    parser.add_argument("--timeout", type=float, default=10.0)
    args = parser.parse_args()

    envs = load_environments()
    if "staging" not in envs:
        print("error: .github/environments/staging.yml not found", file=sys.stderr)
        return 1

    errors = static_check(args.files, envs)
    if args.live:
        errors += live_check(envs, args.timeout)

    for err in errors:
        print(f"error: {err}", file=sys.stderr)
    if errors:
        return 1
    print(f"ok: {len(args.files)} checklist file(s) reference only current environments")
    return 0


if __name__ == "__main__":
    sys.exit(main())
