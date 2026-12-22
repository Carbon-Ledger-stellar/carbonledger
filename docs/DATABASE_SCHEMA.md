# CarbonLedger Database Schema Reference

This document describes every table, field, relationship, and index in the CarbonLedger PostgreSQL database. It serves as the authoritative reference for the application's persistent data model. The [Complete Table Reference](#complete-table-reference), including the [ER diagram](#entity-relationship-diagram), is generated from `backend/prisma/schema.prisma` and the SQL migrations, and CI checks it for drift.

## Overview

The database is organized into four functional domains:

1. **Core Assets** — Projects, credits, retirements, marketplace listings
2. **Temporal History** — Full audit trail for compliance and point-in-time queries
3. **Observability** — Audit logs, oracle sync state, event logs
4. **Infrastructure** — Jobs, webhooks, idempotency, API keys

### Key Design Principles

- **Immutability where possible** — CreditEvent, RetirementRecord, and history tables are append-only
- **Soft deletes** — Use `deletedAt` + `retentionUntil` for GDPR compliance
- **Temporal versioning** — `started_at` and `ended_at` track state transitions
- **Decimal(18,2) for currency** — All carbon credits and prices use fixed-point arithmetic
- **HMAC signatures** — Audit logs and credit events are signed for tamper detection
- **Indexes for common queries** — Every WHERE clause and JOIN is indexed

---

## Core Assets Domain

### CarbonProject

**Purpose:** Project metadata, verification status, and aggregate credit statistics.

| Field | Type | Nullable | Constraints | Purpose |
|-------|------|----------|-------------|---------|
| id | CUID | NOT NULL | PRIMARY KEY | Internal database ID |
| projectId | String | NOT NULL | UNIQUE | External identifier (e.g., "proj-stellar-01") |
| name | String | NOT NULL | | Human-readable project name |
| description | Text | NULLABLE | | Markdown-formatted project description |
| methodology | String | NOT NULL | | Verification methodology (e.g., "Verra VCS") |
| country | String | NOT NULL | | ISO country code (e.g., "US", "BR") |
| projectType | String | NOT NULL | | Type of mitigation (e.g., "Wind Farm", "Forestry") |
| status | String | NOT NULL | DEFAULT("Pending") | Pending / Approved / Rejected / Active |
| vintageYear | Int | NOT NULL | | First year of credit eligibility |
| methodologyScore | Int | NOT NULL | | Verification score (1-100) |
| totalCreditsIssued | Decimal(18,2) | NOT NULL | DEFAULT(0) | Aggregate issuance (one-time value) |
| totalCreditsRetired | Decimal(18,2) | NOT NULL | DEFAULT(0) | Aggregate retirement (sum of retirements) |
| metadataCid | String | NOT NULL | | IPFS CID of project metadata |
| metadataHash | String | NULLABLE | | Keccak256 hash of metadata for verification |
| verifierAddress | String | NOT NULL | | Stellar public key of verifier |
| ownerAddress | String | NOT NULL | | Stellar public key of project owner |
| coordinates | JSON | NULLABLE | | GeoJSON point for map visualization |
| migrationVersion | String | NULLABLE | | Version tag if migrated from legacy system |
| lastMonitoringAt | DateTime | NULLABLE | | Timestamp of most recent monitoring submission |
| deletedAt | DateTime | NULLABLE | | Soft delete timestamp |
| deletionReason | String | NULLABLE | | Reason for deletion (compliance, fraud, etc.) |
| retentionUntil | DateTime | NULLABLE | | GDPR retention deadline; after this, purge anonymized data |
| started_at | DateTime | NOT NULL | DEFAULT(now()) | When this version became active |
| ended_at | DateTime | NULLABLE | | When this version ended (null = current) |
| createdAt | DateTime | NOT NULL | DEFAULT(now()) | Record creation timestamp |
| updatedAt | DateTime | NOT NULL | DEFAULT(now()) | Record last update timestamp |

**Relationships:**
- ←→ CreditBatch (1:N) — a project has many credit batches
- ←→ RetirementRecord (1:N) — a project has many retirement records
- ←→ MarketListing (1:N) — a project has many marketplace listings
- ←→ MonitoringData (1:N) — a project receives many monitoring submissions
- ←→ IPFSFile (1:N) — a project may have multiple attached files

**Indexes:**
```sql
CREATE INDEX idx_CarbonProject_methodology ON "CarbonProject"(methodology);
CREATE INDEX idx_CarbonProject_country ON "CarbonProject"(country);
CREATE INDEX idx_CarbonProject_status ON "CarbonProject"(status);
CREATE INDEX idx_CarbonProject_vintage ON "CarbonProject"(vintageYear);
CREATE INDEX idx_CarbonProject_created ON "CarbonProject"(createdAt);
CREATE INDEX idx_CarbonProject_compound ON "CarbonProject"(methodology, country, status);
CREATE INDEX idx_CarbonProject_temporal ON "CarbonProject"(started_at, ended_at);
```

**Example Query:**
```sql
-- Find all active projects in Brazil with Verra methodology
SELECT * FROM "CarbonProject"
WHERE country = 'BR' AND methodology = 'Verra VCS' AND status = 'Active'
  AND (ended_at IS NULL OR ended_at > now())
ORDER BY createdAt DESC;
```

---

### CreditBatch

**Purpose:** Tracks the issuance of a batch of carbon credits with serial number ranges.

| Field | Type | Nullable | Constraints | Purpose |
|-------|------|----------|-------------|---------|
| id | CUID | NOT NULL | PRIMARY KEY | Internal database ID |
| batchId | String | NOT NULL | UNIQUE | External batch identifier |
| projectId | String | NOT NULL | FOREIGN KEY | Reference to CarbonProject.projectId |
| vintageYear | Int | NOT NULL | | Year these credits were earned |
| amount | Decimal(18,2) | NOT NULL | | Total credits in batch (e.g., 10000.00) |
| serialStart | String | NOT NULL | | First serial number (e.g., "SERIAL-0001") |
| serialEnd | String | NOT NULL | | Last serial number (e.g., "SERIAL-10000") |
| status | String | NOT NULL | DEFAULT("Active") | Active / Retired / Burned / Delisted |
| metadataCid | String | NOT NULL | | IPFS CID of batch metadata |
| issuedAt | DateTime (TZ) | NOT NULL | DEFAULT(now()) | Timestamp batch was minted on-chain |
| deletedAt | DateTime | NULLABLE | | Soft delete timestamp |
| started_at | DateTime | NOT NULL | DEFAULT(now()) | When this version became active |
| ended_at | DateTime | NULLABLE | | When this version ended (null = current) |

**Relationships:**
- ←→ CarbonProject (N:1) — many batches belong to one project
- ←→ RetirementRecord (1:N) — a batch may have many retirement records (partial/full retirement)
- ←→ MarketListing (1:N) — a batch may have many marketplace listings
- ←→ IPFSFile (1:N) — a batch may have metadata files attached

**Indexes:**
```sql
CREATE INDEX idx_CreditBatch_projectId_vintage ON "CreditBatch"(projectId, vintageYear, status);
CREATE INDEX idx_CreditBatch_deletedAt ON "CreditBatch"(deletedAt);
CREATE INDEX idx_CreditBatch_temporal ON "CreditBatch"(started_at, ended_at);
```

**Example Query:**
```sql
-- Find all active credit batches for a project
SELECT * FROM "CreditBatch"
WHERE projectId = 'proj-stellar-01'
  AND status = 'Active'
  AND (ended_at IS NULL OR ended_at > now())
ORDER BY issuedAt DESC;
```

---

### RetirementRecord

**Purpose:** Immutable record of a carbon credit retirement (permanent removal from circulation).

| Field | Type | Nullable | Constraints | Purpose |
|-------|------|----------|-------------|---------|
| id | CUID | NOT NULL | PRIMARY KEY | Internal database ID |
| retirementId | String | NOT NULL | UNIQUE | External retirement identifier |
| batchId | String | NOT NULL | FOREIGN KEY | Reference to CreditBatch.batchId |
| projectId | String | NOT NULL | FOREIGN KEY | Reference to CarbonProject.projectId |
| amount | Decimal(18,2) | NOT NULL | | Credits retired (may be < batch amount) |
| retiredBy | String | NOT NULL | | Stellar public key who initiated retirement |
| beneficiary | String | NOT NULL | | Entity on whose behalf credits were retired |
| retirementReason | String | NOT NULL | | Reason for retirement (e.g., "ESG compliance") |
| vintageYear | Int | NOT NULL | | Vintage year of credits retired |
| serialStart | String | NOT NULL | | First serial number retired |
| serialEnd | String | NOT NULL | | Last serial number retired |
| serialNumbers | String[] | NOT NULL | | Array of all retired serial numbers |
| txHash | String | NOT NULL | | Stellar transaction hash of retirement |
| certificateCid | String | NULLABLE | | IPFS CID of retirement certificate (PDF) |
| certificateUrl | String | NULLABLE | | Public HTTPS URL to certificate |
| certificateContentCid | String | NULLABLE | | IPFS CID of certificate JSON content |
| certificateContentHash | String | NULLABLE | | SHA-256 hex of certificate content |
| certificateStatus | String | NOT NULL | DEFAULT("pending_certificate") | pending / generated / failed |
| certificateRetries | Int | NOT NULL | DEFAULT(0) | Number of certificate generation attempts |
| certificateFailedAt | DateTime | NULLABLE | | Last certificate generation failure time |
| certificateGeneratedAt | DateTime | NULLABLE | | When certificate was successfully generated |
| legacyStatus | String | NULLABLE | | Status if migrated from legacy system |
| isValid | Boolean | NOT NULL | DEFAULT(true) | Whether retirement is cryptographically valid |
| validatedAt | DateTime | NULLABLE | | When validity was last checked |
| retiredAt | DateTime | NOT NULL | DEFAULT(now()) | When retirement was recorded |
| deletedAt | DateTime | NULLABLE | | Soft delete timestamp |
| started_at | DateTime | NOT NULL | DEFAULT(now()) | When this version became active |
| ended_at | DateTime | NULLABLE | | When this version ended (null = current) |

**Relationships:**
- ←→ CreditBatch (N:1) — many retirements from one batch
- ←→ CarbonProject (N:1) — many retirements per project
- ←→ RetirementCertificate (1:1) — one certificate per retirement
- ←→ ZkRetirementProof (1:1) — optional zero-knowledge proof
- ←→ IPFSFile (1:N) — may have attached supporting documents

**Indexes:**
```sql
CREATE INDEX idx_RetirementRecord_deletedAt ON "RetirementRecord"(deletedAt);
CREATE INDEX idx_RetirementRecord_projectId_retiredAt ON "RetirementRecord"(projectId, retiredAt);
CREATE INDEX idx_RetirementRecord_retiredBy_retiredAt ON "RetirementRecord"(retiredBy, retiredAt);
CREATE INDEX idx_RetirementRecord_certificateContentCid ON "RetirementRecord"(certificateContentCid);
CREATE INDEX idx_RetirementRecord_temporal ON "RetirementRecord"(started_at, ended_at);
```

**Example Query:**
```sql
-- Find all retirements by user in the last 30 days
SELECT * FROM "RetirementRecord"
WHERE retiredBy = 'GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX'
  AND retiredAt > now() - interval '30 days'
  AND (ended_at IS NULL OR ended_at > now())
ORDER BY retiredAt DESC;
```

---

### MarketListing

**Purpose:** Allows sellers to list credit batches for sale on the marketplace.

| Field | Type | Nullable | Constraints | Purpose |
|-------|------|----------|-------------|---------|
| id | CUID | NOT NULL | PRIMARY KEY | Internal database ID |
| listingId | String | NOT NULL | UNIQUE | External listing identifier |
| projectId | String | NOT NULL | FOREIGN KEY | Project the credits are from |
| batchId | String | NOT NULL | FOREIGN KEY | Batch being listed |
| seller | String | NOT NULL | | Stellar public key of seller |
| amountAvailable | Decimal(18,2) | NOT NULL | | How many credits available (≤ batch amount) |
| pricePerCredit | String | NOT NULL | | Price in stroops per credit (may be decimal string) |
| vintageYear | Int | NOT NULL | | Vintage year of credits |
| methodology | String | NOT NULL | | Methodology (cached from project for search performance) |
| country | String | NOT NULL | | Country (cached from project for search performance) |
| status | String | NOT NULL | DEFAULT("Active") | Active / Partial / Sold / Delisted |
| createdAt | DateTime | NOT NULL | DEFAULT(now()) | When listing was created |
| updatedAt | DateTime | NOT NULL | DEFAULT(now()) | When listing was last updated |
| deletedAt | DateTime | NULLABLE | | Soft delete timestamp |

