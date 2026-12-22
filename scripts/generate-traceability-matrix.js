#!/usr/bin/env node
/**
 * Acceptance-criteria traceability matrix generator.
 *
 * Reads the criteria registry (backend/test/acceptance-criteria.json), scans
 * test files for `// @ac <ID>[, <ID>...]` annotations placed directly above an
 * `it(...)` / `test(...)` call, and writes docs/ACCEPTANCE_CRITERIA_VERIFICATION.md
 * mapping each criterion to the test file + test name that verifies it.
 * Criteria with no annotated test are listed as gaps.
 *
 * Usage (from the repo root):
 *   node scripts/generate-traceability-matrix.js          # regenerate the doc
 *   node scripts/generate-traceability-matrix.js --check  # exit 1 if the doc is stale
 *                                                         # or an annotation names an unknown ID
 *
 * No dependencies: Node.js 18+ only.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const REGISTRY = path.join(ROOT, 'backend/test/acceptance-criteria.json');
const OUTPUT = path.join(ROOT, 'docs/ACCEPTANCE_CRITERIA_VERIFICATION.md');
const SCAN_DIRS = ['backend/test', 'backend/src'];
const TEST_FILE = /\.(e2e-spec|spec|test)\.[cm]?[jt]sx?$/;
const AC_LINE = /^\s*\/\/\s*@ac\s+(.+?)\s*$/;
const TEST_CALL = /^\s*(?:it|test)(?:\.(?:only|skip|each\([^)]*\)))?\(\s*(['"`])((?:\\.|(?!\1).)*)\1/;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (TEST_FILE.test(entry.name)) out.push(full);
  }
  return out;
}

function scanFile(file) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const found = [];
  let pending = [];
  let pendingLine = 0;

  lines.forEach((line, i) => {
    const ac = line.match(AC_LINE);
    if (ac) {
      pending.push(...ac[1].split(/[\s,]+/).filter(Boolean));
      pendingLine = pendingLine || i + 1;
      return;
    }
    if (!pending.length) return;
    const call = line.match(TEST_CALL);
    if (call) {
      for (const id of pending) found.push({ id, file: rel, line: i + 1, name: call[2] });
      pending = [];
      pendingLine = 0;
    } else if (line.trim() !== '' && !line.trim().startsWith('//')) {
      throw new Error(`${rel}:${pendingLine}: @ac annotation is not directly above an it()/test() call`);
    }
  });
  return found;
}

function render(registry, byId, unknown) {
  const rows = [];
  const gaps = [];
  for (const c of registry.criteria) {
    const tests = byId.get(c.id) || [];
    if (!tests.length) gaps.push(c);
    const status = tests.length ? '✅ Covered' : '❌ **Gap**';
    const refs = tests.length
      ? tests.map((t) => `[\`${t.file}\`](../${t.file}) — "${t.name.replace(/\|/g, '\\|')}"`).join('<br>')
      : `_No annotated test._ ${c.verifiedBy ? c.verifiedBy : ''}`.trim();
    rows.push(`| ${c.id} | ${c.area} | ${c.title} | ${status} | ${refs} |`);
  }
  const covered = registry.criteria.length - gaps.length;

  return [
    '# Acceptance Criteria Verification — Traceability Matrix',
    '',
    '<!-- GENERATED FILE: do not edit by hand.',
    '     Source: backend/test/acceptance-criteria.json + `// @ac` annotations in test files.',
    '     Regenerate: node scripts/generate-traceability-matrix.js -->',
    '',
    `This matrix links each acceptance criterion in [\`${registry.source}\`](../${registry.source}) to the test file and test name that verifies it.`,
    '',
    `**Coverage:** ${covered} of ${registry.criteria.length} criteria have at least one automated test. ${gaps.length ? `**${gaps.length} gap(s)** are listed below.` : 'No gaps.'}`,
    '',
    '## Matrix',
    '',
    '| ID | Area | Criterion | Status | Verified by (test file — test name) |',
    '|----|------|-----------|--------|-------------------------------------|',
    ...rows,
    '',
    '## Gaps (untested criteria)',
    '',
    ...(gaps.length
      ? gaps.map((g) => `- ❌ **${g.id}** — ${g.title}${g.verifiedBy ? ` _(${g.verifiedBy})_` : ''}`)
      : ['None. Every criterion has at least one annotated test.']),
    ...(unknown.length
      ? ['', '## Unknown criterion IDs', '', ...unknown.map((u) => `- \`${u.id}\` in [\`${u.file}:${u.line}\`](../${u.file}#L${u.line})`)]
      : []),
    '',
    '## How to maintain this matrix',
    '',
    '1. Add or edit criteria in `backend/test/acceptance-criteria.json` (stable IDs such as `AC-AUTH-03`).',
    '2. Put a comment directly above each test that verifies a criterion:',
    '',
    '   ```ts',
    '   // @ac AC-AUTH-01',
    "   it('should issue JWT for valid signature (public key)', async () => { ... });",
    '   ```',
    '',
    '   Several IDs may be listed, separated by commas: `// @ac AC-RBAC-01, AC-RBAC-02`.',
    '3. Regenerate: `node scripts/generate-traceability-matrix.js` (or `npm run ac:matrix` in `backend/`).',
    '4. CI (`backend-tests.yml`) runs the script with `--check` and fails if this file is stale or an annotation references an unknown ID.',
    '5. Regenerating and committing this file is part of the [release checklist](./RELEASE_PROCESS.md#common-all-off-chain-artifacts).',
    '',
  ].join('\n');
}

function main() {
  const check = process.argv.includes('--check');
  const registry = JSON.parse(fs.readFileSync(REGISTRY, 'utf8'));
  const ids = new Set(registry.criteria.map((c) => c.id));
  if (ids.size !== registry.criteria.length) throw new Error('Duplicate criterion IDs in registry');

  const annotations = SCAN_DIRS.flatMap((d) => walk(path.join(ROOT, d)))
    .sort()
    .flatMap(scanFile);
  const byId = new Map();
  const unknown = [];
  for (const a of annotations) {
    if (!ids.has(a.id)) { unknown.push(a); continue; }
    if (!byId.has(a.id)) byId.set(a.id, []);
    byId.get(a.id).push(a);
  }

  const doc = render(registry, byId, unknown);

  if (check) {
    const current = fs.existsSync(OUTPUT) ? fs.readFileSync(OUTPUT, 'utf8') : '';
    let failed = false;
    if (current !== doc) {
      console.error(`✗ ${path.relative(ROOT, OUTPUT)} is out of date. Run: node scripts/generate-traceability-matrix.js`);
      failed = true;
    }
    for (const u of unknown) {
      console.error(`✗ ${u.file}:${u.line}: unknown acceptance criterion "${u.id}"`);
      failed = true;
    }
    if (failed) process.exit(1);
    console.log('✓ Traceability matrix is up to date');
    return;
  }

  fs.writeFileSync(OUTPUT, doc);
  const gaps = registry.criteria.filter((c) => !byId.has(c.id)).length;
  console.log(`Wrote ${path.relative(ROOT, OUTPUT)}: ${registry.criteria.length} criteria, ${annotations.length} annotations, ${gaps} gap(s)`);
}

main();
