#!/usr/bin/env python3
"""Generate the environment variable reference table from .env.example.

The table lives in docs/QUICK_REFERENCE.md between the markers

    <!-- ENV-TABLE:START -->
    <!-- ENV-TABLE:END -->

and is fully regenerated from .env.example. See the header of .env.example
for the annotation conventions (@required, @sensitive, @secret).

Usage:
    python3 scripts/generate_env_reference.py            # print the table
    python3 scripts/generate_env_reference.py --write    # update QUICK_REFERENCE.md
    python3 scripts/generate_env_reference.py --check    # CI: fail if stale/undocumented

--check exits non-zero when:
  * a variable in .env.example has no description (undocumented), or
  * a variable is declared more than once, or
  * the table in docs/QUICK_REFERENCE.md differs from the generated one.
"""

from __future__ import annotations

import argparse
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
ENV_EXAMPLE = REPO_ROOT / ".env.example"
DOC_PATH = REPO_ROOT / "docs" / "QUICK_REFERENCE.md"

START_MARKER = "<!-- ENV-TABLE:START -->"
END_MARKER = "<!-- ENV-TABLE:END -->"

SECTION_RE = re.compile(r"^#\s*──\s*(?P<title>.+?)\s*─+\s*$")
ASSIGN_RE = re.compile(r"^(?P<commented>#\s*)?(?P<name>[A-Z][A-Z0-9_]*)=(?P<value>.*)$")
SECRET_RE = re.compile(r"^#\s*@secret\s+(?P<name>[A-Z][A-Z0-9_]*)(?P<rest>.*)$")
TAG_RE = re.compile(r"@(required|sensitive)\b")


@dataclass
class EnvVar:
    name: str
    section: str
    description: str
    required: bool = False
    sensitive: bool = False
    default: str | None = None
    commented_out: bool = False
    secret_manager: bool = False
    line: int = 0


@dataclass
class Section:
    title: str
    variables: list[EnvVar] = field(default_factory=list)


def _clean_value(raw: str) -> str:
    value = raw.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
        value = value[1:-1]
    return value


def _parse_description(lines: list[str]) -> tuple[str, bool, bool]:
    """Join comment lines into one description and pull out @tags."""
    text = " ".join(line.lstrip("#").strip() for line in lines).strip()
    required = "@required" in text
    sensitive = "@sensitive" in text
    text = re.sub(r"\s+", " ", TAG_RE.sub("", text)).strip()
    return text, required, sensitive


def parse_env_example(path: Path = ENV_EXAMPLE) -> list[Section]:
    sections: list[Section] = []
    current = Section("General")
    comment_block: list[str] = []
    # Description shared by a run of consecutive assignments.
    run_desc: tuple[str, bool, bool] | None = None
    seen_header = False

    for lineno, raw in enumerate(path.read_text().splitlines(), start=1):
        line = raw.rstrip()

        if not line.strip():
            comment_block, run_desc = [], None
            continue

        if m := SECTION_RE.match(line):
            if current.variables:
                sections.append(current)
            current = Section(m.group("title"))
            comment_block, run_desc, seen_header = [], None, True
            continue

        if not seen_header:
            # File preamble before the first section: documentation only.
            continue

        if m := SECRET_RE.match(line):
            rest = m.group("rest")
            required = "@required" in rest
            desc = re.sub(r"\s+", " ", TAG_RE.sub("", rest)).strip().lstrip("—-:").strip()
            current.variables.append(EnvVar(
                name=m.group("name"), section=current.title, description=desc,
                required=required, sensitive=True, secret_manager=True, line=lineno,
            ))
            comment_block, run_desc = [], None
            continue

        if m := ASSIGN_RE.match(line):
            if comment_block:
                run_desc = _parse_description(comment_block)
                comment_block = []
            desc, required, sensitive = run_desc or ("", False, False)
            commented = bool(m.group("commented"))
            value = _clean_value(m.group("value"))
            current.variables.append(EnvVar(
                name=m.group("name"), section=current.title, description=desc,
                required=required and not commented, sensitive=sensitive,
                default=value or None, commented_out=commented, line=lineno,
            ))
            continue

        if line.lstrip().startswith("#"):
            if run_desc is not None:
                # A comment after a run of assignments starts a new block.
                run_desc = None
            comment_block.append(line)
            continue

        raise SystemExit(f"{path.name}:{lineno}: cannot parse line: {line!r}")

    if current.variables:
        sections.append(current)
    return sections