**Relationships:**
- ←→ CarbonProject (N:1) — many listings per project
- ←→ CreditBatch (N:1) — many listings per batch

**Indexes:**
```sql
CREATE INDEX idx_MarketListing_composite ON "MarketListing"(methodology, vintageYear, status, pricePerCredit);
CREATE INDEX idx_MarketListing_seller_status ON "MarketListing"(seller, status);
CREATE INDEX idx_MarketListing_deletedAt ON "MarketListing"(deletedAt);
CREATE INDEX idx_MarketListing_status_created ON "MarketListing"(status, createdAt DESC);
```

**Example Query:**
```sql
-- Find cheapest listings for a specific methodology/vintage
SELECT * FROM "MarketListing"
WHERE methodology = 'Verra VCS' AND vintageYear = 2024
  AND status = 'Active'
  AND (deletedAt IS NULL)
ORDER BY pricePerCredit ASC
LIMIT 10;
```

---

## Temporal History Domain

### CarbonProjectHistory

**Purpose:** Append-only snapshot of every state change to a CarbonProject. Enables point-in-time queries and compliance audits.

| Field | Type | Nullable | Purpose |
|-------|------|----------|---------|
| id | CUID | NOT NULL | Unique history entry ID |
| projectId | String | NOT NULL | Which project this version is for |
| name → deletionReason | (all project fields) | | Full snapshot of project state at this version |
| started_at | DateTime | NOT NULL | When this version became active |
| ended_at | DateTime | NULLABLE | When this version ended (null = current) |

**Indexes:**
```sql
CREATE INDEX idx_CarbonProjectHistory_projectId_start ON "CarbonProjectHistory"(projectId, started_at);
CREATE INDEX idx_CarbonProjectHistory_temporal ON "CarbonProjectHistory"(started_at, ended_at);
CREATE INDEX idx_CarbonProjectHistory_ended ON "CarbonProjectHistory"(ended_at) WHERE ended_at IS NOT NULL;
```

**Example Query (Point-in-Time):**
```sql
-- What was the status of this project on June 1, 2026?
SELECT * FROM "CarbonProjectHistory"
WHERE projectId = 'proj-stellar-01'
  AND started_at <= '2026-06-01'::timestamp
  AND (ended_at IS NULL OR ended_at > '2026-06-01'::timestamp)
LIMIT 1;
```

**Example Query (Full History):**
```sql
-- Show all status changes for a project
SELECT projectId, status, started_at, ended_at
FROM "CarbonProjectHistory"
WHERE projectId = 'proj-stellar-01'
ORDER BY started_at ASC;
```

---

### CreditBatchHistory

**Purpose:** Append-only snapshot of every state change to a CreditBatch.

| Field | Type | Nullable | Purpose |
|-------|------|----------|---------|
| id | CUID | NOT NULL | Unique history entry ID |
| batchId | String | NOT NULL | Which batch this version is for |
| projectId | String | NOT NULL | Which project owns this batch |
| (all batch fields) | | | Full snapshot of batch state at this version |
| started_at | DateTime | NOT NULL | When this version became active |
| ended_at | DateTime | NULLABLE | When this version ended (null = current) |

**Indexes:**
```sql
CREATE INDEX idx_CreditBatchHistory_batchId_start ON "CreditBatchHistory"(batchId, started_at);
CREATE INDEX idx_CreditBatchHistory_projectId_start ON "CreditBatchHistory"(projectId, started_at);
CREATE INDEX idx_CreditBatchHistory_temporal ON "CreditBatchHistory"(started_at, ended_at);
CREATE INDEX idx_CreditBatchHistory_ended ON "CreditBatchHistory"(ended_at) WHERE ended_at IS NOT NULL;
```

---

### RetirementRecordHistory

**Purpose:** Append-only snapshot of every state change to a RetirementRecord.

| Field | Type | Nullable | Purpose |
|-------|------|----------|---------|
| id | CUID | NOT NULL | Unique history entry ID |
| retirementId | String | NOT NULL | Which retirement this version is for |
| (all retirement fields) | | | Full snapshot of retirement state at this version |
| started_at | DateTime | NOT NULL | When this version became active |
| ended_at | DateTime | NULLABLE | When this version ended (null = current) |

**Indexes:**
```sql
CREATE INDEX idx_RetirementRecordHistory_retirementId ON "RetirementRecordHistory"(retirementId, started_at);
CREATE INDEX idx_RetirementRecordHistory_projectId ON "RetirementRecordHistory"(projectId, started_at);
CREATE INDEX idx_RetirementRecordHistory_ended ON "RetirementRecordHistory"(ended_at) WHERE ended_at IS NOT NULL;
```

---

## Observability Domain

### AuditLog

**Purpose:** Chronological record of all significant actions (mutations, state changes). Tamper-protected with HMAC-SHA256 hash chain.

| Field | Type | Nullable | Purpose |
|-------|------|----------|---------|
| id | CUID | NOT NULL | Unique log entry ID |
| userId | String | NULLABLE | User who performed the action (null for system) |
| action | String | NOT NULL | Action type (e.g., "project.approved", "credit.retired") |
| resourceId | String | NULLABLE | ID of the resource affected (project ID, retirement ID) |
| ipAddress | String | NULLABLE | IP address of client |
| result | String | NULLABLE | Outcome (e.g., "Success", "Failure: validation error") |
| metadata | JSON | NULLABLE | Additional context (e.g., status before/after) |
| timestamp | DateTime | NOT NULL | When action occurred |
| previousHash | String | NULLABLE | SHA-256 of previous entry's entryHash (forms hash chain) |
| entryHash | String | NULLABLE | SHA-256 of this entry's canonical JSON |

**Hash Chain Design:**
To detect tampering, each entry's hash includes the previous entry's hash:
```
Entry 1: entryHash = SHA256(userId + action + timestamp + ... + null)
Entry 2: entryHash = SHA256(userId + action + timestamp + ... + Entry1.entryHash)
Entry 3: entryHash = SHA256(userId + action + timestamp + ... + Entry2.entryHash)
```

If any entry is modified retroactively, all subsequent hashes break.

**Indexes:**
```sql
CREATE INDEX idx_AuditLog_userId ON "AuditLog"(userId);
CREATE INDEX idx_AuditLog_action ON "AuditLog"(action);
CREATE INDEX idx_AuditLog_resourceId ON "AuditLog"(resourceId);
CREATE INDEX idx_AuditLog_timestamp ON "AuditLog"(timestamp);
CREATE INDEX idx_AuditLog_entryHash ON "AuditLog"(entryHash);
```

**Example Query:**
```sql
-- Who approved this project and when?
SELECT userId, timestamp, metadata
FROM "AuditLog"
WHERE action = 'project.approved' AND resourceId = 'proj-stellar-01'
ORDER BY timestamp DESC
LIMIT 1;
```

---

### CreditEvent

**Purpose:** Append-only event log of every credit mutation (mint, transfer, retire, list, delist). Tamper-protected with HMAC-SHA256 signature.

| Field | Type | Nullable | Purpose |
|-------|------|----------|---------|
| id | CUID | NOT NULL | Unique event ID |
| creditBatchId | String | NOT NULL | Which batch was affected |
| eventType | String | NOT NULL | Event type (mint/transfer/retire/list/delist) |
| actor | String | NOT NULL | Stellar public key who triggered event |
| oldState | JSON | NULLABLE | Snapshot before mutation (e.g., status=Active) |
| newState | JSON | NULLABLE | Snapshot after mutation (e.g., status=Retired) |
| timestamp | DateTime | NOT NULL | When event occurred |
| txHash | String | NOT NULL | Stellar transaction hash (or deterministic stub) |
| signature | String | NOT NULL | HMAC-SHA256(id + batchId + eventType + actor + timestamp + txHash) |

**Signature Verification:**
Consumers can recompute the signature to verify the event was not modified:
```typescript
const expectedSignature = hmacSha256(
  `${event.id}${event.creditBatchId}${event.eventType}${event.actor}${event.timestamp}${event.txHash}`,
  HMAC_SECRET
);
if (expectedSignature !== event.signature) {
  throw new Error('Event was tampered with');
}
```

**Indexes:**
```sql
CREATE INDEX idx_CreditEvent_batchId ON "CreditEvent"(creditBatchId);
CREATE INDEX idx_CreditEvent_timestamp ON "CreditEvent"(timestamp);
CREATE INDEX idx_CreditEvent_batchId_timestamp ON "CreditEvent"(creditBatchId, timestamp);
```

---

## Infrastructure Domain

### User

**Purpose:** Registered users of the platform (project developers, verifiers, corporations).

| Field | Type | Nullable | Constraints | Purpose |
|-------|------|----------|-------------|---------|
| id | CUID | NOT NULL | PRIMARY KEY | Internal user ID |
| publicKey | String | NOT NULL | UNIQUE | Stellar public key (GXXX...) |
| email | String | NULLABLE | UNIQUE | Optional email for notifications |
| role | String | NOT NULL | DEFAULT("corporation") | project_developer / verifier / corporation / admin |
| isSubscribed | Boolean | NOT NULL | DEFAULT(true) | Whether user wants email notifications |
| deletedAt | DateTime | NULLABLE | | Soft delete timestamp |
| deletionReason | String | NULLABLE | | Reason for deletion |
| retentionUntil | DateTime | NULLABLE | | GDPR retention deadline |
| createdAt | DateTime | NOT NULL | DEFAULT(now()) | Account creation time |

**Relationships:**
- ←→ NotificationPreference (1:1) — user's email notification settings

---

### ApiKey

**Purpose:** Long-lived API credentials for corporate integrations.

| Field | Type | Nullable | Constraints | Purpose |
|-------|------|----------|-------------|---------|
| id | CUID | NOT NULL | PRIMARY KEY | Internal key ID |
| key | String | NOT NULL | UNIQUE, INDEXED | The actual API key (bcrypt-hashed in prod) |
| organizationName | String | NOT NULL | | Name of organization |
| contactEmail | String | NOT NULL | | Contact for key support |
| isActive | Boolean | NOT NULL | DEFAULT(true) | Whether key is enabled |
| createdAt | DateTime | NOT NULL | DEFAULT(now()) | When key was issued |

**Rate Limiting:**
- API key endpoints: 1000 requests per 24 hours per key

---

### IdempotencyRecord

**Purpose:** Caches responses for critical mutating endpoints to allow safe retries. TTL = 24 hours.

| Field | Type | Nullable | Purpose |
|-------|------|----------|---------|
| id | CUID | NOT NULL | Internal record ID |
| idempotencyKey | String | NOT NULL | Client-supplied Idempotency-Key header |
| endpoint | String | NOT NULL | Normalized endpoint (e.g., "POST:/api/v1/credits/mint") |
| requestHash | String | NOT NULL | SHA-256 of request body (detects changed body) |
| responseStatus | Int | NOT NULL | HTTP status of cached response |
| responseBody | String | NOT NULL | Cached response body |
| txHash | String | NULLABLE | Stellar transaction hash if operation created one |
| createdAt | DateTime | NOT NULL | When record was created |

**Unique Constraint:**
```sql
UNIQUE(idempotencyKey, endpoint)
```

Allows same key to be reused across different endpoints without collision.

**Example Usage:**
```typescript
POST /api/v1/credits/mint
Idempotency-Key: 550e8400-e29b-41d4-a716-446655440000

// If request fails (network error, timeout), client retries:
POST /api/v1/credits/mint
Idempotency-Key: 550e8400-e29b-41d4-a716-446655440000

// Backend checks IdempotencyRecord:
// If record exists with SAME requestHash, return cached response
// If record exists with DIFFERENT requestHash, return 422 (request body mismatch)
// If no record, process request and cache response
```

---

### OracleSubmissionNonce

**Purpose:** Idempotency ledger for oracle submissions. One row per logical submission; replay conflicts on insert.

