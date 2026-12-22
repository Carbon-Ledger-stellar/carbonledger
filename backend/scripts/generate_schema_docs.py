#!/usr/bin/env python3
"""Generate the table reference in docs/DATABASE_SCHEMA.md from the schema.

Sources, in this order:
  1. backend/prisma/schema.prisma: every model, with `///` doc comments as the
     table and column descriptions.
  2. backend/prisma/migrations/*/migration.sql: tables created by raw-SQL
     migrations that have no Prisma model (written by the Python oracle, ops
     scripts, or raw queries). Descriptions come from `COMMENT ON TABLE/COLUMN`,
     or from backend/prisma/schema-docs.json when the migration has none.

The output (an index, a Mermaid ER diagram and one section per table) replaces
everything between the BEGIN/END GENERATED markers in docs/DATABASE_SCHEMA.md.
Every table must have a description; the script fails if one is missing.

Usage:
  python3 backend/scripts/generate_schema_docs.py          # rewrite the doc
  python3 backend/scripts/generate_schema_docs.py --check  # exit 1 on drift (CI)

Standard library only.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
REPO = BACKEND.parent
SCHEMA = BACKEND / "prisma" / "schema.prisma"
MIGRATIONS = BACKEND / "prisma" / "migrations"
EXTRA_DOCS = BACKEND / "prisma" / "schema-docs.json"
DOC = REPO / "docs" / "DATABASE_SCHEMA.md"

BEGIN = "<!-- BEGIN GENERATED: schema-reference (backend/scripts/generate_schema_docs.py) -->"
END = "<!-- END GENERATED: schema-reference -->"

SCALARS = {"String", "Int", "BigInt", "Float", "Decimal", "Boolean", "DateTime", "Json", "Bytes"}
PG_DEFAULT = {
    "String": "text",
    "Int": "integer",
    "BigInt": "bigint",
    "Float": "double precision",
    "Decimal": "decimal(65,30)",
    "Boolean": "boolean",
    "DateTime": "timestamp(3)",
    "Json": "jsonb",
    "Bytes": "bytea",
}
DB_NATIVE = {
    "Text": "text",
    "VarChar": "varchar",
    "Char": "char",
    "Decimal": "decimal",
    "Timestamptz": "timestamptz",
    "Timestamp": "timestamp",
}


# ── Model ────────────────────────────────────────────────────────────────────


@dataclass
class Column:
    name: str
    type: str
    nullable: bool
    default: str = ""
    constraints: list[str] = field(default_factory=list)
    note: str = ""


@dataclass
class ForeignKey:
    columns: list[str]
    ref_table: str
    ref_columns: list[str]
    on_delete: str = ""
    optional: bool = False
    one_to_one: bool = False


@dataclass
class Table:
    name: str
    source: str  # "prisma" | migration folder name
    model: str = ""
    description: str = ""
    columns: list[Column] = field(default_factory=list)
    indexes: list[str] = field(default_factory=list)
    foreign_keys: list[ForeignKey] = field(default_factory=list)
    field_columns: dict[str, str] = field(default_factory=dict)  # Prisma field → column


# ── Prisma parsing ───────────────────────────────────────────────────────────


def balanced(text: str, start: int) -> str:
    """Return the text inside the parenthesis that opens at text[start]."""
    depth = 0
    for i in range(start, len(text)):
        if text[i] == "(":
            depth += 1
        elif text[i] == ")":
            depth -= 1
            if depth == 0:
                return text[start + 1 : i]
    raise ValueError(f"unbalanced parenthesis in: {text}")


def attr_arg(attrs: str, name: str) -> str | None:
    """Argument of attribute `@name(...)` in attrs, '' if present without args."""
    m = re.search(rf"(?<![@\w]){re.escape(name)}(?![\w.])", attrs)
    if not m:
        return None
    end = m.end()
    if end < len(attrs) and attrs[end] == "(":
        return balanced(attrs, end)
    return ""


def split_comment(line: str) -> tuple[str, str]:
    """Split a schema line into code and trailing comment (outside strings)."""
    in_str = False
    for i, ch in enumerate(line):
        if ch == '"':
            in_str = not in_str
        elif not in_str and line.startswith("//", i):
            return line[:i].rstrip(), line[i:].lstrip("/").strip()
    return line.rstrip(), ""


def list_arg(text: str, key: str) -> list[str]:
    m = re.search(rf"{key}\s*:\s*\[([^\]]*)\]", text)
    return [x.strip() for x in m.group(1).split(",")] if m else []


def pg_type(ptype: str, attrs: str, is_list: bool) -> str:
    native = re.search(r"@db\.(\w+)(?:\(([^)]*)\))?", attrs)
    if native:
        base = DB_NATIVE.get(native.group(1), native.group(1).lower())
        if native.group(2):
            base += f"({native.group(2).replace(' ', '')})"
    else:
        base = PG_DEFAULT[ptype]
    return base + ("[]" if is_list else "")


def parse_prisma(text: str) -> list[Table]:
    lines = text.splitlines()
    tables: list[Table] = []
    pending_doc: list[str] = []
    i = 0
    model_names = set(re.findall(r"^model\s+(\w+)\s*\{", text, re.M))
    while i < len(lines):
        stripped = lines[i].strip()
        if stripped.startswith("///"):
            pending_doc.append(stripped[3:].strip())
            i += 1
            continue
        m = re.match(r"model\s+(\w+)\s*\{", stripped)
        if not m:
            if stripped and not stripped.startswith("//"):
                pending_doc = []
            i += 1
            continue

        model = m.group(1)
        table = Table(name=model, source="prisma", model=model, description=" ".join(pending_doc).strip())
        pending_doc = []
        field_doc: list[str] = []
        fields: dict[str, Column] = {}
        relations: list[tuple[str, str, bool]] = []  # (target model, attrs, optional)
        unique_sets: list[list[str]] = []
        block_attrs: list[str] = []
        i += 1
        while i < len(lines) and lines[i].strip() != "}":
            raw = lines[i].strip()
            i += 1
            if not raw:
                continue
            if raw.startswith("///"):
                field_doc.append(raw[3:].strip())
                continue
            if raw.startswith("//"):
                continue
            code, comment = split_comment(raw)
            if code.startswith("@@"):
                block_attrs.append(code)
                field_doc = []
                continue
            fm = re.match(r"(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$", code)
            if not fm:
                field_doc = []
                continue
            fname, ftype, is_list, optional, attrs = fm.groups()
            note = " ".join(field_doc + ([comment] if comment else [])).strip()
            field_doc = []
            if ftype in model_names:
                relations.append((ftype, attrs, bool(optional)))
                continue
            if ftype not in SCALARS:
                continue  # enums are not used in this schema
            col = Column(
                name=attr_arg(attrs, "@map").strip('"') if attr_arg(attrs, "@map") else fname,
                type=pg_type(ftype, attrs, bool(is_list)),
                nullable=bool(optional),
                note=note,
            )
            if attr_arg(attrs, "@id") is not None:
                col.constraints.append("PK")
            if attr_arg(attrs, "@unique") is not None:
                col.constraints.append("UNIQUE")
                unique_sets.append([fname])
            default = attr_arg(attrs, "@default")
            if default is not None:
                col.default = {"now()": "now()", "cuid()": "cuid() (app)", "autoincrement()": "autoincrement"}.get(
                    default, default
                )
            if attr_arg(attrs, "@updatedAt") is not None:
                col.default = col.default or "updated on write (app)"
            fields[fname] = col

        i += 1  # closing brace
        cname = lambda f: fields[f].name if f in fields else f  # noqa: E731

        for attr in block_attrs:
            kind = re.match(r"@@(\w+)", attr).group(1)
            if kind == "map":
                table.name = attr_arg(attr, "@@map").strip('"')
                continue
            inner = attr_arg(attr, f"@@{kind}") or ""
            cols_m = re.match(r"\s*(?:fields\s*:\s*)?\[(.*?)\]\s*(?:,|$)", inner)
            cols = []
            if cols_m:
                for part in re.findall(r"\w+(?:\([^)]*\))?", cols_m.group(1)):
                    base = re.match(r"\w+", part).group(0)
                    sort = re.search(r"sort\s*:\s*(\w+)", part)
                    cols.append(cname(base) + (f" {sort.group(1).upper()}" if sort else ""))
            if kind == "index":
                table.indexes.append(f"INDEX ({', '.join(cols)})")
            elif kind == "unique":
                table.indexes.append(f"UNIQUE ({', '.join(cols)})")
                unique_sets.append(re.findall(r"(\w+)(?:\([^)]*\))?", cols_m.group(1)) if cols_m else [])
            elif kind == "id":
                table.indexes.append(f"PRIMARY KEY ({', '.join(cols)})")

        for target, attrs, optional in relations:
            rel = attr_arg(attrs, "@relation")
            if rel is None:
                continue
            fks = list_arg(rel, "fields")
            if not fks:
                continue  # back-relation side
            on_delete = re.search(r"onDelete\s*:\s*(\w+)", rel)
            table.foreign_keys.append(
                ForeignKey(
                    columns=[cname(f) for f in fks],
                    ref_table=target,  # model name; resolved to table name later
                    ref_columns=list_arg(rel, "references"),
                    on_delete=on_delete.group(1) if on_delete else "",
                    optional=optional,
                    one_to_one=any(sorted(u) == sorted(fks) for u in unique_sets),
                )
            )
            for f in fks:
                if f in fields and "FK" not in fields[f].constraints:
                    fields[f].constraints.append("FK")

        table.columns = list(fields.values())
        table.field_columns = {f: c.name for f, c in fields.items()}
        tables.append(table)

    by_model = {t.model: t for t in tables}
    for t in tables:
        for fk in t.foreign_keys:
            parent = by_model[fk.ref_table]
            fk.ref_columns = [parent.field_columns.get(f, f) for f in fk.ref_columns]
            fk.ref_table = parent.name
    return tables


# ── SQL parsing (tables without a Prisma model) ──────────────────────────────

IDENT = r'"?([A-Za-z_][\w]*)"?'
COL_KEYWORDS = {"NOT", "NULL", "DEFAULT", "PRIMARY", "UNIQUE", "REFERENCES", "CONSTRAINT", "CHECK", "GENERATED"}


def strip_sql_comments(sql: str) -> str:
    return re.sub(r"--[^\n]*", "", sql)


def split_top_level(body: str) -> list[str]:
    parts, depth, cur = [], 0, []
    for ch in body:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append("".join(cur).strip())
            cur = []
        else:
            cur.append(ch)
    if "".join(cur).strip():
        parts.append("".join(cur).strip())
    return parts


def unquote_list(text: str) -> list[str]:
    return [x.strip().strip('"') for x in text.split(",")]


def parse_sql_tables(known: set[str], extra_docs: dict[str, str]) -> list[Table]:
    tables: dict[str, Table] = {}
    for mig in sorted(p for p in MIGRATIONS.iterdir() if (p / "migration.sql").is_file()):
        raw = (mig / "migration.sql").read_text()
        sql = strip_sql_comments(raw)
        for m in re.finditer(rf"CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?{IDENT}\s*\(", sql, re.I):
            name = m.group(1)
            if name in known or name in tables:
                continue
            body = balanced(sql, m.end() - 1)
            t = Table(name=name, source=mig.name)
            for part in split_top_level(body):
                head = part.split()[0].upper()
                if head in {"CONSTRAINT", "PRIMARY", "UNIQUE", "FOREIGN", "CHECK"}:
                    pk = re.search(r"PRIMARY\s+KEY\s*\(([^)]*)\)", part, re.I)
                    fk = re.search(
                        rf"FOREIGN\s+KEY\s*\(([^)]*)\)\s*REFERENCES\s+{IDENT}\s*\(([^)]*)\)(.*)", part, re.I | re.S
                    )
                    uq = re.match(r"(?:CONSTRAINT\s+\S+\s+)?UNIQUE\s*\(([^)]*)\)", part, re.I)
                    if pk:
                        for c in unquote_list(pk.group(1)):
                            col = next((x for x in t.columns if x.name == c), None)
                            if col and "PK" not in col.constraints:
                                col.constraints.insert(0, "PK")
                                col.nullable = False
                    if fk:
                        on_delete = re.search(r"ON\s+DELETE\s+(\w+(?:\s+NULL)?)", fk.group(4), re.I)
                        cols = unquote_list(fk.group(1))
                        t.foreign_keys.append(
                            ForeignKey(cols, fk.group(2), unquote_list(fk.group(3)), on_delete.group(1).title() if on_delete else "")
                        )
                        for c in t.columns:
                            if c.name in cols and "FK" not in c.constraints:
                                c.constraints.append("FK")
                    if uq:
                        t.indexes.append(f"UNIQUE ({', '.join(unquote_list(uq.group(1)))})")
                    continue
                cm = re.match(rf"{IDENT}\s+(.*)$", part, re.S)
                cname, rest = cm.group(1), " ".join(cm.group(2).split())
                tokens = rest.split(" ")
                type_tokens = []
                for tok in tokens:
                    if tok.upper() in COL_KEYWORDS:
                        break
                    type_tokens.append(tok)
                ctype = " ".join(type_tokens).lower()
                tail = rest[len(" ".join(type_tokens)) :]
                col = Column(name=cname, type=ctype, nullable=not re.search(r"NOT\s+NULL|PRIMARY\s+KEY", tail, re.I))
                d = re.search(r"DEFAULT\s+('(?:[^']|'')*'(?:::\w+)?|\S+(?:\s*\(\s*\))?)", tail, re.I)
                if d:
                    col.default = d.group(1)
                if re.search(r"PRIMARY\s+KEY", tail, re.I):
                    col.constraints.append("PK")
                if re.search(r"\bUNIQUE\b", tail, re.I):
                    col.constraints.append("UNIQUE")
                t.columns.append(col)
            tables[name] = t

        for m in re.finditer(
            rf"CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?\S+\s+ON\s+{IDENT}\s*\(([^;]*?)\)\s*;", sql, re.I
        ):
            name = m.group(2)
            if name in tables:
                cols = ", ".join(" ".join(c.replace('"', "").split()) for c in split_top_level(m.group(3)))
                tables[name].indexes.append(f"{'UNIQUE' if m.group(1) else 'INDEX'} ({cols})")

        for m in re.finditer(rf"COMMENT\s+ON\s+TABLE\s+{IDENT}\s+IS\s+'((?:[^']|'')*)'", sql, re.I):
            if m.group(1) in tables:
                tables[m.group(1)].description = m.group(2).replace("''", "'")
        for m in re.finditer(rf"COMMENT\s+ON\s+COLUMN\s+{IDENT}\.{IDENT}\s+IS\s+'((?:[^']|'')*)'", sql, re.I):
            t = tables.get(m.group(1))
            col = next((c for c in t.columns if c.name == m.group(2)), None) if t else None
            if col:
                col.note = m.group(3).replace("''", "'")

    for t in tables.values():
        if t.name in extra_docs:
            extra = extra_docs[t.name]
            base = t.description.rstrip()
            if base and not base.endswith((".", "!", "?")):
                base += "."
            t.description = f"{base} {extra}".strip()
    return list(tables.values())


# ── Rendering ────────────────────────────────────────────────────────────────


def md(text: str) -> str:
    return text.replace("|", "\\|").replace("\n", " ")


def anchor(name: str) -> str:
    return "table-" + re.sub(r"[^a-z0-9_-]", "", name.lower())


def first_sentence(text: str) -> str:
    m = re.match(r"(.+?[.!?])(\s|$)", text)
    return (m.group(1) if m else text).strip()


def mermaid_type(col: Column) -> str:
    return re.sub(r"[^a-z0-9_]", "", col.type.split("(")[0].replace(" ", "_").replace("[]", "_array")) or "unknown"


def render(tables: list[Table]) -> str:
    out: list[str] = [BEGIN, ""]
    out.append(
        "> Generated from `backend/prisma/schema.prisma` and `backend/prisma/migrations/*/migration.sql` by "
        "`python3 backend/scripts/generate_schema_docs.py`. **Do not edit by hand.** Describe a Prisma table "
        "with `///` comments on the model and its fields. Describe a raw-SQL table with `COMMENT ON TABLE` "
        "or in `backend/prisma/schema-docs.json`. CI (`.github/workflows/schema-docs.yml`) fails when this "
        "section is out of date."
    )
    out += ["", f"**{len(tables)} tables:** {sum(t.source == 'prisma' for t in tables)} Prisma models and "
            f"{sum(t.source != 'prisma' for t in tables)} tables created only by raw-SQL migrations.", ""]

    out += ["### Table index", "", "| Table | Defined in | Purpose |", "|---|---|---|"]
    for t in tables:
        src = f"Prisma model `{t.model}`" if t.source == "prisma" else f"SQL migration `{t.source}`"
        out.append(f"| [`{t.name}`](#{anchor(t.name)}) | {src} | {md(first_sentence(t.description))} |")

    # ER diagram
    related = {t.name for t in tables if t.foreign_keys} | {fk.ref_table for t in tables for fk in t.foreign_keys}
    out += ["", "### Entity-relationship diagram", ""]
    out.append(
        "Foreign-key relationships between tables. Only key columns are shown; see each table below for every column."
    )
    out += ["", "```mermaid", "erDiagram"]
    for t in tables:
        for fk in t.foreign_keys:
            parent = "||" if not fk.optional else "|o"
            child = "o|" if fk.one_to_one else "o{"
            label = ", ".join(fk.columns)
            out.append(f'    {fk.ref_table} {parent}--{child} {t.name} : "{label}"')
    for t in tables:
        if t.name not in related:
            continue
        keys = [c for c in t.columns if {"PK", "FK", "UNIQUE"} & set(c.constraints)]
        out.append(f"    {t.name} {{")
        for c in keys:
            tags = ",".join(x for x in ("PK", "FK", "UK") if (x if x != "UK" else "UNIQUE") in c.constraints)
            out.append(f"        {mermaid_type(c)} {c.name} {tags}")
        out.append("    }")
    out += ["```", ""]
    standalone = [t.name for t in tables if t.name not in related]
    out.append(
        "Tables with no foreign keys (linked to others only by convention, e.g. by public key or project ID): "
        + ", ".join(f"[`{n}`](#{anchor(n)})" for n in standalone)
        + "."
    )

    # Per-table reference
    out += ["", "### Tables", ""]
    for t in tables:
        out.append(f'<a id="{anchor(t.name)}"></a>')
        out.append("")
        title = t.name if t.source != "prisma" or t.model == t.name else f"{t.name} (model `{t.model}`)"
        out.append(f"#### {title}")
        out.append("")
        src = "`backend/prisma/schema.prisma`" if t.source == "prisma" else f"`backend/prisma/migrations/{t.source}/migration.sql` (no Prisma model)"
        out.append(f"{t.description}")
        out.append("")
        out.append(f"*Defined in:* {src}")
        out += ["", "| Column | Type | Null | Default | Constraints | Notes |", "|---|---|---|---|---|---|"]
        for c in t.columns:
            out.append(
                f"| `{c.name}` | `{c.type}` | {'yes' if c.nullable else 'no'} | "
                f"{('`' + md(c.default) + '`') if c.default else ''} | {' '.join(c.constraints)} | {md(c.note)} |"
            )
        if t.foreign_keys:
            out += ["", "**Relationships:**", ""]
            for fk in t.foreign_keys:
                card = "one-to-one" if fk.one_to_one else "many-to-one"
                extra = f", on delete {fk.on_delete}" if fk.on_delete else ""
                opt = ", optional" if fk.optional else ""
                out.append(
                    f"- `{', '.join(fk.columns)}` → [`{fk.ref_table}`](#{anchor(fk.ref_table)})"
                    f"`.{', '.join(fk.ref_columns)}` ({card}{opt}{extra})"
                )
        if t.indexes:
            out += ["", "**Indexes and constraints:** " + "; ".join(f"`{i}`" for i in t.indexes)]
        out.append("")
    out.append(END)
    return "\n".join(out)


def build() -> str:
    extra_docs = json.loads(EXTRA_DOCS.read_text()) if EXTRA_DOCS.exists() else {}
    extra_docs = {k: v for k, v in extra_docs.items() if not k.startswith("$")}
    prisma = parse_prisma(SCHEMA.read_text())
    sql_only = parse_sql_tables({t.name for t in prisma}, extra_docs)
    tables = prisma + sql_only
    for t in tables:
        t.description = " ".join(t.description.split())
        for c in t.columns:
            c.note = " ".join(c.note.split())
    missing = [t for t in tables if not t.description]
    if missing:
        for t in missing:
            hint = (
                f"add a /// comment above `model {t.model}` in backend/prisma/schema.prisma"
                if t.source == "prisma"
                else f'add "{t.name}" to backend/prisma/schema-docs.json'
            )
            print(f"error: table {t.name} has no description: {hint}", file=sys.stderr)
        sys.exit(1)
    return render(tables)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="exit 1 if docs/DATABASE_SCHEMA.md is out of date")
    args = ap.parse_args()

    generated = build()
    doc = DOC.read_text()
    if BEGIN not in doc or END not in doc:
        print(f"error: {DOC} is missing the generated-section markers:\n  {BEGIN}\n  {END}", file=sys.stderr)
        return 1
    before, rest = doc.split(BEGIN, 1)
    after = rest.split(END, 1)[1]
    updated = before + generated + after

    if args.check:
        if updated != doc:
            print(
                "error: docs/DATABASE_SCHEMA.md is out of date with backend/prisma. "
                "Run `python3 backend/scripts/generate_schema_docs.py` and commit the result.",
                file=sys.stderr,
            )
            return 1
        print("docs/DATABASE_SCHEMA.md is up to date.")
        return 0

    DOC.write_text(updated)
    print(f"Updated {DOC.relative_to(REPO)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