def _md(text: str) -> str:
    return text.replace("|", "\\|")


def _default_cell(var: EnvVar) -> str:
    if var.secret_manager:
        return "— *(secrets manager)*"
    if var.default is None:
        return "—"
    if var.sensitive:
        return "*(redacted)*"
    if var.commented_out:
        return f"unset (e.g. `{_md(var.default)}`)"
    return f"`{_md(var.default)}`"


def render_table(sections: list[Section]) -> str:
    out = [
        START_MARKER,
        "<!-- Generated by scripts/generate_env_reference.py from .env.example. Do not edit by hand. -->",
        "",
        "**Legend:** 🔒 sensitive, never commit or log the value. "
        "*(secrets manager)* means the value is loaded from the secrets manager "
        "(Vault / AWS Secrets Manager) and must not be put in `.env`.",
    ]
    for section in sections:
        out += [
            "",
            f"### {section.title}",
            "",
            "| Variable | Required | Default | Description |",
            "|----------|----------|---------|-------------|",
        ]
        for var in section.variables:
            name = f"`{var.name}`" + (" 🔒" if var.sensitive else "")
            req = "**Required**" if var.required else "Optional"
            out.append(f"| {name} | {req} | {_default_cell(var)} | {_md(var.description)} |")
    out += ["", END_MARKER]
    return "\n".join(out)


def find_problems(sections: list[Section]) -> list[str]:
    problems: list[str] = []
    seen: dict[str, int] = {}
    for section in sections:
        for var in section.variables:
            if not var.description:
                problems.append(
                    f".env.example:{var.line}: {var.name} has no description "
                    "(add a comment line directly above it)"
                )
            if var.name in seen:
                problems.append(
                    f".env.example:{var.line}: {var.name} is already declared on line {seen[var.name]}"
                )
            seen.setdefault(var.name, var.line)
    return problems


def splice(doc: str, table: str) -> str:
    start, end = doc.find(START_MARKER), doc.find(END_MARKER)
    if start == -1 or end == -1 or end < start:
        raise SystemExit(
            f"{DOC_PATH.relative_to(REPO_ROOT)} is missing the {START_MARKER} / {END_MARKER} markers"
        )
    return doc[:start] + table + doc[end + len(END_MARKER):]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--write", action="store_true", help="update docs/QUICK_REFERENCE.md in place")
    mode.add_argument("--check", action="store_true", help="exit 1 if the docs are stale or a variable is undocumented")
    args = parser.parse_args(argv)

    sections = parse_env_example()
    table = render_table(sections)
    problems = find_problems(sections)

    if args.write:
        DOC_PATH.write_text(splice(DOC_PATH.read_text(), table))
        print(f"Updated {DOC_PATH.relative_to(REPO_ROOT)}")
    elif args.check:
        doc = DOC_PATH.read_text()
        if splice(doc, table) != doc:
            problems.append(
                "docs/QUICK_REFERENCE.md environment table is out of date with .env.example. "
                "Run: python3 scripts/generate_env_reference.py --write"
            )
    else:
        print(table)

    for problem in problems:
        print(f"error: {problem}", file=sys.stderr)
    if problems:
        return 1
    if args.check:
        count = sum(len(s.variables) for s in sections)
        print(f"OK: {count} environment variables documented and table is up to date.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
