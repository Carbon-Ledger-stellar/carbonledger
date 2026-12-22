"""Tests for scripts/generate_env_reference.py.

Run: python3 -m unittest scripts/test_generate_env_reference.py -v
"""

from __future__ import annotations

import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import generate_env_reference as gen  # noqa: E402

SAMPLE = textwrap.dedent(
    """\
    # Preamble mentioning FAKE_VAR=ignored is not parsed.

    # ── Core ──────────────
    # @required Database URL.
    # @sensitive
    DATABASE_URL=
    # Shared description for a run.
    A_ONE=1
    A_TWO="two | pipes"
    # @secret JWT_SECRET @required — Signs tokens.
    # Optional tracing endpoint.
    # TRACE_URL=http://localhost:4318

    # ── Extras ──────────────
    UNDOCUMENTED=x
    """
)


def parse(text: str) -> list[gen.Section]:
    with tempfile.NamedTemporaryFile("w", suffix=".env", delete=False) as fh:
        fh.write(text)
    return gen.parse_env_example(Path(fh.name))


class ParseTests(unittest.TestCase):
    def setUp(self) -> None:
        self.sections = parse(SAMPLE)
        self.vars = {v.name: v for s in self.sections for v in s.variables}

    def test_preamble_is_ignored(self) -> None:
        self.assertNotIn("FAKE_VAR", self.vars)

    def test_sections(self) -> None:
        self.assertEqual([s.title for s in self.sections], ["Core", "Extras"])

    def test_required_and_sensitive_tags(self) -> None:
        db = self.vars["DATABASE_URL"]
        self.assertTrue(db.required)
        self.assertTrue(db.sensitive)
        self.assertEqual(db.description, "Database URL.")

    def test_run_shares_description_and_strips_quotes(self) -> None:
        self.assertEqual(self.vars["A_ONE"].description, "Shared description for a run.")
        self.assertEqual(self.vars["A_TWO"].description, "Shared description for a run.")
        self.assertEqual(self.vars["A_TWO"].default, "two | pipes")

    def test_secret_declaration(self) -> None:
        jwt = self.vars["JWT_SECRET"]
        self.assertTrue(jwt.secret_manager and jwt.sensitive and jwt.required)
        self.assertEqual(jwt.description, "Signs tokens.")

    def test_commented_out_variable_is_optional(self) -> None:
        trace = self.vars["TRACE_URL"]
        self.assertTrue(trace.commented_out)
        self.assertFalse(trace.required)
        self.assertEqual(trace.description, "Optional tracing endpoint.")

    def test_undocumented_variable_is_reported(self) -> None:
        problems = gen.find_problems(self.sections)
        self.assertEqual(len(problems), 1)
        self.assertIn("UNDOCUMENTED has no description", problems[0])

    def test_duplicate_variable_is_reported(self) -> None:
        sections = parse("# ── S ──\n# d\nX=1\n# d\nX=2\n")
        self.assertTrue(any("already declared" in p for p in gen.find_problems(sections)))


class RenderTests(unittest.TestCase):
    def test_render_escapes_pipes_and_redacts_secrets(self) -> None:
        table = gen.render_table(parse(SAMPLE))
        self.assertIn("`two \\| pipes`", table)
        self.assertIn("| `JWT_SECRET` 🔒 | **Required** | — *(secrets manager)* |", table)
        self.assertTrue(table.startswith(gen.START_MARKER))
        self.assertTrue(table.endswith(gen.END_MARKER))

    def test_splice_replaces_only_marked_region(self) -> None:
        doc = f"before\n{gen.START_MARKER}\nold\n{gen.END_MARKER}\nafter\n"
        out = gen.splice(doc, f"{gen.START_MARKER}\nnew\n{gen.END_MARKER}")
        self.assertEqual(out, f"before\n{gen.START_MARKER}\nnew\n{gen.END_MARKER}\nafter\n")


class RepoTests(unittest.TestCase):
    def test_repository_env_example_is_fully_documented(self) -> None:
        self.assertEqual(gen.find_problems(gen.parse_env_example()), [])


if __name__ == "__main__":
    unittest.main()
