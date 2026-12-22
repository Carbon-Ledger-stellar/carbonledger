#!/usr/bin/env node
// scripts/check-docs.mjs — documentation consistency checks run in CI
// (.github/workflows/docs-check.yml). No dependencies beyond Node >= 18.
//
// Checks:
//   1. index     — docs/README.md links to every document in docs/, and every
//                  relative link (and #anchor) in the index resolves.
//   2. links     — relative links and #anchors resolve in the strictly checked
//                  docs (STRICT_LINK_DOCS below).
//   3. scripts   — every `scripts/...` path mentioned anywhere in docs/ exists
//                  on disk (relative to the repo root or to the doc).
//   4. api-paths — API_INTEGRATION_GUIDE.md only uses versioned /api/v1/ routes
//                  and no doc uses removed /api/v0/ routes.
//   4b. rubric   — METHODOLOGY_SCORING_RUBRIC.md header version matches the
//                  newest Changelog entry.
//   5. syntax    — ```javascript / ```python blocks in the integration guide
//                  and the runnable examples in docs/examples/ parse.
//
// Usage: node scripts/check-docs.mjs        (exit 1 on any failure)

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, 'docs');
const INDEX = path.join(DOCS, 'README.md');
const API_GUIDE = path.join(DOCS, 'API_INTEGRATION_GUIDE.md');
const EXAMPLES = path.join(DOCS, 'examples', 'api-integration');

// Docs whose every relative link and anchor is checked.
const STRICT_LINK_DOCS = [
  'README.md',
  'API_INTEGRATION_GUIDE.md',
  'UPGRADE_TEST_README.md',
  'METHODOLOGY_SCORING_RUBRIC.md',
  'examples/api-integration/README.md',
].map((p) => path.join(DOCS, p));

// Docs that describe proposed (not yet written) work, so may name scripts
// that do not exist yet.
const SCRIPT_CHECK_EXEMPT = new Set([path.join(DOCS, 'ISSUE_BACKLOG.md')]);

// Package roots a doc may `cd` into before running `scripts/...`.
const PACKAGE_DIRS = ['backend', 'frontend', 'contracts', 'oracle', 'indexer'].map((d) => path.join(ROOT, d));

// Lines between these markers may show legacy (pre-v1) API paths, e.g. in
// migration notes.
const LEGACY_START = '<!-- docs-check:legacy-paths -->';
const LEGACY_END = '<!-- /docs-check:legacy-paths -->';

const failures = [];
const fail = (check, file, line, msg) =>
  failures.push(`[${check}] ${path.relative(ROOT, file)}${line ? `:${line}` : ''} — ${msg}`);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const read = (f) => fs.readFileSync(f, 'utf8');

/** Replace fenced code blocks with blank lines so line numbers are kept. */
function stripCodeFences(text) {
  let inFence = false;
  return text
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence;
        return '';
      }
      return inFence ? '' : line;
    })
    .join('\n');
}

