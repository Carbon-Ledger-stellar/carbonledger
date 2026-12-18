# Acceptance Criteria Verification — Traceability Matrix

<!-- GENERATED FILE: do not edit by hand.
     Source: backend/test/acceptance-criteria.json + `// @ac` annotations in test files.
     Regenerate: node scripts/generate-traceability-matrix.js -->

This matrix links each acceptance criterion in [`backend/test/ACCEPTANCE_CRITERIA_CHECKLIST.md`](../backend/test/ACCEPTANCE_CRITERIA_CHECKLIST.md) to the test file and test name that verifies it.

**Coverage:** 7 of 8 criteria have at least one automated test. **1 gap(s)** are listed below.

## Matrix

| ID | Area | Criterion | Status | Verified by (test file — test name) |
|----|------|-----------|--------|-------------------------------------|
| AC-TESTDB-01 | Test infrastructure | Test DB is spun up in CI via Docker | ❌ **Gap** | _No annotated test._ CI configuration only (.github/workflows/backend-tests.yml, backend/docker-compose.test.yml); no automated test asserts it |
| AC-AUTH-01 | Auth | Valid signature → JWT issued | ✅ Covered | [`backend/test/auth.e2e-spec.ts`](../backend/test/auth.e2e-spec.ts) — "should issue JWT for valid signature (public key)" |
| AC-AUTH-02 | Auth | Invalid signature or token → 401 | ✅ Covered | [`backend/test/auth.e2e-spec.ts`](../backend/test/auth.e2e-spec.ts) — "should return 401 for invalid signature (missing publicKey)"<br>[`backend/test/auth.e2e-spec.ts`](../backend/test/auth.e2e-spec.ts) — "should reject requests without token"<br>[`backend/test/auth.e2e-spec.ts`](../backend/test/auth.e2e-spec.ts) — "should reject requests with invalid token" |
| AC-RBAC-01 | RBAC | Corporation cannot call verifier endpoints → 403 | ✅ Covered | [`backend/test/rbac.e2e-spec.ts`](../backend/test/rbac.e2e-spec.ts) — "should return 403 when corporation tries to access verifier endpoints"<br>[`backend/test/rbac.e2e-spec.ts`](../backend/test/rbac.e2e-spec.ts) — "should return 403 when corporation tries to review verifier application"<br>[`backend/test/rbac.e2e-spec.ts`](../backend/test/rbac.e2e-spec.ts) — "should prevent corporation from listing verifier applications"<br>[`backend/test/rbac.e2e-spec.ts`](../backend/test/rbac.e2e-spec.ts) — "should prevent corporation from viewing verifier details" |
| AC-RBAC-02 | RBAC | Reviewing verifier applications is admin-only | ✅ Covered | [`backend/test/rbac.e2e-spec.ts`](../backend/test/rbac.e2e-spec.ts) — "should return 403 when corporation tries to review verifier application"<br>[`backend/test/rbac.e2e-spec.ts`](../backend/test/rbac.e2e-spec.ts) — "should prevent verifier from reviewing applications (admin only)"<br>[`backend/test/rbac.e2e-spec.ts`](../backend/test/rbac.e2e-spec.ts) — "should allow only admin to review verifier applications" |
| AC-CERT-01 | Certificate | Retired credit → certificate retrievable | ✅ Covered | [`backend/test/certificate.e2e-spec.ts`](../backend/test/certificate.e2e-spec.ts) — "should retrieve certificate metadata for retired credit"<br>[`backend/test/certificate.e2e-spec.ts`](../backend/test/certificate.e2e-spec.ts) — "should complete the full certificate generation lifecycle" |
| AC-CERT-02 | Certificate | Non-existent retirement → 404 | ✅ Covered | [`backend/test/certificate.e2e-spec.ts`](../backend/test/certificate.e2e-spec.ts) — "should return 404 for non-existent retirement"<br>[`backend/test/certificate.e2e-spec.ts`](../backend/test/certificate.e2e-spec.ts) — "should return 404 for non-existent retirement PDF"<br>[`backend/test/certificate.e2e-spec.ts`](../backend/test/certificate.e2e-spec.ts) — "should return 404 for non-existent retirement status" |
| AC-CERT-03 | Certificate | Certificate contains all required fields and valid serial numbers | ✅ Covered | [`backend/test/certificate.e2e-spec.ts`](../backend/test/certificate.e2e-spec.ts) — "should include all required fields for PDF certificate generation"<br>[`backend/test/certificate.e2e-spec.ts`](../backend/test/certificate.e2e-spec.ts) — "should return valid serial numbers and range" |

## Gaps (untested criteria)

- ❌ **AC-TESTDB-01** — Test DB is spun up in CI via Docker _(CI configuration only (.github/workflows/backend-tests.yml, backend/docker-compose.test.yml); no automated test asserts it)_

## How to maintain this matrix

1. Add or edit criteria in `backend/test/acceptance-criteria.json` (stable IDs such as `AC-AUTH-03`).
2. Put a comment directly above each test that verifies a criterion:

   ```ts
   // @ac AC-AUTH-01
   it('should issue JWT for valid signature (public key)', async () => { ... });
   ```

   Several IDs may be listed, separated by commas: `// @ac AC-RBAC-01, AC-RBAC-02`.
3. Regenerate: `node scripts/generate-traceability-matrix.js` (or `npm run ac:matrix` in `backend/`).
4. CI (`backend-tests.yml`) runs the script with `--check` and fails if this file is stale or an annotation references an unknown ID.
5. Regenerating and committing this file is part of the [release checklist](./RELEASE_PROCESS.md#common-all-off-chain-artifacts).