| Field | Type | Nullable | Purpose |
|-------|------|----------|---------|
| submissionId | Char(64) | NOT NULL | SHA-256(canonical_json(payload)) — identical payloads have identical IDs |
| service | VarChar(50) | NOT NULL | Service name (e.g., "verification_listener") |
| functionName | VarChar(100) | NOT NULL | Function being invoked (e.g., "record_monitoring") |
| payloadHash | Char(64) | NOT NULL | SHA-256 of payload |
| nonce | BigInt | NOT NULL, UNIQUE | Allocated once per submission; reused across retries |
| status | VarChar(20) | NOT NULL | pending / submitted / failed |
| txHash | VarChar(200) | NULLABLE | Stellar transaction hash once submitted |
| createdAt | TimestampTZ | NOT NULL | Submission timestamp |
| updatedAt | TimestampTZ | NOT NULL | Last status update |

**Nonce Reuse Pattern:**
```sql
-- Oracle submits: payload X with nonce 12345
INSERT INTO oracle_submission_nonces (submission_id, nonce, status) VALUES (..., 12345, 'pending');

-- Submission times out; oracle retries the SAME payload:
-- submissionId is identical → insert fails (duplicate key) OR returns existing nonce
SELECT nonce FROM oracle_submission_nonces WHERE submission_id = $1;
-- Reuse nonce 12345 for retry

-- On-chain contract validates nonce:
// If nonce has been used before, reject with InvalidNonce error
// This prevents double-submission
```

---

### WebhookSubscription & WebhookDeliveryLog

**Purpose:** Event-driven webhooks for corporate ESG platforms.

**WebhookSubscription:**
| Field | Type | Nullable | Purpose |
|-------|------|----------|---------|
| id | CUID | NOT NULL | Subscription ID |
| ownerAddress | String | NOT NULL | Stellar public key of subscriber |
| url | String | NOT NULL | HTTPS endpoint to POST events to |
| secret | String | NOT NULL | Shared secret for HMAC-SHA256 signing |
| events | String[] | NOT NULL | Which events to subscribe to (e.g., ["retirement.confirmed"]) |
| active | Boolean | NOT NULL | Whether subscription is enabled |
| createdAt | DateTime | NOT NULL | When subscription was created |

**WebhookDeliveryLog:**
| Field | Type | Nullable | Purpose |
|-------|------|----------|---------|
| id | CUID | NOT NULL | Delivery attempt ID |
| subscriptionId | String | NOT NULL | Which subscription this belongs to |
| eventType | String | NOT NULL | Which event was delivered |
| url | String | NOT NULL | Where event was sent |
| statusCode | Int | NULLABLE | HTTP status code (null if connection failed) |
| responseBody | String | NULLABLE | Response body (for debugging failed deliveries) |
| success | Boolean | NOT NULL | Whether delivery succeeded |
| attempt | Int | NOT NULL | Attempt number (1, 2, 3, ...) |
| error | String | NULLABLE | Error message if failed |
| timestamp | DateTime | NOT NULL | When delivery was attempted |

**Delivery Policy:**
- Exponential backoff: retry at 1min, 5min, 15min, 1hr, 4hr, then give up
- Max 5 retries per event
- Log every attempt for debugging

---

## Complete Table Reference

The domain sections above explain the core tables in depth. The reference below is generated from the schema and lists **every** table: each column with its type, nullability, default and constraints, every index, and every foreign key. It includes the tables that only raw-SQL migrations create. If the two ever disagree, the generated reference is authoritative.

To refresh it after changing `backend/prisma/schema.prisma` or adding a migration:

```bash
python3 backend/scripts/generate_schema_docs.py
```

<!-- BEGIN GENERATED: schema-reference (backend/scripts/generate_schema_docs.py) -->

> Generated from `backend/prisma/schema.prisma` and `backend/prisma/migrations/*/migration.sql` by `python3 backend/scripts/generate_schema_docs.py`. **Do not edit by hand.** Describe a Prisma table with `///` comments on the model and its fields. Describe a raw-SQL table with `COMMENT ON TABLE` or in `backend/prisma/schema-docs.json`. CI (`.github/workflows/schema-docs.yml`) fails when this section is out of date.

**50 tables:** 42 Prisma models and 8 tables created only by raw-SQL migrations.

### Table index