/** GitHub-style heading slugs for a markdown file. */
const slugCache = new Map();
function headingSlugs(file) {
  if (slugCache.has(file)) return slugCache.get(file);
  const slugs = new Set();
  const counts = new Map();
  for (const line of stripCodeFences(read(file)).split('\n')) {
    const m = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const base = m[1]
      .replace(/<[^>]+>/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[`*_~]/g, '')
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .replace(/\s/g, '-');
    const n = counts.get(base) ?? 0;
    counts.set(base, n + 1);
    slugs.add(n === 0 ? base : `${base}-${n}`);
  }
  // Explicit HTML anchors: <a id="x"> / <a name="x">
  for (const m of read(file).matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) slugs.add(m[1]);
  slugCache.set(file, slugs);
  return slugs;
}

/** Yields { target, line } for every inline markdown link outside code. */
function* markdownLinks(file) {
  const lines = stripCodeFences(read(file)).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/`[^`]*`/g, '');
    for (const m of line.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
      yield { target: m[1], line: i + 1 };
    }
  }
}

function checkLinks(check, file) {
  const linked = new Set();
  for (const { target, line } of markdownLinks(file)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // http:, mailto:, ...
    const [rawPath, anchor] = target.split('#');
    const resolved = rawPath ? path.resolve(path.dirname(file), decodeURI(rawPath)) : file;
    if (!fs.existsSync(resolved)) {
      fail(check, file, line, `broken link: ${target}`);
      continue;
    }
    linked.add(resolved);
    if (anchor && resolved.endsWith('.md') && fs.statSync(resolved).isFile()) {
      if (!headingSlugs(resolved).has(anchor.toLowerCase())) {
        fail(check, file, line, `missing anchor #${anchor} in ${path.relative(ROOT, resolved)}`);
      }
    }
  }
  return linked;
}

// ── 1 + 2. Index completeness and links ─────────────────────────────────────
const allDocs = walk(DOCS);
const mdDocs = allDocs.filter((f) => f.endsWith('.md'));

for (const file of STRICT_LINK_DOCS) {
  if (!fs.existsSync(file)) {
    fail('links', file, 0, 'file is listed in STRICT_LINK_DOCS but does not exist');
    continue;
  }
  const linked = checkLinks(file === INDEX ? 'index' : 'links', file);
  if (file !== INDEX) continue;

  // Every document must be reachable from the index: top-level docs directly;
  // a sub-folder through its own README.md if it has one, otherwise per file.
  const linkedDirs = new Set([...linked].map((p) => (p.endsWith('README.md') ? path.dirname(p) : p)));
  for (const doc of mdDocs) {
    if (doc === INDEX) continue;
    const rel = path.relative(DOCS, doc).split(path.sep);
    if (rel.length === 1) {
      if (!linked.has(doc)) fail('index', INDEX, 0, `not linked from the index: docs/${rel[0]}`);
      continue;
    }
    const topDir = path.join(DOCS, rel[0]);
    const covered = fs.existsSync(path.join(topDir, 'README.md'))
      ? linkedDirs.has(topDir) || linked.has(topDir)
      : linked.has(doc);
    if (!covered) fail('index', INDEX, 0, `not linked from the index: docs/${rel.join('/')}`);
  }
}

// ── 3. Script references ────────────────────────────────────────────────────
const SCRIPT_RE =
  /(?<![\w./-])((?:\.{1,2}\/)*(?:[\w-]+\/)*scripts\/[\w./-]*?[\w-]+\.(?:sh|bash|js|mjs|cjs|ts|py|ps1))(?![\w.-])/g;
for (const file of mdDocs) {
  if (SCRIPT_CHECK_EXEMPT.has(file)) continue;
  const lines = read(file).split('\n');
  lines.forEach((text, i) => {
    for (const m of text.matchAll(SCRIPT_RE)) {
      const ref = m[1];
      const prefix = text.slice(Math.max(0, m.index - 8), m.index);
      if (/https?:\/\/\S*$/.test(text.slice(0, m.index))) continue; // part of a URL
      if (/[/~$]$/.test(prefix)) continue; // absolute / home / env-var paths
      // Docs often say "cd backend" first, so also try each package root.
      const candidates = [ROOT, path.dirname(file), ...PACKAGE_DIRS].map((base) => path.resolve(base, ref));
      if (!candidates.some((c) => fs.existsSync(c))) {
        fail('scripts', file, i + 1, `references a script that does not exist: ${ref}`);
      }
    }
  });
}

// ── 4. API paths in the integration guide ───────────────────────────────────
for (const file of mdDocs) {
  let legacy = false;
  read(file)
    .split('\n')
    .forEach((text, i) => {
      if (text.includes(LEGACY_START)) legacy = true;
      if (text.includes(LEGACY_END)) legacy = false;
      if (legacy) return;
      // IPFS's own HTTP API (Kubo, port 5001) legitimately lives at /api/v0.
      const isIpfs = /ipfs|:5001/i.test(text);
      if (!isIpfs && /\/api\/v0(\/|\b)/.test(text)) fail('api-paths', file, i + 1, 'uses a removed /api/v0/ route');
      if (file === API_GUIDE) {
        for (const m of text.matchAll(/\/api\/(?!v\d+\b)([\w:{}<>-]+)/g)) {
          fail('api-paths', file, i + 1, `unversioned route /api/${m[1]} — use /api/v1/${m[1]}`);
        }
      }
    });
}

// ── 4b. Methodology rubric version ↔ changelog ──────────────────────────────
{
  const rubric = path.join(DOCS, 'METHODOLOGY_SCORING_RUBRIC.md');
  const text = read(rubric);
  const header = /\*\*Rubric version:\*\*\s*(v[\d.]+)/.exec(text)?.[1];
  const changelog = text.split(/^## Changelog\s*$/m)[1];
  const newest = changelog && /^\|\s*(v[\d.]+)\s*\|/m.exec(changelog)?.[1];
  if (!header) fail('rubric', rubric, 0, 'missing "**Rubric version:** vX.Y" header');
  else if (!changelog) fail('rubric', rubric, 0, 'missing "## Changelog" section');
  else if (header !== newest) {
    fail('rubric', rubric, 0, `header version ${header} does not match newest changelog entry ${newest ?? '(none)'}`);
  }
}

// ── 5. Syntax of code examples ──────────────────────────────────────────────
function syntaxCheck(lang, source, label) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-check-'));
  try {
    if (lang === 'js') {
      const f = path.join(tmp, 'snippet.mjs');
      fs.writeFileSync(f, source);
      execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    } else {
      const f = path.join(tmp, 'snippet.py');
      fs.writeFileSync(f, source);
      const code = 'import ast,sys; ast.parse(open(sys.argv[1]).read(), sys.argv[1])';
      execFileSync('python3', ['-c', code, f], { stdio: 'pipe' });
    }
  } catch (err) {
    if (err.code === 'ENOENT') {
      console.warn(`warning: python3 not found — skipped syntax check of ${label}`);
      return;
    }
    const out = String(err.stderr || err.message).trim().split('\n');
    const detail = out.find((l) => /SyntaxError|Error:/.test(l)) ?? out.slice(-1)[0];
    failures.push(`[syntax] ${label} — ${detail}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

{
  const lines = read(API_GUIDE).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const open = /^```(javascript|js|python|py)\s*$/.exec(lines[i]);
    if (!open) continue;
    const start = i + 1;
    let end = start;
    while (end < lines.length && !/^```\s*$/.test(lines[end])) end++;
    const lang = open[1].startsWith('p') ? 'py' : 'js';
    syntaxCheck(lang, lines.slice(start, end).join('\n'), `${path.relative(ROOT, API_GUIDE)}:${start}`);
    i = end;
  }
}

if (fs.existsSync(EXAMPLES)) {
  for (const f of walk(EXAMPLES)) {
    if (/\.(mjs|js)$/.test(f)) syntaxCheck('js', read(f), path.relative(ROOT, f));
    if (f.endsWith('.py')) syntaxCheck('py', read(f), path.relative(ROOT, f));
  }
} else {
  failures.push(`[syntax] ${path.relative(ROOT, EXAMPLES)} — runnable examples directory is missing`);
}

// ── Report ──────────────────────────────────────────────────────────────────
if (failures.length) {
  console.error(`docs check failed (${failures.length} problem${failures.length === 1 ? '' : 's'}):\n`);
  for (const f of failures) console.error(`  ${f}`);
  process.exit(1);
}
console.log(`docs check passed (${mdDocs.length} markdown files scanned)`);
