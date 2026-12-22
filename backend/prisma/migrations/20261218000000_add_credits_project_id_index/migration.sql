-- #1692: project-scoped credit queries (SELECT * FROM "CreditBatch" WHERE "projectId" = $1)
-- were planned as a sequential scan on large tables. Add a dedicated
-- single-column B-tree index on projectId.
--
-- IF NOT EXISTS keeps the migration idempotent for environments where the
-- index was hot-fixed by hand. On very large production tables, operators may
-- prefer to pre-create it with CREATE INDEX CONCURRENTLY before deploying
-- (Prisma runs migrations inside a transaction, where CONCURRENTLY is not
-- allowed); this statement then becomes a no-op.
CREATE INDEX IF NOT EXISTS "credits_project_id_idx" ON "CreditBatch"("projectId");
