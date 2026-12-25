# CarbonLedger Documentation

This is the index for everything in `docs/`. Every document is listed once,
grouped by topic. If you add, rename or remove a document, update this page in
the same pull request. CI enforces this (see [Keeping the index
correct](#keeping-the-index-correct)).

**Jump to:**
[Getting Started](#getting-started) ·
[Architecture](#architecture) ·
[API](#api) ·
[Smart Contracts](#smart-contracts) ·
[Carbon Domain](#carbon-domain) ·
[Operations](#operations) ·
[Security](#security) ·
[Testing & Quality](#testing--quality) ·
[Emergency Pause Feature](#emergency-pause-feature) ·
[Frontend & UX](#frontend--ux) ·
[Contributing & Process](#contributing--process) ·
[Project Records](#project-records)

---

## Getting Started

| Document | Description |
|----------|-------------|
| [New Contributor Guide](NEW_CONTRIBUTOR_GUIDE.md) | Overview for first-time contributors — start here |
| [Quick Start](QUICK_START.md) | Fastest path from zero to running tests |
| [Setup Checklist](SETUP_CHECKLIST.md) | Step-by-step verification of your environment |
| [Local Development Setup](LOCAL_DEVELOPMENT_SETUP.md) | Full local environment setup |
| [Docker Compose Guide](DOCKER_COMPOSE_GUIDE.md) | Running the full local stack with Docker Compose |
| [Configuration](configuration.md) | Environment variable reference |
| [Quick Reference](QUICK_REFERENCE.md) | Common commands and values at a glance |
| [Troubleshooting](TROUBLESHOOTING.md) | Solutions to common problems |
| [Folder Structure](folder-structure.md) | Repository layout |
| [Glossary](GLOSSARY.md) | Carbon-market and technical terms |

## Architecture

| Document | Description |
|----------|-------------|
| [Architecture Decision Records](adr/README.md) | Why key technical decisions were made (ADR-001 onwards) |
| [Implementation Guide](IMPLEMENTATION_GUIDE.md) | How the system is put together end to end |
| [Database Schema](DATABASE_SCHEMA.md) | PostgreSQL schema reference |
| [Contract Events](contract-events.md) | Events emitted by the Soroban contracts |
| [Cross-Contract Invariant: Issued ≤ Verified](cross-contract-invariant-spec.md) | Invariant spanning registry, oracle and credit contracts |
| [IPFS Content Integrity](IPFS_CONTENT_INTEGRITY.md) | How off-chain documents are verified |
| [Oracle Audit Chain](oracle-audit-chain.md) | Tamper-evident oracle submission history |
| [Oracle Price Methodology (TWAP)](oracle-price-methodology.md) | How the oracle derives prices |
| [Freighter Wallet Integration](freighter-integration.md) | Wallet connection and signing |
| [i18n Library Choice](i18n-library-choice.md) | next-intl vs react-i18next decision |

## API

| Document | Description |
|----------|-------------|
| [API Integration Guide](API_INTEGRATION_GUIDE.md) | Third-party integration: auth, pagination, errors, workflows, v0 → v1 migration |
| [Runnable API Examples](examples/api-integration/README.md) | Node.js and Python scripts for the integration guide |
| [API Overview](API.md) | REST API overview |
| [API Versioning & Deprecation Policy](api-versioning.md) | `/api/v1` versioning and the deprecation lifecycle |
| [GraphQL API](GRAPHQL_API.md) | GraphQL schema and queries |
| [API Key Authentication](API_KEY_AUTHENTICATION.md) | Creating, using, rotating and revoking third-party API keys; per-tier rate limits |
| [Realtime API (WebSocket and SSE)](REALTIME_API.md) | Live price WebSocket subscription, `/ws` protocol and the indexer `/events` SSE stream |
| [Error Codes](error-codes.md) | Contract error codes with causes and frontend mapping |
| [Webhook Verification Examples](WEBHOOK_VERIFICATION_EXAMPLES.md) | Verifying webhook signatures |
| [Satellite Webhook Authentication](satellite-webhook-auth.md) | Authenticating satellite-data webhooks |
| [OpenAPI spec](openapi.yaml) | OpenAPI definition |
| [Pause OpenAPI spec](openapi-pause.yaml) | OpenAPI definition for the pause endpoints |
| [Postman Collection](postman/README.md) | Postman collection and testnet environment |

## Smart Contracts

| Document | Description |
|----------|-------------|
| [Smart Contract Development Guide](SMART_CONTRACTS.md) | Building and testing the Soroban contracts |
| [Contract Upgrade Guide](UPGRADE_GUIDE.md) | Upgrade procedure and governance |
| [Contract Upgrade Tests](UPGRADE_TEST_README.md) | How to run the upgrade tests and what they verify |
| [Contract Performance Benchmarks](benchmarking.md) | Benchmark results and method |
| [Soroban Resource Profile — marketplace](resource-profile.md) | CPU/memory profile of `carbon_marketplace` |
| [Storage TTL Cost Notes](ttl-cost.md) | Soroban storage TTL extension costs |
| [Formal Verification](formal-verification.md) | Formal verification of the credit contract |
| [ZK Proof of Retirement — Spec](zk-proof-spec.md) | Zero-knowledge retirement proof design |
| [Vintage Year Validation Spec](vintage-year-validation-spec.md) | Vintage-year rules enforced on-chain |
| [Access Control Policy](access-control.md) | Roles and permissions |

## Carbon Domain

| Document | Description |
|----------|-------------|
| [Carbon Methodology Reference](CARBON_METHODOLOGY_REFERENCE.md) | Supported methodologies and contract parameter mapping |
| [Methodology Scoring Rubric](METHODOLOGY_SCORING_RUBRIC.md) | Scoring criteria, rationale, review process and changelog |
| [Methodology Monitoring Schemas](methodology-schemas.md) | Versioned monitoring-data schemas per methodology |
| [Carbon Credit Lifecycle](carbon-credit-lifecycle.md) | Credit states from issuance to retirement |
| [Credit Lifecycle (detailed)](CREDIT_LIFECYCLE.md) | Detailed lifecycle reference |
| [Verifier Onboarding](verifier-onboarding.md) | Guide for carbon verifiers |
| [Tutorial: How a Credit is Retired](tutorials/retiring-a-credit.md) | Retirement walkthrough for non-technical users |

## Operations

### Deployment & Release

| Document | Description |
|----------|-------------|
| [Deployment Guide](DEPLOYMENT_GUIDE.md) | Main deployment guide |
| [Deployment (production)](deployment.md) | Production deployment instructions |
| [Full Stack Deployment](FULL_STACK_DEPLOYMENT.md) | Testnet & mainnet VPS/systemd deployment |
| [Docker Swarm Deployment Notes](SWARM_DEPLOYMENT.md) | Settings to add when deploying to a Swarm cluster |
| [Deployment Runbooks](DEPLOYMENT_RUNBOOKS.md) | Step-by-step deployment runbooks |
| [Deployment Checklist](DEPLOYMENT_CHECKLIST.md) | Project registration with documents — release checklist |
| [Testnet Guide](TESTNET_GUIDE.md) | Stellar testnet setup and usage |
| [Testnet Deployment Runbook](TESTNET_DEPLOYMENT_RUNBOOK.md) | Deploying contracts to testnet |
| [Mainnet Deployment Runbook](MAINNET_DEPLOYMENT.md) | Deploying contracts to mainnet |
| [Release Process](RELEASE_PROCESS.md) | Versioning and release steps |
| [Database Migration Policy](database-migration-policy.md) | Rules for schema migrations |
| [Zero-Downtime Migrations](zero-downtime-migrations.md) | Expand/contract migration playbook |

### Backup, Recovery & Failover

| Document | Description |
|----------|-------------|
| [Backup & Restore Guide](BACKUP_RESTORE.md) | Database backup and restore |
| [Backup & Restore Quick Start](BACKUP_RESTORE_QUICKSTART.md) | Short version of the above |
| [Backup & Restore Checklist](BACKUP_RESTORE_CHECKLIST.md) | Implementation status checklist |
| [Disaster Recovery Plan](DISASTER_RECOVERY_PLAN.md) | Organisation-wide DR plan |
| [Disaster Recovery Plan (infrastructure)](disaster-recovery-plan.md) | RPO/RTO, backup inventory and recovery steps |
| [DR Testing Schedule](DR_TESTING_SCHEDULE.md) | When and how DR is exercised |
| [DR Test Results Template](templates/DR_TEST_RESULTS_TEMPLATE.md) | Template for recording DR test results |
| [Recovery Procedures](recovery-procedures.md) | Emergency pause, freeze and recovery procedures for the contracts |
| [Failover Runbooks](FAILOVER_RUNBOOKS.md) | Database, API and network failover |
| [Failover Checklist](FAILOVER_CHECKLIST.md) | Checklist for running a failover |
| [RDS Cross-Region Failover](RDS_CROSS_REGION_FAILOVER.md) | RDS cross-region failover runbook |
| [Redis High Availability](RUNBOOK_REDIS_HA.md) | Redis HA runbook |
| [Oracle Disaster Recovery](oracle-disaster-recovery.md) | Oracle warm standby and automatic failover |

### Incidents & Monitoring

| Document | Description |
|----------|-------------|
| [Incident Response Guide](INCIDENT_RESPONSE.md) | Severity levels, roles and process |
| [Incident Runbooks](runbooks/README.md) | Per-incident runbooks (exploit, key compromise, oracle failure, …) |
| [Production Incident Runbooks](RUNBOOKS.md) | Consolidated production runbooks |
| [Observability Guide](OBSERVABILITY_GUIDE.md) | Structured logging and alerting |
| [Oracle Configuration](oracle-configuration.md) | Configuring the oracle service |
| [Key Rotation Procedures](KEY_ROTATION_PROCEDURES.md) | Rotating keys and secrets |

## Security

| Document | Description |
|----------|-------------|
| [Security Principles](SECURITY_PRINCIPLES.md) | Security posture for contributors |
| [Secrets Management](secrets-management.md) | How secrets are stored and accessed |
| [Secret Management — Complete Reference](secret-management-complete.md) | Full secret-management reference |
| [KYC Provider Hardening](security/kyc-provider-hardening.md) | KYC provider configuration and fallback policy |
| [ZK Retirement Proof — Security Analysis](zk-proof-security-analysis.md) | Threat analysis of the ZK proof |
| [Pause Mechanism Security Analysis](pause-security-analysis.md) | Threat model for the pause mechanism |
| [Pause Feature Security Review](pause-security-review.md) | Security review of the pause feature |
| [Pause Penetration Test Spec](security/PAUSE_FEATURE_PENETRATION_TEST_SPEC.md) | Penetration test plan for the pause feature |
| [Dependency Management Policy](DEPENDENCY_MANAGEMENT.md) | Dependency updates and vulnerability handling |

## Testing & Quality

| Document | Description |
|----------|-------------|
| [Testing Strategy](TESTING_STRATEGY.md) | Overall testing approach |
| [Acceptance Criteria Traceability Matrix](ACCEPTANCE_CRITERIA_VERIFICATION.md) | Generated map from acceptance criteria to tests |
| [Cross-Contract Integration Testing](integration-testing.md) | Running the multi-contract integration tests |
| [Contract Upgrade Tests](UPGRADE_TEST_README.md) | Upgrade test suite (also listed under Smart Contracts) |
| [Oracle Testing Guide](testing-guide.md) | Testing the oracle service |
| [Visual Regression Testing](VISUAL_REGRESSION_TESTING.md) | Screenshot-diff tests |
| [Browser Compatibility Matrix](browser-compatibility.md) | Supported browsers and wallet extensions |
| [Accessibility Audit Checklist](ACCESSIBILITY_AUDIT_CHECKLIST.md) | WCAG audit checklist |
| [Touch Target Audit](touch-target-audit.md) | Mobile touch-target audit |

## Emergency Pause Feature

| Document | Description |
|----------|-------------|
| [Pause Feature Hub](pause-feature/README.md) | Rollout plan, release notes, training, design and feedback survey |
| [Pause Feature Spec](pause-feature-spec.md) | Comprehensive specification |
| [Pause Functionality Specification](pause-specification.md) | Design decisions and state model |
| [Pause Architecture](pause-architecture.md) | Architecture and flow diagrams |
| [Pause API Reference](pause-api-reference.md) | Function signatures, parameters and CLI examples |
| [Pause Contract API](pause-contract-api.md) | Contract-level API reference |
| [Pause Events](PAUSE_EVENTS.md) | Pause event reference |
| [Pause Webhook Events](pause-webhook-events.md) | Webhook payloads for pause events |
| [Pause Error Codes](pause-error-codes-reference.md) | Pause errors and remediation |
| [Pause Integration Guide](pause-integration-guide.md) | Handling pauses in client applications |
| [Pause SDK Examples](sdk-examples/pause-integration-examples.md) | Code examples for pause handling |
| [Emergency Pause Procedures](EMERGENCY_PAUSE_PROCEDURES.md) | When and how to pause |
| [Pause Operations Guide](PAUSE_OPERATIONS_GUIDE.md) | Operating the pause mechanism |
| [Admin Pause Operations Guide](ADMIN_PAUSE_OPERATIONS_GUIDE.md) | Admin procedures |
| [Admin Dashboard Pause Guide](ADMIN_DASHBOARD_PAUSE_GUIDE.md) | Pausing and resuming from the dashboard |
| [Pause Dashboard User Guide](pause-dashboard-user-guide.md) | Dashboard pause controls |
| [Tutorial: Handling Contract Pauses](tutorials/pause-operations-tutorial.md) | Hands-on pause tutorial |
| [Pause Monitoring Guide](PAUSE_MONITORING_GUIDE.md) | Monitoring pause state |
| [Production Pause Monitoring & Alerting](pause-monitoring-guide.md) | Production alerting for pauses |
| [Pause Analytics](pause-analytics.md) | Pause analytics and metrics |
| [Pause Disaster Recovery Guide](pause-disaster-recovery-guide.md) | Backup, recovery and drills for pause state |
| [Pause Testing Guide](PAUSE_TESTING_GUIDE.md) | Testing pause functionality |
| [Pause Experiments](pause-experiments.md) | Experiment and rollout configuration |
| [Pause FAQ](pause-faq.md) | Frequently asked questions |

## Frontend & UX

| Document | Description |
|----------|-------------|
| [Development Guidelines](development-guidelines.md) | Frontend and backend coding guidelines |
| [Documentation Assets](assets/README.md) | Images used in the guides |
| [Pause UX Guide](pause-ux-guide.md) | Personas, interaction patterns and accessibility for pause UI |
| [Pause User Flow Diagrams](pause-user-flow-diagrams.md) | Sequence diagrams for pause scenarios |
| [Pause UI Usage Guidelines](pause-ui-usage-guidelines.md) | Implementing the pause UI |
| [Pause UI Error States](pause-ui-error-states-guide.md) | Error and resilience states |
| [Pause Feature Accessibility Report](pause-feature-accessibility-report.md) | Accessibility audit results |
| [Pause UI Screen Reader Audit](pause-ui-screen-reader-audit.md) | Screen-reader test report |
| [Pause UI Mobile Testing Report](pause-ui-mobile-testing-report.md) | Cross-device responsiveness report |
| [Pause UI Usability Test Report](pause-ui-usability-test-report.md) | Usability test results |

## Contributing & Process

| Document | Description |
|----------|-------------|
| [Contributing Guide](../CONTRIBUTING.md) | Setup, workflow and guidelines |
| [Branch Protection Guide](BRANCH_PROTECTION_GUIDE.md) | Branch protection configuration |
| [Release Process](RELEASE_PROCESS.md) | How releases are cut |
| [Dependency Management Policy](DEPENDENCY_MANAGEMENT.md) | Keeping dependencies current |

## Project Records

Historical write-ups kept for reference. They describe past work and may be
out of date.

| Document | Description |
|----------|-------------|
| [Issue Backlog](ISSUE_BACKLOG.md) | Original list of contributor issues (proposed work) |
| [PR: Contract Error Code Reference](pr-error-codes-reference.md) | PR description |
| [PR: Fuzz Tests](pr-fuzz-tests.md) | PR description — property-based fuzz tests |
| [PR: Log Aggregation](pr-log-aggregation.md) | PR description — Loki, Promtail and Grafana |
| [PR: Verifier Confirmation Dialog](pr-verifier-confirmation-dialog.md) | PR description |
| [Fix Plan: Project Detail Skeleton](fix-project-detail-skeleton.md) | Fix plan for skeleton loading |

---

## Keeping the index correct

`node scripts/check-docs.mjs` runs in CI
([`.github/workflows/docs-check.yml`](../.github/workflows/docs-check.yml)) on
every pull request that touches `docs/`. It fails when:

- a document in `docs/` is not linked from this index (sub-folders with their
  own `README.md`, such as `adr/` and `runbooks/`, are covered by linking that
  README);
- a link or `#anchor` in this index does not resolve;
- any document references a `scripts/...` file that does not exist.

Run it locally before pushing:

```bash
node scripts/check-docs.mjs
```

### Docs site

CarbonLedger has no docs-site build (Docusaurus, MkDocs, etc.). GitHub
renders this file as the landing page for the `docs/` folder, and that is how
the docs are browsed. If a docs site is added later, use this file as the
site index. MkDocs, for example, serves `README.md` as a directory's index page
by default. Also add the site build to `docs-check.yml`.

## Writing documentation

- **File names:** `SCREAMING_SNAKE_CASE.md` for guides, `kebab-case.md` for
  technical references, `ADR-NNN-title.md` for architecture decisions.
- **Links:** use relative paths (`[Guide](GUIDE.md)`,
  `[Section](GUIDE.md#section)`).
- **Commands and scripts:** only reference scripts that exist in the
  repository. CI checks this. If a guide shows a snippet for the reader to
  save locally, don't give it a `scripts/` path.
- **New documents:** add a row to the right section of this index in the same
  PR.
