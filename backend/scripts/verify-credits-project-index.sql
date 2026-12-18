-- Verifies the credits_project_id_idx index (#1692) is used for project queries.
--
-- Usage:
--   psql "$DATABASE_URL" -v project_id="'<projectId>'" -f scripts/verify-credits-project-index.sql
--
-- Expected: the plan shows "Index Scan" or "Bitmap Index Scan" on
-- credits_project_id_idx (not "Seq Scan on \"CreditBatch\""), with an
-- execution time well under 50 ms for a typical project.

\echo 'Index definition:'
SELECT indexname, indexdef
FROM pg_indexes
WHERE tablename = 'CreditBatch' AND indexname = 'credits_project_id_idx';

ANALYZE "CreditBatch";

\echo 'Query plan for SELECT * FROM "CreditBatch" WHERE "projectId" = :project_id'
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM "CreditBatch" WHERE "projectId" = :project_id;
