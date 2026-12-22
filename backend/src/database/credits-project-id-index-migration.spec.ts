/**
 * Tests for the 20261218000000_add_credits_project_id_index migration (#1692).
 *
 * No live Postgres is required: these assert the migration and the Prisma
 * schema agree, so `prisma migrate diff` stays clean and the index ships.
 * The query plan itself is verified with scripts/verify-credits-project-index.sql.
 */

import * as fs from 'fs';
import * as path from 'path';

const BACKEND_ROOT = path.resolve(__dirname, '..', '..');
const MIGRATIONS_DIR = path.join(BACKEND_ROOT, 'prisma', 'migrations');
const MIGRATION_NAME = '20261218000000_add_credits_project_id_index';
const MIGRATION_DIR = path.join(MIGRATIONS_DIR, MIGRATION_NAME);
const SCHEMA_PRISMA = path.join(BACKEND_ROOT, 'prisma', 'schema.prisma');

const stripSqlComments = (sql: string) =>
  sql.replace(/--.*$/gm, '').replace(/\s+/g, ' ').trim();

describe('credits_project_id_idx migration (#1692)', () => {
  const up = stripSqlComments(fs.readFileSync(path.join(MIGRATION_DIR, 'migration.sql'), 'utf8'));
  const down = stripSqlComments(fs.readFileSync(path.join(MIGRATION_DIR, 'rollback.sql'), 'utf8'));
  const schema = fs.readFileSync(SCHEMA_PRISMA, 'utf8');

  it('creates a single-column index on CreditBatch.projectId', () => {
    expect(up).toMatch(
      /CREATE INDEX IF NOT EXISTS "credits_project_id_idx" ON "CreditBatch"\("projectId"\);/,
    );
  });

  it('is purely additive', () => {
    expect(up).not.toMatch(/\b(DROP|TRUNCATE|DELETE FROM|ALTER TABLE)\b/i);
  });

  it('rollback drops only the new index', () => {
    expect(down).toBe('DROP INDEX IF EXISTS "credits_project_id_idx";');
  });

  it('is declared on the CreditBatch model in schema.prisma with the same name', () => {
    const model = schema.match(/model CreditBatch \{[\s\S]*?\n\}/);
    expect(model).not.toBeNull();
    expect(model![0]).toMatch(/@@index\(\[projectId\], map: "credits_project_id_idx"\)/);
  });

  it('runs after the core schema migration that creates CreditBatch', () => {
    const dirs = fs
      .readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d{14}_/.test(d.name))
      .map((d) => d.name)
      .sort();
    expect(dirs.indexOf(MIGRATION_NAME)).toBeGreaterThan(
      dirs.indexOf('20260420000000_init_core_schema'),
    );
  });
});