| Table | Defined in | Purpose |
|---|---|---|
| [`CarbonProject`](#table-carbonproject) | Prisma model `CarbonProject` | A registered carbon offset project. |
| [`CreditBatch`](#table-creditbatch) | Prisma model `CreditBatch` | A batch of credits minted for one project vintage with a contiguous serial range. |
| [`RetirementRecord`](#table-retirementrecord) | Prisma model `RetirementRecord` | One permanent retirement of credits from a batch, including the retired serial numbers and the certificate pipeline state (certificateStatus). |
| [`ZkRetirementProof`](#table-zkretirementproof) | Prisma model `ZkRetirementProof` | Zero-knowledge proof that a retirement was made for a committed beneficiary without revealing it. |
| [`RetirementCertificate`](#table-retirementcertificate) | Prisma model `RetirementCertificate` | Signed retirement certificate issued for a RetirementRecord, pinned to IPFS. |
| [`MarketListing`](#table-marketlisting) | Prisma model `MarketListing` | A seller's offer of credits from a batch at a fixed price per credit. |
| [`MonitoringData`](#table-monitoringdata) | Prisma model `MonitoringData` | Verified sequestration figures for one project and reporting period, submitted by the oracle (satellite monitoring). |
| [`OracleJob`](#table-oraclejob) | Prisma model `OracleJob` | Idempotent off-chain record of a monitoring or price submission queued for the Soroban oracle contract. |
| [`OracleSyncState`](#table-oraclesyncstate) | Prisma model `OracleSyncState` | Progress cursor and status of OracleSyncService, which pulls oracle data from the chain into MonitoringData. |
| [`User`](#table-user) | Prisma model `User` | An account identified by its Stellar public key. |
| [`PasswordResetToken`](#table-passwordresettoken) | Prisma model `PasswordResetToken` | Single-use password reset tokens. |
| [`NotificationPreference`](#table-notificationpreference) | Prisma model `NotificationPreference` | Per-user email notification opt-ins and locale. |
| [`EmailLog`](#table-emaillog) | Prisma model `EmailLog` | Delivery log of every transactional email sent by MailService / the mail queue processor, for retries and support investigations. |
| [`AuditLog`](#table-auditlog) | Prisma model `AuditLog` | General-purpose, hash-chained audit trail of user and system actions (previousHash → entryHash). |
| [`SyncMetadata`](#table-syncmetadata) | Prisma model `SyncMetadata` | Singleton cursor (id = "singleton") holding the last Soroban ledger the event indexer has processed. |
| [`ProcessedLedgerRange`](#table-processedledgerrange) | Prisma model `ProcessedLedgerRange` | Disjoint ledger ranges that the Soroban event poller has fully processed. |
| [`Job`](#table-job) | Prisma model `Job` | Legacy persisted job record (queue, payload, status). |
| [`IPFSFile`](#table-ipfsfile) | Prisma model `IPFSFile` | Every file uploaded to IPFS (project documents, certificates, batch metadata) with its pin status and the entity it belongs to. |
| [`VerifierApplication`](#table-verifierapplication) | Prisma model `VerifierApplication` | Application from an organisation to become an accredited verifier. |
| [`VerifierAttestationFee`](#table-verifierattestationfee) | Prisma model `VerifierAttestationFee` | Fee paid on-chain by a verifier for each project attestation (Verified/Rejected). |
| [`PriceApproval`](#table-priceapproval) | Prisma model `PriceApproval` | Oracle price update held for manual approval because it deviates too far from the previous price. |
| [`AdminConfig`](#table-adminconfig) | Prisma model `AdminConfig` | Key/value store for runtime admin settings: pause flags, feature toggles and experiment state (keys "experiment:<key>"). |
| [`DeadLetterJob`](#table-deadletterjob) | Prisma model `DeadLetterJob` | Dead Letter Queue — persists jobs that have exhausted all BullMQ retry attempts, preserving the full error context for manual inspection and admin-triggered requeueing. |
| [`IdempotencyRecord`](#table-idempotencyrecord) | Prisma model `IdempotencyRecord` | Stores idempotency records for critical mutating endpoints. |
| [`ApiKey`](#table-apikey) | Prisma model `ApiKey` | API key issued to an external organisation for the public API. |
| [`SorobanSubmission`](#table-sorobansubmission) | Prisma model `SorobanSubmission` | Outcome of each Soroban contract call made by the backend. |
| [`OracleUpdate`](#table-oracleupdate) | Prisma model `OracleUpdate` | Outcome of each oracle data update (verification, price, satellite). |
| [`WebhookSubscription`](#table-webhooksubscription) | Prisma model `WebhookSubscription` | Tracks webhook subscriptions for corporate ESG platforms. |
| [`WebhookDeliveryLog`](#table-webhookdeliverylog) | Prisma model `WebhookDeliveryLog` | Logs each webhook delivery attempt, including response details. |
| [`CreditEvent`](#table-creditevent) | Prisma model `CreditEvent` | Append-only credit event log — never updated or deleted. |
| [`CarbonProjectHistory`](#table-carbonprojecthistory) | Prisma model `CarbonProjectHistory` | History table for CarbonProject — maintains complete audit trail of all project state changes. |
| [`CreditBatchHistory`](#table-creditbatchhistory) | Prisma model `CreditBatchHistory` | History table for CreditBatch — maintains complete audit trail of all batch state changes. |
| [`RetirementRecordHistory`](#table-retirementrecordhistory) | Prisma model `RetirementRecordHistory` | History table for RetirementRecord — maintains complete audit trail of all retirement state changes. |
| [`SatelliteWebhookProvider`](#table-satellitewebhookprovider) | Prisma model `SatelliteWebhookProvider` | Satellite data provider allowed to push monitoring webhooks, with the HMAC key used to authenticate them. |
| [`oracle_submission_nonces`](#table-oracle_submission_nonces) | Prisma model `OracleSubmissionNonce` | Idempotency ledger for oracle submissions (#578). |
| [`oracle_dead_letters`](#table-oracle_dead_letters) | Prisma model `OracleDeadLetter` | Permanently failed oracle submissions with full failure context (#578). |
| [`TwoFactorAuth`](#table-twofactorauth) | Prisma model `TwoFactorAuth` | Two-factor authentication configuration per user (#1079). |
| [`audit_logs`](#table-audit_logs) | Prisma model `AuditLogEntry` | Dedicated sensitive-operations audit table (#1022). |
| [`RecoveryCode`](#table-recoverycode) | Prisma model `RecoveryCode` | One-time recovery codes for 2FA account lockout (#1079). |
| [`pause_events`](#table-pause_events) | Prisma model `PauseEvent` | Emergency pause / unpause of the credit or marketplace contract (#1324). |
| [`contract_sync_state`](#table-contract_sync_state) | Prisma model `ContractSyncState` | Tracks the cached pause status for each Soroban contract polled by ContractStateSyncService (#1230). |
| [`pause_alert_log`](#table-pause_alert_log) | Prisma model `PauseAlertLog` | Audit trail of every alert sent (email / Slack / webhook) when a contract pause status changes (#1229). |
| [`price_history`](#table-price_history) | SQL migration `20260730000000_add_price_history` | Every spot-price observation recorded by the off-chain price oracle (oracle/price_oracle.py, oracle/twap.py), one row per reading. |
| [`ProjectType`](#table-projecttype) | SQL migration `20260802000000_expand_add_project_type_table` | Normalized project type codes. |
| [`oracle_audit_chain`](#table-oracle_audit_chain) | SQL migration `20260807000000_add_oracle_audit_chain` | Hash-chained, tamper-evident log of all oracle submissions to Soroban contracts (#577). |
| [`satellite_quarantine`](#table-satellite_quarantine) | SQL migration `20260807020000_add_satellite_quarantine` | Satellite submissions held for manual review after failing statistical anomaly detection (#579). |
| [`archived_audit_logs`](#table-archived_audit_logs) | SQL migration `20260828000000_add_archived_audit_log` | Gzip-compressed copies of AuditLog rows older than six months, written by AuditArchiveService (issue #1074). |
| [`backup_metrics`](#table-backup_metrics) | SQL migration `20260829000001_add_backup_metrics` | Tracks database backup and restore operations for monitoring and SLA compliance. |
| [`experiment_exposures`](#table-experiment_exposures) | SQL migration `20260926100000_add_experiments` | One row per subject (hashed) per A/B experiment, recording the variant they were first assigned (issue #1326). |
| [`experiment_metric_events`](#table-experiment_metric_events) | SQL migration `20260926100000_add_experiments` | Conversion and metric events for subjects enrolled in an A/B experiment, used by ExperimentsService to compute per-variant results. |

### Entity-relationship diagram

Foreign-key relationships between tables. Only key columns are shown; see each table below for every column.

```mermaid
erDiagram
    CarbonProject ||--o{ CreditBatch : "projectId"
    CreditBatch ||--o{ RetirementRecord : "batchId"
    CarbonProject ||--o{ RetirementRecord : "projectId"
    RetirementRecord ||--o{ ZkRetirementProof : "retirementId"
    RetirementRecord ||--o{ RetirementCertificate : "retirementId"
    CarbonProject ||--o{ MarketListing : "projectId"
    CreditBatch ||--o{ MarketListing : "batchId"
    CarbonProject ||--o{ MonitoringData : "projectId"
    User ||--o{ PasswordResetToken : "userId"
    User ||--o| NotificationPreference : "userId"
    CarbonProject |o--o{ IPFSFile : "projectId"
    CreditBatch |o--o{ IPFSFile : "batchId"
    RetirementRecord |o--o{ IPFSFile : "retirementId"
    WebhookSubscription ||--o{ WebhookDeliveryLog : "subscriptionId"
    CarbonProject ||--o{ ProjectType : "projectId"
    CarbonProject {
        text id PK
        text projectId UK
    }
    CreditBatch {
        text id PK
        text batchId UK
        text projectId FK
    }
    RetirementRecord {
        text id PK
        text retirementId UK
        text batchId FK
        text projectId FK
    }
    ZkRetirementProof {
        text id PK
        text retirementId FK
        text nullifier UK
    }
    RetirementCertificate {
        text id PK
        text retirementId FK
    }
    MarketListing {
        text id PK
        text listingId UK
        text projectId FK
        text batchId FK
    }
    MonitoringData {
        text id PK
        text projectId FK
    }
    User {
        text id PK
        text publicKey UK
        text email UK
    }
    PasswordResetToken {
        text id PK
        text tokenHash UK
        text userId FK
    }
    NotificationPreference {
        text id PK
        text userId FK,UK
    }
    IPFSFile {
        text id PK
        text projectId FK
        text batchId FK
        text retirementId FK
    }
    WebhookSubscription {
        text id PK
    }
    WebhookDeliveryLog {
        text id PK
        text subscriptionId FK
    }
    ProjectType {
        text id PK
        text projectId FK
    }
```

Tables with no foreign keys (linked to others only by convention, e.g. by public key or project ID): [`OracleJob`](#table-oraclejob), [`OracleSyncState`](#table-oraclesyncstate), [`EmailLog`](#table-emaillog), [`AuditLog`](#table-auditlog), [`SyncMetadata`](#table-syncmetadata), [`ProcessedLedgerRange`](#table-processedledgerrange), [`Job`](#table-job), [`VerifierApplication`](#table-verifierapplication), [`VerifierAttestationFee`](#table-verifierattestationfee), [`PriceApproval`](#table-priceapproval), [`AdminConfig`](#table-adminconfig), [`DeadLetterJob`](#table-deadletterjob), [`IdempotencyRecord`](#table-idempotencyrecord), [`ApiKey`](#table-apikey), [`SorobanSubmission`](#table-sorobansubmission), [`OracleUpdate`](#table-oracleupdate), [`CreditEvent`](#table-creditevent), [`CarbonProjectHistory`](#table-carbonprojecthistory), [`CreditBatchHistory`](#table-creditbatchhistory), [`RetirementRecordHistory`](#table-retirementrecordhistory), [`SatelliteWebhookProvider`](#table-satellitewebhookprovider), [`oracle_submission_nonces`](#table-oracle_submission_nonces), [`oracle_dead_letters`](#table-oracle_dead_letters), [`TwoFactorAuth`](#table-twofactorauth), [`audit_logs`](#table-audit_logs), [`RecoveryCode`](#table-recoverycode), [`pause_events`](#table-pause_events), [`contract_sync_state`](#table-contract_sync_state), [`pause_alert_log`](#table-pause_alert_log), [`price_history`](#table-price_history), [`oracle_audit_chain`](#table-oracle_audit_chain), [`satellite_quarantine`](#table-satellite_quarantine), [`archived_audit_logs`](#table-archived_audit_logs), [`backup_metrics`](#table-backup_metrics), [`experiment_exposures`](#table-experiment_exposures), [`experiment_metric_events`](#table-experiment_metric_events).

### Tables

<a id="table-carbonproject"></a>

#### CarbonProject

A registered carbon offset project. Mirrors the on-chain carbon_registry entry; written by ProjectsService and the event indexer, read by the marketplace, stats and public API. Soft-deleted via deletedAt/retentionUntil; every change is versioned into CarbonProjectHistory.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `projectId` | `text` | no |  | UNIQUE |  |
| `name` | `text` | no |  |  |  |
| `description` | `text` | yes |  |  |  |
| `methodology` | `text` | no |  |  |  |
| `country` | `text` | no |  |  |  |
| `projectType` | `text` | no |  |  |  |
| `status` | `text` | no | `"Pending"` |  |  |
| `vintageYear` | `integer` | no |  |  |  |
| `methodologyScore` | `integer` | no |  |  |  |
| `totalCreditsIssued` | `decimal(18,2)` | no | `0` |  |  |
| `totalCreditsRetired` | `decimal(18,2)` | no | `0` |  |  |
| `metadataCid` | `text` | no |  |  |  |
| `metadataHash` | `text` | yes |  |  |  |
| `verifierAddress` | `text` | no |  |  |  |
| `ownerAddress` | `text` | no |  |  |  |
| `coordinates` | `jsonb` | yes |  |  |  |
| `migrationVersion` | `text` | yes |  |  |  |
| `lastMonitoringAt` | `timestamp(3)` | yes |  |  |  |
| `deletedAt` | `timestamp(3)` | yes |  |  |  |
| `deletionReason` | `text` | yes |  |  |  |
| `retentionUntil` | `timestamp(3)` | yes |  |  |  |
| `started_at` | `timestamp(3)` | no | `now()` |  | Start of the current version in the temporal table |
| `ended_at` | `timestamp(3)` | yes |  |  | End of the current version in the temporal table (null if current) |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

**Indexes and constraints:** `INDEX (methodology)`; `INDEX (country)`; `INDEX (status)`; `INDEX (vintageYear)`; `INDEX (createdAt)`; `INDEX (methodology, country, status)`; `INDEX (migrationVersion)`; `INDEX (status, createdAt)`; `INDEX (country, status)`; `INDEX (lastMonitoringAt)`; `INDEX (deletedAt)`; `INDEX (retentionUntil)`; `INDEX (started_at, ended_at)`

<a id="table-creditbatch"></a>

#### CreditBatch

A batch of credits minted for one project vintage with a contiguous serial range. Created on mint (CreditsService / indexer); status moves through Active → Listed/Sold/Retired. Versioned into CreditBatchHistory.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `batchId` | `text` | no |  | UNIQUE |  |
| `projectId` | `text` | no |  | FK |  |
| `vintageYear` | `integer` | no |  |  |  |
| `amount` | `decimal(18,2)` | no |  |  |  |
| `serialStart` | `text` | no |  |  |  |
| `serialEnd` | `text` | no |  |  |  |
| `status` | `text` | no | `"Active"` |  |  |
| `metadataCid` | `text` | no |  |  |  |
| `issuedAt` | `timestamptz` | no | `now()` |  |  |
| `deletedAt` | `timestamp(3)` | yes |  |  |  |
| `started_at` | `timestamp(3)` | no | `now()` |  | Start of the current version in the temporal table |
| `ended_at` | `timestamp(3)` | yes |  |  | End of the current version in the temporal table (null if current) |

**Relationships:**

- `projectId` → [`CarbonProject`](#table-carbonproject)`.projectId` (many-to-one)

**Indexes and constraints:** `INDEX (projectId, vintageYear, status)`; `INDEX (projectId)`; `INDEX (deletedAt)`; `INDEX (projectId, status)`; `INDEX (serialStart)`; `INDEX (serialEnd)`; `INDEX (serialStart, serialEnd)`; `INDEX (batchId)`

<a id="table-retirementrecord"></a>

#### RetirementRecord

One permanent retirement of credits from a batch, including the retired serial numbers and the certificate pipeline state (certificateStatus). Written by RetirementsService and the event indexer; drives certificate generation and the retirement.confirmed webhook/subscription.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `retirementId` | `text` | no |  | UNIQUE |  |
| `batchId` | `text` | no |  | FK |  |
| `projectId` | `text` | no |  | FK |  |
| `amount` | `decimal(18,2)` | no |  |  |  |
| `retiredBy` | `text` | no |  |  |  |
| `beneficiary` | `text` | no |  |  |  |
| `retirementReason` | `text` | no |  |  |  |
| `vintageYear` | `integer` | no |  |  |  |
| `serialStart` | `text` | no |  |  |  |
| `serialEnd` | `text` | no |  |  |  |
| `serialNumbers` | `text[]` | no |  |  |  |
| `txHash` | `text` | no |  |  |  |
| `certificateCid` | `text` | yes |  |  |  |
| `certificateUrl` | `text` | yes |  |  |  |
| `certificateContentCid` | `text` | yes |  |  | CID of the pinned JSON certificate *content* (distinct from certificateCid, which is the pinned PDF's CID) — the retirement PDF embeds this CID as a self-referential link (#600). |
| `certificateContentHash` | `text` | yes |  |  | Hex-encoded SHA-256 of the pinned certificate content, computed at generation time. Used by GET /certificates/:cid/verify to detect tampering: content re-fetched from IPFS must hash to this value. |
| `certificateStatus` | `text` | no | `"pending_certificate"` |  |  |
| `certificateRetries` | `integer` | no | `0` |  |  |
| `certificateFailedAt` | `timestamp(3)` | yes |  |  |  |
| `certificateGeneratedAt` | `timestamp(3)` | yes |  |  |  |
| `legacyStatus` | `text` | yes |  |  |  |
| `isValid` | `boolean` | no | `true` |  |  |
| `validatedAt` | `timestamp(3)` | yes |  |  |  |
| `retiredAt` | `timestamp(3)` | no | `now()` |  |  |
| `deletedAt` | `timestamp(3)` | yes |  |  |  |
| `started_at` | `timestamp(3)` | no | `now()` |  | Start of the current version in the temporal table |
| `ended_at` | `timestamp(3)` | yes |  |  | End of the current version in the temporal table (null if current) |

**Relationships:**

- `batchId` → [`CreditBatch`](#table-creditbatch)`.batchId` (many-to-one)
- `projectId` → [`CarbonProject`](#table-carbonproject)`.projectId` (many-to-one)

**Indexes and constraints:** `INDEX (deletedAt)`; `INDEX (projectId, retiredAt)`; `INDEX (retiredBy, retiredAt)`; `INDEX (legacyStatus)`; `INDEX (certificateContentCid)`; `INDEX (started_at, ended_at)`

<a id="table-zkretirementproof"></a>

#### ZkRetirementProof

Zero-knowledge proof that a retirement was made for a committed beneficiary without revealing it. Created by ZkProofService; nullifier prevents the same proof being reused.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `retirementId` | `text` | no |  | FK |  |
| `beneficiaryCommitment` | `text` | no |  |  |  |
| `nullifier` | `text` | no |  | UNIQUE |  |
| `retiredByHash` | `text` | no |  |  |  |
| `proofJson` | `jsonb` | no |  |  |  |
| `publicSignals` | `jsonb` | no |  |  |  |
| `verifiedOnChain` | `boolean` | no | `false` |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

**Relationships:**

- `retirementId` → [`RetirementRecord`](#table-retirementrecord)`.id` (many-to-one, on delete Cascade)

**Indexes and constraints:** `INDEX (retirementId)`; `INDEX (retiredByHash)`

<a id="table-retirementcertificate"></a>

#### RetirementCertificate

Signed retirement certificate issued for a RetirementRecord, pinned to IPFS. Written by the certificate processor; served by GET /certificates.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `retirementId` | `text` | no |  | FK |  |
| `beneficiary` | `text` | no |  |  |  |
| `amount` | `decimal(18,2)` | no |  |  |  |
| `projectName` | `text` | no |  |  |  |
| `vintageYear` | `integer` | no |  |  |  |
| `txHash` | `text` | no |  |  |  |
| `ipfsCid` | `text` | yes |  |  |  |
| `publicUrl` | `text` | yes |  |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |
| `contentHash` | `text` | yes |  |  | Hex-encoded SHA-256 of the canonicalized, signed certificate content (#594). |
| `issuerSignature` | `text` | yes |  |  | Hex-encoded Ed25519 signature over contentHash. |
| `issuerPublicKey` | `text` | yes |  |  | Stellar (G...) public key the signature verifies against — must match Stellar.toml's CERTIFICATE_SIGNING_KEY (or _PREVIOUS during rotation). |

**Relationships:**

- `retirementId` → [`RetirementRecord`](#table-retirementrecord)`.id` (many-to-one, on delete Cascade)

**Indexes and constraints:** `INDEX (retirementId)`; `INDEX (beneficiary)`; `INDEX (vintageYear)`

<a id="table-marketlisting"></a>

#### MarketListing

A seller's offer of credits from a batch at a fixed price per credit. Written by MarketplaceService (create/purchase/delist) and the indexer; read by marketplace search. Admins can pause individual listings.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `listingId` | `text` | no |  | UNIQUE |  |
| `projectId` | `text` | no |  | FK |  |
| `batchId` | `text` | no |  | FK |  |
| `seller` | `text` | no |  |  |  |
| `amountAvailable` | `decimal(18,2)` | no |  |  |  |
| `pricePerCredit` | `text` | no |  |  |  |
| `vintageYear` | `integer` | no |  |  |  |
| `methodology` | `text` | no |  |  |  |
| `country` | `text` | no |  |  |  |
| `status` | `text` | no | `"Active"` |  |  |
| `is_paused` | `boolean` | no | `false` |  | Whether this listing is currently paused and unavailable for purchase. Defaults to false so existing rows remain active without a data migration. |
| `paused_at` | `timestamp(3)` | yes |  |  | Timestamp when this listing was paused; null when not paused. |
| `paused_by` | `text` | yes |  |  | Stellar public key of the admin who triggered the pause. |
| `pause_reason` | `text` | yes |  |  | Human-readable reason for the pause (e.g. "Security investigation"). |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |
| `deletedAt` | `timestamp(3)` | yes |  |  |  |

**Relationships:**

- `projectId` → [`CarbonProject`](#table-carbonproject)`.projectId` (many-to-one)
- `batchId` → [`CreditBatch`](#table-creditbatch)`.batchId` (many-to-one)

**Indexes and constraints:** `INDEX (methodology, vintageYear, status, pricePerCredit)`; `INDEX (seller, status)`; `INDEX (deletedAt)`; `INDEX (status, createdAt)`; `INDEX (is_paused, paused_at)`

<a id="table-monitoringdata"></a>

#### MonitoringData

Verified sequestration figures for one project and reporting period, submitted by the oracle (satellite monitoring). One row per (projectId, period); updates CarbonProject.lastMonitoringAt.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `projectId` | `text` | no |  | FK |  |
| `period` | `text` | no |  |  |  |
| `tonnesVerified` | `decimal(18,2)` | no |  |  |  |
| `methodologyScore` | `integer` | no |  |  |  |
| `satelliteCid` | `text` | no |  |  |  |
| `submittedBy` | `text` | no |  |  |  |
| `submittedAt` | `timestamp(3)` | no | `now()` |  |  |

**Relationships:**

- `projectId` → [`CarbonProject`](#table-carbonproject)`.projectId` (many-to-one)

**Indexes and constraints:** `UNIQUE (projectId, period)`

<a id="table-oraclejob"></a>

#### OracleJob

Idempotent off-chain record of a monitoring or price submission queued for the Soroban oracle contract. Keyed by idempotencyKey; QueueProcessor updates status/txHash as the BullMQ job runs.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `idempotencyKey` | `text` | no |  | UNIQUE | projectId:period or methodology:vintageYear |
| `type` | `text` | no |  |  | "monitoring" \| "price" |
| `projectId` | `text` | yes |  |  |  |
| `period` | `text` | yes |  |  |  |
| `tonnesVerified` | `decimal(18,2)` | yes |  |  |  |
| `methodologyScore` | `integer` | yes |  |  |  |
| `methodology` | `text` | yes |  |  |  |
| `vintageYear` | `integer` | yes |  |  |  |
| `priceUsdc` | `text` | yes |  |  |  |
| `txHash` | `text` | yes |  |  |  |
| `status` | `text` | no | `"pending"` |  | pending \| submitted \| failed |
| `attempts` | `integer` | no | `0` |  |  |
| `lastError` | `text` | yes |  |  |  |
| `submittedAt` | `timestamp(3)` | no | `now()` |  |  |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

**Indexes and constraints:** `INDEX (status)`; `INDEX (projectId)`

<a id="table-oraclesyncstate"></a>

#### OracleSyncState

Progress cursor and status of OracleSyncService, which pulls oracle data from the chain into MonitoringData. Effectively a single row.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `lastSyncedAt` | `timestamp(3)` | no | `now()` |  |  |
| `lastSyncedBlock` | `integer` | no | `0` |  |  |
| `recordsSynced` | `integer` | no | `0` |  |  |
| `lastError` | `text` | yes |  |  |  |
| `lastErrorAt` | `timestamp(3)` | yes |  |  |  |
| `syncStatus` | `text` | no | `"idle"` |  | idle \| syncing \| completed \| failed |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

**Indexes and constraints:** `UNIQUE (id)`

<a id="table-user"></a>

#### User

An account identified by its Stellar public key. Created on first wallet login; role is authoritative here (never trusted from the JWT). Soft-deleted for GDPR with deletedAt/retentionUntil.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `publicKey` | `text` | no |  | UNIQUE |  |
| `email` | `text` | yes |  | UNIQUE |  |
| `role` | `text` | no | `"corporation"` |  |  |
| `isSubscribed` | `boolean` | no | `true` |  |  |
| `deletedAt` | `timestamp(3)` | yes |  |  |  |
| `deletionReason` | `text` | yes |  |  |  |
| `retentionUntil` | `timestamp(3)` | yes |  |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |

**Indexes and constraints:** `INDEX (deletedAt)`; `INDEX (retentionUntil)`

<a id="table-passwordresettoken"></a>

#### PasswordResetToken

Single-use password reset tokens. Tokens expire 1 hour after creation (issue #1670) and are invalidated (usedAt set) after a successful reset.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `tokenHash` | `text` | no |  | UNIQUE |  |
| `userId` | `text` | no |  | FK |  |
| `expiresAt` | `timestamp(3)` | no |  |  |  |
| `usedAt` | `timestamp(3)` | yes |  |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |

**Relationships:**

- `userId` → [`User`](#table-user)`.id` (many-to-one, on delete Cascade)

**Indexes and constraints:** `INDEX (userId)`; `INDEX (expiresAt)`

<a id="table-notificationpreference"></a>

#### NotificationPreference

Per-user email notification opt-ins and locale. Read by NotificationsService before sending; one row per user.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `userId` | `text` | no |  | UNIQUE FK |  |
| `locale` | `text` | no | `"en"` |  |  |
| `projectApproved` | `boolean` | no | `true` |  |  |
| `creditsMinted` | `boolean` | no | `true` |  |  |
| `purchaseConfirmed` | `boolean` | no | `true` |  |  |
| `retirementConfirmed` | `boolean` | no | `true` |  |  |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

**Relationships:**

- `userId` → [`User`](#table-user)`.id` (one-to-one)

<a id="table-emaillog"></a>

#### EmailLog

Delivery log of every transactional email sent by MailService / the mail queue processor, for retries and support investigations.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `to` | `text` | no |  |  |  |
| `subject` | `text` | no |  |  |  |
| `template` | `text` | no |  |  |  |
| `status` | `text` | no | `"Pending"` |  | Pending \| Sent \| Failed |
| `error` | `text` | yes |  |  |  |
| `txHash` | `text` | yes |  |  | If related to a transaction |
| `sentAt` | `timestamp(3)` | yes |  |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

**Indexes and constraints:** `INDEX (to)`; `INDEX (status)`

<a id="table-auditlog"></a>

#### AuditLog

General-purpose, hash-chained audit trail of user and system actions (previousHash → entryHash). Written by AuditService; entries older than six months are compressed into archived_audit_logs.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `userId` | `text` | yes |  |  |  |
| `action` | `text` | no |  |  |  |
| `resourceId` | `text` | yes |  |  |  |
| `ipAddress` | `text` | yes |  |  |  |
| `result` | `text` | yes |  |  | e.g., "Success", "Failure: <error>" |
| `metadata` | `jsonb` | yes |  |  | Optional extra info |
| `before` | `jsonb` | yes |  |  | State before the operation |
| `after` | `jsonb` | yes |  |  | State after the operation |
| `txHash` | `text` | yes |  |  | Related blockchain transaction hash |
| `timestamp` | `timestamp(3)` | no | `now()` |  |  |
| `previousHash` | `text` | yes |  |  | SHA-256 hex digest of the preceding AuditLog entry's entryHash (null for first entry) |
| `entryHash` | `text` | yes |  |  | SHA-256 hex digest over the canonical entry payload — tamper detection (#674) |

**Indexes and constraints:** `INDEX (userId)`; `INDEX (action)`; `INDEX (resourceId)`; `INDEX (timestamp)`; `INDEX (entryHash)`; `INDEX (resourceId, timestamp)`; `INDEX (userId, timestamp)`

<a id="table-syncmetadata"></a>

#### SyncMetadata

Singleton cursor (id = "singleton") holding the last Soroban ledger the event indexer has processed.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `"singleton"` | PK |  |
| `lastIndexedLedger` | `integer` | no | `0` |  |  |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

<a id="table-processedledgerrange"></a>

#### ProcessedLedgerRange

Disjoint ledger ranges that the Soroban event poller has fully processed. Used to detect and backfill missing sequences after RPC downtime. Ranges are kept non-overlapping/coalesced by the poller under a transaction advisory lock so concurrent instances cannot record overlapping windows.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `integer` | no | `autoincrement` | PK |  |
| `startLedger` | `integer` | no |  |  | First ledger of the contiguous processed range (inclusive). |
| `endLedger` | `integer` | no |  |  | Last ledger of the contiguous processed range (inclusive). |
| `processedAt` | `timestamp(3)` | no | `now()` |  |  |

**Indexes and constraints:** `UNIQUE (startLedger, endLedger)`; `INDEX (startLedger)`; `INDEX (endLedger)`

<a id="table-job"></a>

#### Job

Legacy persisted job record (queue, payload, status). Not written by the current backend, which keeps job state in BullMQ/Redis and dead-letters failures to DeadLetterJob; kept for historical rows.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `queue` | `text` | no |  |  |  |
| `type` | `text` | no |  |  |  |
| `payload` | `jsonb` | no |  |  |  |
| `status` | `text` | no | `"waiting"` |  | waiting \| active \| completed \| failed \| dead |
| `attempts` | `integer` | no | `0` |  |  |
| `result` | `jsonb` | yes |  |  |  |
| `error` | `text` | yes |  |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

**Indexes and constraints:** `INDEX (queue, status)`; `INDEX (type)`

<a id="table-ipfsfile"></a>

#### IPFSFile

Every file uploaded to IPFS (project documents, certificates, batch metadata) with its pin status and the entity it belongs to. Written by IpfsUploadService.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `cid` | `text` | no |  |  |  |
| `fileName` | `text` | no |  |  |  |
| `fileType` | `text` | no |  |  | "application/pdf" or "application/json" |
| `fileSize` | `integer` | no |  |  | in bytes |
| `pinStatus` | `text` | no | `"pending"` |  | pending \| pinned \| failed |
| `linkedEntityType` | `text` | yes |  |  | "project" \| "certificate" \| "batch" |
| `linkedEntityId` | `text` | yes |  |  | ID of the linked entity |
| `uploadedAt` | `timestamp(3)` | no | `now()` |  |  |
| `pinnedAt` | `timestamp(3)` | yes |  |  |  |
| `projectId` | `text` | yes |  | FK |  |
| `batchId` | `text` | yes |  | FK |  |
| `retirementId` | `text` | yes |  | FK |  |

**Relationships:**

- `projectId` → [`CarbonProject`](#table-carbonproject)`.id` (many-to-one, optional)
- `batchId` → [`CreditBatch`](#table-creditbatch)`.id` (many-to-one, optional)
- `retirementId` → [`RetirementRecord`](#table-retirementrecord)`.id` (many-to-one, optional)

**Indexes and constraints:** `INDEX (cid)`; `INDEX (pinStatus)`

<a id="table-verifierapplication"></a>

#### VerifierApplication

Application from an organisation to become an accredited verifier. Reviewed by admins through VerifiersService; approval grants the verifier role on-chain.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `publicKey` | `text` | no |  | UNIQUE |  |
| `organizationName` | `text` | no |  |  |  |
| `accreditationBody` | `text` | no |  |  |  |
| `accreditationId` | `text` | no |  |  |  |
| `contactEmail` | `text` | no |  |  |  |
| `documentsCid` | `text` | no |  |  |  |
| `status` | `text` | no | `"pending"` |  | pending \| approved \| rejected |
| `approvedBy` | `text` | yes |  |  |  |
| `approvedAt` | `timestamp(3)` | yes |  |  |  |
| `rejectionReason` | `text` | yes |  |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

<a id="table-verifierattestationfee"></a>

#### VerifierAttestationFee

Fee paid on-chain by a verifier for each project attestation (Verified/Rejected). One row per transaction, used for verifier accounting.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `verifierPublicKey` | `text` | no |  |  |  |
| `projectId` | `text` | no |  |  |  |
| `decision` | `text` | no |  |  | Verified \| Rejected |
| `feeStroops` | `text` | no |  |  |  |
| `txHash` | `text` | no |  | UNIQUE |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |

**Indexes and constraints:** `INDEX (verifierPublicKey, createdAt)`; `INDEX (projectId)`

<a id="table-priceapproval"></a>

#### PriceApproval

Oracle price update held for manual approval because it deviates too far from the previous price. Created by OracleService.holdPriceUpdate and approved/rejected by an admin.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `methodology` | `text` | no |  |  |  |
| `vintageYear` | `integer` | no |  |  |  |
| `priceStroops` | `text` | no |  |  |  |
| `deviation` | `double precision` | no |  |  |  |
| `status` | `text` | no | `"Pending"` |  | Pending \| Approved \| Rejected |
| `reason` | `text` | yes |  |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

<a id="table-adminconfig"></a>

#### AdminConfig

Key/value store for runtime admin settings: pause flags, feature toggles and experiment state (keys "experiment:<key>").

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `key` | `text` | no |  | PK |  |
| `value` | `text` | no |  |  |  |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

<a id="table-deadletterjob"></a>

#### DeadLetterJob

Dead Letter Queue — persists jobs that have exhausted all BullMQ retry attempts, preserving the full error context for manual inspection and admin-triggered requeueing.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `jobId` | `text` | no |  | UNIQUE | Original BullMQ job ID |
| `queueName` | `text` | no |  |  | Queue name (e.g. "carbonledger") |
| `jobType` | `text` | no |  |  | Job type / name (e.g. "oracle_submission") |
| `payload` | `jsonb` | no |  |  | Original job payload (JSON) |
| `attempts` | `integer` | no |  |  | Number of attempts made before the job was dead-lettered |
| `lastError` | `text` | no |  |  | Full error message from the last failed attempt |
| `errorStack` | `text` | yes |  |  | Full stack trace from the last failed attempt |
| `enqueuedAt` | `timestamp(3)` | no |  |  | When the job was first enqueued |
| `failedAt` | `timestamp(3)` | no | `now()` |  | When the job was moved to the DLQ |
| `requeued` | `boolean` | no | `false` |  | Whether this job has been manually requeued |
| `requeuedAt` | `timestamp(3)` | yes |  |  |  |

**Indexes and constraints:** `INDEX (queueName, jobType)`; `INDEX (failedAt)`; `INDEX (requeued)`

<a id="table-idempotencyrecord"></a>

#### IdempotencyRecord

Stores idempotency records for critical mutating endpoints. A record is keyed by (idempotencyKey, endpoint) to allow the same key to be reused across different endpoints without collision. Cached responses are kept for 24 hours (86400 seconds) after creation.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `idempotencyKey` | `text` | no |  |  | Client-supplied Idempotency-Key header value (UUID v4 recommended) |
| `endpoint` | `text` | no |  |  | Normalised endpoint path, e.g. "POST:/api/v1/credits/mint" |
| `requestHash` | `text` | no |  |  | SHA-256 hash of the serialised request body to detect body mismatch |
| `responseStatus` | `integer` | no |  |  | HTTP status code of the first successful response |
| `responseBody` | `text` | no |  |  | Serialised response body (JSON string) |
| `txHash` | `text` | yes |  |  | Stellar transaction hash if the operation produced one |
| `createdAt` | `timestamp(3)` | no | `now()` |  | When this record was first created (used to enforce 24-hour TTL) |

**Indexes and constraints:** `UNIQUE (idempotencyKey, endpoint)`; `INDEX (createdAt)`

<a id="table-apikey"></a>

#### ApiKey

API key issued to an external organisation for the public API. Checked by ApiKeyGuard on every public-API request.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `key` | `text` | no |  | UNIQUE |  |
| `organizationName` | `text` | no |  |  |  |
| `contactEmail` | `text` | no |  |  |  |
| `isActive` | `boolean` | no | `true` |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |

**Indexes and constraints:** `INDEX (key)`

<a id="table-sorobansubmission"></a>

#### SorobanSubmission

Outcome of each Soroban contract call made by the backend. Read by MonitoringService to compute submission success rates for alerting.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `contractId` | `text` | no |  |  |  |
| `status` | `text` | no |  |  | "success" \| "failed" |
| `error` | `text` | yes |  |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |

**Indexes and constraints:** `INDEX (contractId)`; `INDEX (status)`; `INDEX (createdAt)`

<a id="table-oracleupdate"></a>

#### OracleUpdate

Outcome of each oracle data update (verification, price, satellite). Read by MonitoringService to alert on oracle staleness/failures.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `dataType` | `text` | no |  |  | "verification" \| "price" \| "satellite" |
| `success` | `boolean` | no |  |  |  |
| `error` | `text` | yes |  |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |

**Indexes and constraints:** `INDEX (dataType)`; `INDEX (success)`; `INDEX (createdAt)`

<a id="table-webhooksubscription"></a>

#### WebhookSubscription

Tracks webhook subscriptions for corporate ESG platforms. Each subscription is tied to an owner address and listens for specified events.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `ownerAddress` | `text` | no |  |  |  |
| `url` | `text` | no |  |  |  |
| `secret` | `text` | no |  |  |  |
| `events` | `text[]` | no |  |  | e.g. ["retirement.confirmed", "certificate.ready", "credit.purchased"] |
| `active` | `boolean` | no | `true` |  |  |
| `degraded` | `boolean` | no | `false` |  |  |
| `consecutiveFailures` | `integer` | no | `0` |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |

**Indexes and constraints:** `INDEX (ownerAddress)`; `INDEX (active)`

<a id="table-webhookdeliverylog"></a>

#### WebhookDeliveryLog

Logs each webhook delivery attempt, including response details.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `subscriptionId` | `text` | no |  | FK |  |
| `eventType` | `text` | no |  |  |  |
| `url` | `text` | no |  |  |  |
| `statusCode` | `integer` | yes |  |  |  |
| `responseBody` | `text` | yes |  |  |  |
| `success` | `boolean` | no | `false` |  |  |
| `attempt` | `integer` | no | `1` |  |  |
| `error` | `text` | yes |  |  |  |
| `timestamp` | `timestamp(3)` | no | `now()` |  |  |

**Relationships:**

- `subscriptionId` → [`WebhookSubscription`](#table-webhooksubscription)`.id` (many-to-one, on delete Cascade)

**Indexes and constraints:** `INDEX (subscriptionId)`; `INDEX (eventType)`; `INDEX (timestamp)`

<a id="table-creditevent"></a>

#### CreditEvent

Append-only credit event log — never updated or deleted. Every mutation to a CreditBatch (mint / transfer / retire / list / delist) produces one row here. The `signature` field holds an HMAC-SHA256 digest over the canonical payload so consumers can detect tampering.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `creditBatchId` | `text` | no |  |  |  |
| `eventType` | `text` | no |  |  | mint \| transfer \| retire \| list \| delist |
| `actor` | `text` | no |  |  | public key of the account that triggered the event |
| `oldState` | `jsonb` | yes |  |  | snapshot of relevant fields before the mutation |
| `newState` | `jsonb` | yes |  |  | snapshot of relevant fields after the mutation |
| `timestamp` | `timestamp(3)` | no | `now()` |  |  |
| `txHash` | `text` | no |  |  | Stellar transaction hash (or deterministic stub for off-chain ops) |
| `signature` | `text` | no |  |  | HMAC-SHA256(id + creditBatchId + eventType + actor + timestamp + txHash) |

**Indexes and constraints:** `INDEX (creditBatchId)`; `INDEX (timestamp)`; `INDEX (creditBatchId, timestamp)`

<a id="table-carbonprojecthistory"></a>

#### CarbonProjectHistory

History table for CarbonProject — maintains complete audit trail of all project state changes. Each row represents a version of a project; ended_at is null for the current version.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `projectId` | `varchar(255)` | no |  |  |  |
| `name` | `text` | no |  |  |  |
| `description` | `text` | yes |  |  |  |
| `methodology` | `text` | no |  |  |  |
| `country` | `text` | no |  |  |  |
| `projectType` | `text` | no |  |  |  |
| `status` | `text` | no |  |  |  |
| `vintageYear` | `integer` | no |  |  |  |
| `methodologyScore` | `integer` | no |  |  |  |
| `totalCreditsIssued` | `decimal(18,2)` | no |  |  |  |
| `totalCreditsRetired` | `decimal(18,2)` | no |  |  |  |
| `verifierAddress` | `text` | no |  |  |  |
| `ownerAddress` | `text` | no |  |  |  |
| `coordinates` | `jsonb` | yes |  |  |  |
| `migrationVersion` | `text` | yes |  |  |  |
| `lastMonitoringAt` | `timestamp(3)` | yes |  |  |  |
| `started_at` | `timestamp(3)` | no |  |  | Start of this version's validity period |
| `ended_at` | `timestamp(3)` | yes |  |  | End of this version's validity period (null = current) |
| `createdAt` | `timestamp(3)` | no |  |  |  |
| `updatedAt` | `timestamp(3)` | no |  |  |  |
| `deletedAt` | `timestamp(3)` | yes |  |  |  |
| `deletionReason` | `text` | yes |  |  |  |
| `retentionUntil` | `timestamp(3)` | yes |  |  |  |

**Indexes and constraints:** `INDEX (projectId, started_at)`; `INDEX (started_at, ended_at)`; `INDEX (ended_at)`

<a id="table-creditbatchhistory"></a>

#### CreditBatchHistory

History table for CreditBatch — maintains complete audit trail of all batch state changes. Each row represents a version of a batch; ended_at is null for the current version.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `batchId` | `varchar(255)` | no |  |  |  |
| `projectId` | `varchar(255)` | no |  |  |  |
| `vintageYear` | `integer` | no |  |  |  |
| `amount` | `decimal(18,2)` | no |  |  |  |
| `serialStart` | `text` | no |  |  |  |
| `serialEnd` | `text` | no |  |  |  |
| `status` | `text` | no |  |  |  |
| `metadataCid` | `text` | no |  |  |  |
| `started_at` | `timestamp(3)` | no |  |  | Start of this version's validity period |
| `ended_at` | `timestamp(3)` | yes |  |  | End of this version's validity period (null = current) |
| `issuedAt` | `timestamptz` | no |  |  |  |
| `deletedAt` | `timestamp(3)` | yes |  |  |  |

**Indexes and constraints:** `INDEX (batchId, started_at)`; `INDEX (projectId, started_at)`; `INDEX (ended_at)`

<a id="table-retirementrecordhistory"></a>

#### RetirementRecordHistory

History table for RetirementRecord — maintains complete audit trail of all retirement state changes. Each row represents a version of a retirement; ended_at is null for the current version.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `retirementId` | `varchar(255)` | no |  |  |  |
| `batchId` | `varchar(255)` | no |  |  |  |
| `projectId` | `varchar(255)` | no |  |  |  |
| `amount` | `decimal(18,2)` | no |  |  |  |
| `retiredBy` | `text` | no |  |  |  |
| `beneficiary` | `text` | no |  |  |  |
| `retirementReason` | `text` | no |  |  |  |
| `vintageYear` | `integer` | no |  |  |  |
| `serialStart` | `text` | no |  |  |  |
| `serialEnd` | `text` | no |  |  |  |
| `status` | `text` | no |  |  |  |
| `txHash` | `text` | no |  |  |  |
| `started_at` | `timestamp(3)` | no |  |  | Start of this version's validity period |
| `ended_at` | `timestamp(3)` | yes |  |  | End of this version's validity period (null = current) |
| `createdAt` | `timestamp(3)` | no |  |  |  |
| `updatedAt` | `timestamp(3)` | no |  |  |  |
| `deletedAt` | `timestamp(3)` | yes |  |  |  |

**Indexes and constraints:** `INDEX (retirementId, started_at)`; `INDEX (projectId, started_at)`; `INDEX (ended_at)`

<a id="table-satellitewebhookprovider"></a>

#### SatelliteWebhookProvider

Satellite data provider allowed to push monitoring webhooks, with the HMAC key used to authenticate them. Read by oracle/satellite_monitor.py.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `providerId` | `text` | no |  | UNIQUE |  |
| `name` | `text` | no |  |  |  |
| `hmacKey` | `text` | no |  |  | stored as hex-encoded bytes, encrypted at rest ideally |
| `isActive` | `boolean` | no | `true` |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

**Indexes and constraints:** `INDEX (providerId)`; `INDEX (isActive)`

<a id="table-oracle_submission_nonces"></a>

#### oracle_submission_nonces (model `OracleSubmissionNonce`)

Idempotency ledger for oracle submissions (#578). One row per logical submission, keyed by the content-addressed submission id, so a replay conflicts on insert and never reaches the blockchain. Written by oracle/retry_submitter.py over raw SQL, hence the snake_case mapping shared with the other oracle-owned tables.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `submission_id` | `char(64)` | no |  | PK | sha256(canonical_json(payload)) — identical payloads produce identical ids. |
| `service` | `varchar(50)` | no |  |  |  |
| `function_name` | `varchar(100)` | no |  |  |  |
| `payload_hash` | `char(64)` | no |  |  |  |
| `nonce` | `bigint` | no |  | UNIQUE | Allocated once and reused across every retry: a replay of a submission that already landed is rejected on chain with InvalidNonce. |
| `status` | `varchar(20)` | no | `"pending"` |  |  |
| `tx_hash` | `varchar(200)` | yes |  |  |  |
| `created_at` | `timestamptz(6)` | no | `now()` |  |  |
| `updated_at` | `timestamptz(6)` | no | `now()` |  |  |

**Indexes and constraints:** `INDEX (status)`

<a id="table-oracle_dead_letters"></a>

#### oracle_dead_letters (model `OracleDeadLetter`)

Permanently failed oracle submissions with full failure context (#578). Alerting fires when the unresolved count exceeds DLQ_ALERT_THRESHOLD.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `submission_id` | `char(64)` | no |  | PK |  |
| `service` | `varchar(50)` | no |  |  |  |
| `function_name` | `varchar(100)` | no |  |  |  |
| `payload` | `jsonb` | no |  |  |  |
| `nonce` | `bigint` | yes |  |  |  |
| `attempts` | `integer` | no | `0` |  |  |
| `last_error` | `text` | yes |  |  |  |
| `error_history` | `jsonb` | no | `"[]"` |  | Every error seen across all attempts, oldest first. |
| `resolved` | `boolean` | no | `false` |  |  |
| `resolution_note` | `text` | yes |  |  |  |
| `resolved_at` | `timestamptz(6)` | yes |  |  |  |
| `first_failed_at` | `timestamptz(6)` | no | `now()` |  |  |
| `last_failed_at` | `timestamptz(6)` | no | `now()` |  |  |

**Indexes and constraints:** `INDEX (resolved)`; `INDEX (last_failed_at DESC)`

<a id="table-twofactorauth"></a>

#### TwoFactorAuth

Two-factor authentication configuration per user (#1079). Supports TOTP (authenticator app) and email OTP.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `userId` | `text` | no |  | UNIQUE |  |
| `enabled` | `boolean` | no | `false` |  |  |
| `totpSecret` | `text` | yes |  |  | Base32-encoded TOTP secret — store encrypted in production |
| `totpVerified` | `boolean` | no | `false` |  |  |
| `emailEnabled` | `boolean` | no | `false` |  | Email OTP support |
| `emailOtp` | `text` | yes |  |  | bcrypt hash of current OTP |
| `emailOtpExpiry` | `timestamp(3)` | yes |  |  |  |
| `emailOtpAttempts` | `integer` | no | `0` |  |  |
| `lastUsedAt` | `timestamp(3)` | yes |  |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

**Indexes and constraints:** `INDEX (userId)`

<a id="table-audit_logs"></a>

#### audit_logs (model `AuditLogEntry`)

Dedicated sensitive-operations audit table (#1022). Tracks every high-sensitivity action (delete, role change, admin operation, etc.) independently of the general-purpose AuditLog so compliance queries are fast and the two concerns remain cleanly separated. Column notes: actor_id — Stellar public key (G…) of the user who performed the action. action — Verb describing the operation, e.g. "user.role_change", "project.delete", "credit.mint". resource_type — Entity kind, e.g. "User", "CarbonProject", "CreditBatch". resource_id — Primary-key value of the affected entity. details — Arbitrary JSON payload: before/after state, reason, metadata. timestamp — Set by the database at insert time; never editable.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `actor_id` | `text` | yes |  |  | Stellar public key of the acting user; null for system-generated events. |
| `action` | `text` | no |  |  |  |
| `resource_type` | `text` | no |  |  |  |
| `resource_id` | `text` | no |  |  |  |
| `details` | `jsonb` | no | `"{}"` |  | JSON payload carrying context (before/after state, reason, IP, etc.) |
| `timestamp` | `timestamptz(6)` | no | `now()` |  |  |

**Indexes and constraints:** `INDEX (actor_id)`; `INDEX (action)`; `INDEX (resource_type, resource_id)`; `INDEX (timestamp)`; `INDEX (actor_id, timestamp)`; `INDEX (resource_type, resource_id, timestamp)`

<a id="table-recoverycode"></a>

#### RecoveryCode

One-time recovery codes for 2FA account lockout (#1079). Each user gets 10 codes on 2FA setup; each code is single-use.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `userId` | `text` | no |  |  |  |
| `codeHash` | `text` | no |  |  | bcrypt hash of the plaintext code |
| `usedAt` | `timestamp(3)` | yes |  |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |

**Indexes and constraints:** `INDEX (userId)`; `INDEX (userId, usedAt)`

<a id="table-pause_events"></a>

#### pause_events (model `PauseEvent`)

Emergency pause / unpause of the credit or marketplace contract (#1324). Rows are written from two directions and joined on (txHash, action): - the event indexer records the on-chain `(c_ledger, paused|unpaused)` event (admin, pausedUntil, occurredAt, eventId) - an admin records *why* the contract was paused via POST /admin/pause-analytics/events (reason) Whichever arrives first creates the row; the other fills in its fields.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `contract` | `text` | no |  |  | "credit" \| "marketplace" |
| `action` | `text` | no |  |  | "pause" \| "unpause" |
| `admin` | `text` | no |  |  | Stellar public key of the admin that signed the transaction |
| `reason` | `text` | yes |  |  |  |
| `pausedUntil` | `timestamp(3)` | yes |  |  | Requested auto-expiry for a pause; null for unpause |
| `txHash` | `text` | no |  |  |  |
| `eventId` | `text` | yes |  | UNIQUE | Soroban RPC event id; null until the indexer has seen the event |
| `occurredAt` | `timestamp(3)` | no |  |  | Ledger close time of the event (or API receipt time until indexed) |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

**Indexes and constraints:** `UNIQUE (txHash, action)`; `INDEX (contract, occurredAt)`; `INDEX (occurredAt)`

<a id="table-contract_sync_state"></a>

#### contract_sync_state (model `ContractSyncState`)

Tracks the cached pause status for each Soroban contract polled by ContractStateSyncService (#1230). One row per contract. Updated on every sync cycle; triggers a change event when isPaused flips.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `contractId` | `text` | no |  | UNIQUE | On-chain contract ID (Soroban address) |
| `contractName` | `text` | no |  |  | Human-readable contract name, e.g. "carbon_credit" |
| `isPaused` | `boolean` | no | `false` |  | Cached pause status — reflects the last successful poll |
| `pauseReason` | `text` | yes |  |  | Human-readable pause reason returned by the contract |
| `pausedUntil` | `timestamp(3)` | yes |  |  | Auto-expiry timestamp for the current pause window; null if unpaused |
| `lastSyncedAt` | `timestamp(3)` | no | `now()` |  | When this row was last successfully synced from the chain |
| `lastError` | `text` | yes |  |  | Last error message (null if last sync was successful) |
| `lastErrorAt` | `timestamp(3)` | yes |  |  | When the last error occurred |
| `syncStatus` | `text` | no | `"idle"` |  | 'idle' \| 'syncing' \| 'completed' \| 'failed' |
| `consecutiveErrors` | `integer` | no | `0` |  | Number of consecutive sync errors; reset to 0 on success |
| `updatedAt` | `timestamp(3)` | no | `updated on write (app)` |  |  |

**Indexes and constraints:** `INDEX (contractName)`; `INDEX (isPaused)`; `INDEX (lastSyncedAt)`

<a id="table-pause_alert_log"></a>

#### pause_alert_log (model `PauseAlertLog`)

Audit trail of every alert sent (email / Slack / webhook) when a contract pause status changes (#1229). Used to enforce per-contract cooldown windows and provide an ops notification history.

*Defined in:* `backend/prisma/schema.prisma`

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no | `cuid() (app)` | PK |  |
| `contractId` | `text` | no |  |  | On-chain contract ID |
| `contractName` | `text` | no |  |  | Human-readable contract name |
| `action` | `text` | no |  |  | 'pause' \| 'unpause' |
| `channel` | `text` | no |  |  | 'email' \| 'slack' \| 'webhook' |
| `recipient` | `text` | yes |  |  | Recipient address / URL / identifier (may be redacted in logs) |
| `reason` | `text` | yes |  |  | Pause reason passed to the alert |
| `pausedUntil` | `timestamp(3)` | yes |  |  | Auto-expiry for the pause window (if applicable) |
| `status` | `text` | no | `"sent"` |  | 'sent' \| 'failed' \| 'skipped_cooldown' |
| `error` | `text` | yes |  |  | Error detail when status = 'failed' |
| `sentAt` | `timestamp(3)` | no | `now()` |  |  |
| `createdAt` | `timestamp(3)` | no | `now()` |  |  |

**Indexes and constraints:** `INDEX (contractId, sentAt DESC)`; `INDEX (channel, sentAt DESC)`; `INDEX (action)`; `INDEX (sentAt DESC)`

<a id="table-price_history"></a>

#### price_history

Every spot-price observation recorded by the off-chain price oracle (oracle/price_oracle.py, oracle/twap.py), one row per reading. The TWAP module reads it to compute time-weighted averages, flags outliers (is_outlier) and submits the result as the on-chain benchmark price.

*Defined in:* `backend/prisma/migrations/20260730000000_add_price_history/migration.sql` (no Prisma model)

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `bigserial` | no |  | PK |  |
| `methodology` | `varchar(255)` | no |  |  |  |
| `vintage_year` | `integer` | no |  |  |  |
| `price_usdc` | `double precision` | no |  |  |  |
| `observed_at` | `timestamptz` | no | `now()` |  |  |
| `source` | `varchar(100)` | no | `'xpansiv_cbl'` |  |  |
| `is_outlier` | `boolean` | no | `FALSE` |  |  |
| `created_at` | `timestamptz` | no | `now()` |  |  |
| `updated_at` | `timestamptz` | no | `now()` |  |  |

**Indexes and constraints:** `INDEX (methodology, vintage_year, observed_at)`; `INDEX (observed_at)`

<a id="table-projecttype"></a>

#### ProjectType

Normalized project type codes. Replaces CarbonProject.projectType (zero-downtime split — Phase 1 expand). CarbonProject.projectType is a comma-separated string; dual-write application code backfills one row per type code here, and a later contract-phase migration drops the old column.

*Defined in:* `backend/prisma/migrations/20260802000000_expand_add_project_type_table/migration.sql` (no Prisma model)

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no |  | PK |  |
| `projectId` | `text` | no |  | FK |  |
| `typeCode` | `text` | no |  |  |  |
| `createdAt` | `timestamp(3)` | no | `CURRENT_TIMESTAMP` |  |  |

**Relationships:**

- `projectId` → [`CarbonProject`](#table-carbonproject)`.id` (many-to-one, on delete Cascade)

**Indexes and constraints:** `INDEX (projectId)`; `UNIQUE (projectId, typeCode)`

<a id="table-oracle_audit_chain"></a>

#### oracle_audit_chain

Hash-chained, tamper-evident log of all oracle submissions to Soroban contracts (#577). Append-only: rows must never be updated or deleted. Written only by oracle/audit_chain.py and replayed by oracle/verify_audit_chain.py. Each row's previous_hash is the preceding row's entry_hash, and sequence has no gaps, so deleted or edited rows are detectable.

*Defined in:* `backend/prisma/migrations/20260807000000_add_oracle_audit_chain/migration.sql` (no Prisma model)

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `bigserial` | no |  | PK |  |
| `sequence` | `bigint` | no |  |  |  |
| `recorded_at` | `timestamptz` | no |  |  |  |
| `service` | `varchar(50)` | no |  |  |  |
| `contract_id` | `varchar(100)` | yes |  |  |  |
| `function_name` | `varchar(100)` | no |  |  |  |
| `payload` | `jsonb` | no |  |  |  |
| `payload_hash` | `char(64)` | no |  |  |  |
| `tx_hash` | `varchar(200)` | yes |  |  |  |
| `status` | `varchar(20)` | no |  |  |  |
| `previous_hash` | `char(64)` | yes |  |  |  |
| `entry_hash` | `char(64)` | no |  |  |  |

**Indexes and constraints:** `UNIQUE (sequence)`; `UNIQUE (entry_hash)`; `INDEX (recorded_at)`; `INDEX (function_name)`; `INDEX (previous_hash)`

<a id="table-satellite_quarantine"></a>

#### satellite_quarantine

Satellite submissions held for manual review after failing statistical anomaly detection (#579). status: pending | approved | rejected. Written by oracle/satellite_validation.py when a submission passes schema checks but its sequestration claim is statistically implausible. Admins review it at /admin/satellite/quarantine. A retrying provider updates the existing (project_id, period) row.

*Defined in:* `backend/prisma/migrations/20260807020000_add_satellite_quarantine/migration.sql` (no Prisma model)

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `bigserial` | no |  | PK |  |
| `project_id` | `varchar(200)` | no |  |  |  |
| `period` | `varchar(100)` | no |  |  |  |
| `provider_id` | `varchar(200)` | yes |  |  |  |
| `payload` | `jsonb` | no |  |  |  |
| `reason` | `text` | no |  |  |  |
| `stats` | `jsonb` | no | `'{}'::jsonb` |  |  |
| `status` | `varchar(20)` | no | `'pending'` |  |  |
| `reviewed_by` | `varchar(200)` | yes |  |  |  |
| `review_note` | `text` | yes |  |  |  |
| `reviewed_at` | `timestamptz` | yes |  |  |  |
| `quarantined_at` | `timestamptz` | no | `NOW()` |  |  |

**Indexes and constraints:** `UNIQUE (project_id, period)`; `INDEX (status)`; `INDEX (quarantined_at DESC)`; `INDEX (project_id)`

<a id="table-archived_audit_logs"></a>

#### archived_audit_logs

Gzip-compressed copies of AuditLog rows older than six months, written by AuditArchiveService (issue #1074). The full entry, including previousHash/entryHash, is kept in compressed_data so the audit hash chain stays verifiable. The service uses a Prisma ArchivedAuditLog model, which is currently missing from schema.prisma.

*Defined in:* `backend/prisma/migrations/20260828000000_add_archived_audit_log/migration.sql` (no Prisma model)

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no |  | PK |  |
| `original_id` | `text` | no |  |  |  |
| `user_id` | `text` | yes |  |  |  |
| `action` | `text` | no |  |  |  |
| `resource_id` | `text` | yes |  |  |  |
| `ip_address` | `text` | yes |  |  |  |
| `result` | `text` | yes |  |  |  |
| `compressed_data` | `bytea` | no |  |  |  |
| `timestamp` | `timestamptz` | no |  |  |  |
| `archived_at` | `timestamptz` | no | `NOW()` |  |  |
| `compression_type` | `text` | no | `'gzip'` |  |  |
| `size_original` | `integer` | no |  |  |  |
| `size_compressed` | `integer` | no |  |  |  |

**Indexes and constraints:** `UNIQUE (original_id)`; `INDEX (timestamp)`; `INDEX (user_id)`; `INDEX (action)`; `INDEX (resource_id)`; `INDEX (archived_at)`

<a id="table-backup_metrics"></a>

#### backup_metrics

Tracks database backup and restore operations for monitoring and SLA compliance. Restore results are recorded by scripts/restore-db.sh (when the table exists). Backs the backup-size, duration and monthly restore-test SLA dashboards.

*Defined in:* `backend/prisma/migrations/20260829000001_add_backup_metrics/migration.sql` (no Prisma model)

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `serial` | no |  | PK |  |
| `backup_key` | `text` | no |  | UNIQUE | S3 path to the backup file (e.g., s3://bucket-name/daily/2024-01-01T00:00:00Z.dump) |
| `backup_size_bytes` | `bigint` | no |  |  | Size of the backup file in bytes |
| `dump_time_seconds` | `integer` | yes |  |  | Time taken to dump database in seconds |
| `upload_time_seconds` | `integer` | yes |  |  | Time taken to upload backup to S3 in seconds |
| `download_time_seconds` | `integer` | yes |  |  | Time taken to download backup from S3 in seconds |
| `restore_time_seconds` | `integer` | yes |  |  | Time taken to restore backup in seconds |
| `verify_time_seconds` | `integer` | yes |  |  | Time taken to verify restored database in seconds |
| `restored_at` | `timestamp with time zone` | yes |  |  | Timestamp when backup was restored (NULL if only backed up, not restored) |
| `created_at` | `timestamp with time zone` | yes | `NOW()` |  |  |
| `updated_at` | `timestamp with time zone` | yes | `NOW()` |  |  |

**Indexes and constraints:** `INDEX (created_at DESC)`; `INDEX (restored_at DESC)`; `INDEX (backup_size_bytes)`

<a id="table-experiment_exposures"></a>

#### experiment_exposures

One row per subject (hashed) per A/B experiment, recording the variant they were first assigned (issue #1326). Written by ExperimentsService; experiment state itself lives in AdminConfig under experiment:<key>. ExperimentsService uses a Prisma ExperimentExposure model, which is currently missing from schema.prisma.

*Defined in:* `backend/prisma/migrations/20260926100000_add_experiments/migration.sql` (no Prisma model)

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no |  | PK |  |
| `experimentKey` | `text` | no |  |  |  |
| `variant` | `text` | no |  |  |  |
| `subjectHash` | `text` | no |  |  |  |
| `firstSeenAt` | `timestamp(3)` | no | `CURRENT_TIMESTAMP` |  |  |

**Indexes and constraints:** `UNIQUE (experimentKey, subjectHash)`; `INDEX (experimentKey, variant)`

<a id="table-experiment_metric_events"></a>

#### experiment_metric_events

Conversion and metric events for subjects enrolled in an A/B experiment, used by ExperimentsService to compute per-variant results. ExperimentsService uses a Prisma ExperimentMetricEvent model, which is currently missing from schema.prisma.

*Defined in:* `backend/prisma/migrations/20260926100000_add_experiments/migration.sql` (no Prisma model)

| Column | Type | Null | Default | Constraints | Notes |
|---|---|---|---|---|---|
| `id` | `text` | no |  | PK |  |
| `experimentKey` | `text` | no |  |  |  |
| `variant` | `text` | no |  |  |  |
| `subjectHash` | `text` | no |  |  |  |
| `metric` | `text` | no |  |  |  |
| `value` | `double precision` | no | `1` |  |  |
| `createdAt` | `timestamp(3)` | no | `CURRENT_TIMESTAMP` |  |  |

**Indexes and constraints:** `INDEX (experimentKey, metric, variant)`; `INDEX (experimentKey, subjectHash)`

<!-- END GENERATED: schema-reference -->

---

## Storage Overhead Analysis

**Projection (1M projects, 10M credit batches, 5M retirements):**

| Table | Rows | Avg Row Size | Storage | Notes |
|-------|------|--------------|---------|-------|
| CarbonProject | 1M | 2KB | 2GB | Current active projects |
| CreditBatch | 10M | 1KB | 10GB | All active/historical batches |
| RetirementRecord | 5M | 3KB | 15GB | All retirement records |
| **Active Subtotal** | | | **27GB** | Production tables |
| | | | | |
| CarbonProjectHistory | 5M | 2KB | 10GB | ~5 versions per project avg |
| CreditBatchHistory | 50M | 1KB | 50GB | ~5 versions per batch avg |
| RetirementRecordHistory | 5M | 3KB | 15GB | Single version per retirement |
| **History Subtotal** | | | **75GB** | History tables |
| | | | | |
| **Total** | | | **102GB** | ~3.8x active tables |
| | | | | |
| **Overhead** | | | **75%** | (history / active) |

**Actual overhead is likely 15-20%** because:
- Not all records have history (most retirements don't change)
- Indexes are shared (added indexes are only ~10% of table size)
- Compression can reduce by 20-30%

---

## Query Performance Tips

### Common Patterns

**1. Find current state:**
```sql
SELECT * FROM "CarbonProject"
WHERE projectId = $1 AND ended_at IS NULL;
```

**2. Point-in-time query:**
```sql
SELECT * FROM "CarbonProjectHistory"
WHERE projectId = $1
  AND started_at <= $timestamp
  AND (ended_at IS NULL OR ended_at > $timestamp);
```

**3. Full history:**
```sql
SELECT * FROM "CarbonProjectHistory"
WHERE projectId = $1
ORDER BY started_at ASC;
```

**4. Recent changes:**
```sql
SELECT * FROM "CreditEvent"
WHERE creditBatchId = $1
  AND timestamp > now() - interval '24 hours'
ORDER BY timestamp DESC;
```

All these queries should return in <100ms on a properly indexed database.

---

## Retention and Archival

**GDPR Compliance:**
- User data: 3 years after account deletion (configurable via `retentionUntil`)
- Project data: 7 years (regulatory default for carbon projects)
- Audit logs: 10 years (compliance requirement)
- History tables: Archive to cold storage after 7 years; keep warm for 2 years

**Archival Process (monthly job):**
```sql
-- Archive old history to S3
INSERT INTO s3://carbonledger-archive/carbon-project-history-2019/
SELECT * FROM "CarbonProjectHistory"
WHERE ended_at < '2019-12-31';

-- Delete from production (after verifying backup)
DELETE FROM "CarbonProjectHistory"
WHERE ended_at < '2019-12-31';
```

---

## Further Reading

- **Temporal Table Design:** [PostgreSQL Docs on Temporal Queries](https://www.postgresql.org/docs/15/functions-datetime.html)
- **HMAC-SHA256 Signing:** [OWASP: Using HMAC for Integrity](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html)
- **Soft Delete Patterns:** [Martin Fowler: Soft Delete](https://martinfowler.com/bliki/AnalysisStagnation.html)
- **Indexing Best Practices:** [PostgreSQL Index Tuning](https://wiki.postgresql.org/wiki/Performance_Optimization)
