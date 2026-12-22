# Contributing to CarbonLedger

Welcome! This guide will get you from zero to running tests locally in under 30 minutes.

## Table of Contents

- [Prerequisites](#prerequisites)
- [Quick Start](#quick-start)
- [Detailed Setup](#detailed-setup)
- [Running Tests](#running-tests)
- [Writing Soroban Tests](#writing-soroban-tests)
- [Reporting Issues and Triage](#reporting-issues-and-triage)
- [Pause API Reference](#pause-api-reference)
- [Security](#security)
- [Common Issues](#common-issues)
- [Testnet Setup](#testnet-setup)
- [Development Workflow](#development-workflow)
- [Code Review](#code-review)
- [UI/UX: Disabled State Indicators](#uiux-disabled-state-indicators)
- [UI/UX: Pause Stats Dashboard](#uiux-pause-stats-dashboard)
- [UI/UX: Pause Error Message Hierarchy](#uiux-pause-error-message-hierarchy)
- [UI/UX: Buy Flow Usability Test](#uiux-buy-flow-usability-test)

---

## Prerequisites

### Required Software

Install these tools with the exact versions specified:

| Tool | Version | Installation |
|------|---------|--------------|
| **Node.js** | 18.x or 20.x | [nodejs.org](https://nodejs.org) |
| **Rust** | 1.74+ | `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \| sh` |
| **Python** | 3.10+ | [python.org](https://python.org) |
| **PostgreSQL** | 14+ | [postgresql.org](https://postgresql.org) |
| **Docker** | 24+ (optional) | [docker.com](https://docker.com) |
| **Git** | 2.40+ | [git-scm.com](https://git-scm.com) |

### Verify Installations

```bash
node --version    # Should show v18.x or v20.x
npm --version     # Should show 9.x or 10.x
rustc --version   # Should show 1.74 or higher
python3 --version # Should show 3.10 or higher
psql --version    # Should show 14 or higher
docker --version  # Should show 24 or higher (if using Docker)
```

### Rust Toolchain Setup

```bash
# Add WebAssembly target (required for Soroban contracts)
rustup target add wasm32-unknown-unknown

# Install Stellar CLI (for contract deployment)
cargo install --locked stellar-cli --version 21.0.0

# Verify installation
stellar --version
```

### PostgreSQL Setup

#### macOS (Homebrew)
```bash
brew install postgresql@16
brew services start postgresql@16
createdb carbonledger
```

#### Linux (Ubuntu/Debian)
```bash
sudo apt update
sudo apt install postgresql postgresql-contrib
sudo systemctl start postgresql
sudo -u postgres createdb carbonledger
sudo -u postgres psql -c "CREATE USER carbonledger WITH PASSWORD 'changeme';"
sudo -u postgres psql -c "GRANT ALL PRIVILEGES ON DATABASE carbonledger TO carbonledger;"
```

#### Windows
Download and install from [postgresql.org](https://www.postgresql.org/download/windows/), then:
```powershell
psql -U postgres
CREATE DATABASE carbonledger;
CREATE USER carbonledger WITH PASSWORD 'changeme';
GRANT ALL PRIVILEGES ON DATABASE carbonledger TO carbonledger;
\q
```

---

## Quick Start

### 1. Clone the Repository

```bash
git clone https://github.com/YOUR_USERNAME/carbonledger.git
cd carbonledger
```

### 2. Environment Setup

```bash
cp .env.example .env
```

Edit `.env` and set these minimum required values:

```env
# Database
DATABASE_URL=postgresql://carbonledger:changeme@localhost:5432/carbonledger
POSTGRES_PASSWORD=changeme

# JWT (generate a random secret)
JWT_SECRET=your-super-secret-jwt-key-change-this

# Stellar Network
STELLAR_NETWORK=testnet
STELLAR_RPC_URL=https://soroban-testnet.stellar.org
STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org
NETWORK_PASSPHRASE="Test SDF Network ; September 2015"

# Backend
PORT=3001
FRONTEND_URL=http://localhost:3000

# Redis (optional for local dev)
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=
```

### 3. Install Dependencies

```bash
# Backend
cd backend
npm install
cd ..

# Frontend
cd frontend
npm install
cd ..

# Oracle (Python)
cd oracle
pip3 install -r requirements.txt
cd ..

# Contracts (Rust)
cd contracts
cargo build --target wasm32-unknown-unknown --release
cd ..
```

### 4. Database Setup

```bash
cd backend
npx prisma migrate dev
npx prisma generate
cd ..
```

### 5. Run Tests

```bash
# Rust contract tests
cd contracts
cargo test
cd ..

# Backend tests
cd backend
npm test
cd ..

# Frontend tests
cd frontend
npm test
cd ..
```

**Expected time: 15-25 minutes** ⏱️

---

## Detailed Setup

### Backend Setup (NestJS + Prisma)

```bash
cd backend

# Install dependencies
npm install

# Generate Prisma client
npx prisma generate

# Run database migrations
npx prisma migrate dev

# Seed database (optional)
npx prisma db seed

# Run tests
npm test

# Start development server (optional)
npm run start:dev
```

The backend will be available at `http://localhost:3001`.

### Frontend Setup (Next.js 14)

```bash
cd frontend

# Install dependencies
npm install

# Run tests
npm test

# Start development server (optional)
npm run dev
```

The frontend will be available at `http://localhost:3000`.

### Contract Setup (Soroban/Rust)

```bash
cd contracts

# Build all contracts
cargo build --target wasm32-unknown-unknown --release

# Run all tests
cargo test

# Run tests for specific contract
cargo test -p carbon_registry
cargo test -p carbon_credit
cargo test -p carbon_marketplace
cargo test -p carbon_oracle

# Run tests with output
cargo test -- --nocapture
```

### Oracle Setup (Python)

```bash
cd oracle

# Create virtual environment (recommended)
python3 -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Run oracle services (requires deployed contracts)
python3 verification_listener.py
python3 price_oracle.py
python3 satellite_monitor.py
```

---

## Development Workflow

### Branch Naming Convention

Every branch you open a pull request from must follow this pattern:

```
<type>/<issue-number>-<short-description>
```

- `<type>` is one of the four prefixes below.
- `<issue-number>` is the GitHub issue the branch resolves. It ties the PR to its issue and makes CI runs easy to filter.
- `<short-description>` is a few lowercase words separated by hyphens.

Only lowercase letters, digits, `.`, `_` and `-` are allowed after the prefix.

| Prefix | Use it for | Example |
|--------|------------|---------|
| `feat/` | A new feature or user-visible capability | `feat/1543-retirement-certificate-qr` |
| `fix/` | A bug fix | `fix/1622-marketplace-price-rounding` |
| `chore/` | Tooling, CI, dependencies, refactors with no behaviour change | `chore/1580-bump-soroban-sdk` |
| `docs/` | Documentation only | `docs/1698-branch-naming-convention` |

If a branch resolves more than one issue, list all of them: `fix/1689-1702-structured-logging`.

CI enforces the convention. The **Branch name** job in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) checks the PR's source branch against:

```
^(feat|fix|chore|docs)/[a-z0-9][a-z0-9._-]*$
```

Branches created by Dependabot (`dependabot/...`) and Renovate (`renovate/...`) are exempt.

If you've already pushed a branch with the wrong name, rename it and open a new PR:

```bash
git branch -m old-name fix/1234-short-description
git push origin -u fix/1234-short-description
git push origin --delete old-name
```

---

## Running Tests

### All Tests at Once

```bash
# From project root
./scripts/test-all.sh
```

### Individual Test Suites

#### Rust Contract Tests (30 tests)

```bash
cd contracts

# All contracts
cargo test

# Specific contract
cargo test -p carbon_registry    # 7 tests
cargo test -p carbon_credit      # 10 tests
cargo test -p carbon_marketplace # 7 tests
cargo test -p carbon_oracle      # 6 tests

# With detailed output
cargo test -- --nocapture

# Run specific test
cargo test test_register_project
```

#### Backend Tests (NestJS)

```bash
cd backend

# All tests
npm test

# Watch mode
npm test -- --watch

# Coverage
npm test -- --coverage

# Specific test file
npm test projects.service.spec.ts
```

#### Frontend Tests (Jest + React Testing Library)

```bash
cd frontend

# All tests
npm test

# Watch mode
npm test -- --watch

# Coverage
npm test -- --coverage
```

### Performance Tests

```bash
cd backend
npm test projects.performance.spec.ts
```

---

## Writing Soroban Tests

Soroban contracts in this repository are tested at two levels: **unit tests** that live next to the contract code and **adversarial (red-team) tests** that live in a dedicated crate. Both are written in Rust using `soroban_sdk`'s `testutils` feature and are run with `cargo test`.

### Unit Tests

Unit tests live in each contract crate's `src/test.rs` module, for example:

- `contracts/carbon_credit/src/test.rs`
- `contracts/carbon_zk_verifier/src/test.rs`
- `contracts/carbon_registry/src/test.rs`
- `contracts/carbon_marketplace/src/test.rs`
- `contracts/carbon_oracle/src/test.rs`

They exercise the happy path and the expected failure modes of a single contract. The typical pattern is:

1. Create a test environment with `Env::default()`.
2. Mock authorization with `env.mock_all_auths()` so admin/owner calls succeed without real signatures.
3. Register the contract with `env.register_contract(None, MyContract)` and wrap it in the generated `*Client`.
4. Call the contract through the client and assert on the result — using `try_*` methods when you expect a typed error.

```rust
#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{testutils::Address as _, Address, Env};

    #[test]
    fn test_register_project() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register_contract(None, CarbonRegistry);
        let client = CarbonRegistryClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let owner = Address::generate(&env);

        client.initialize(&admin);
        let project_id = client.register_project(&owner, &/* ... */);

        assert_eq!(client.get_project(&project_id).owner, owner);
    }

    #[test]
    fn test_rejects_low_methodology_score() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register_contract(None, CarbonCredit);
        let client = CarbonCreditClient::new(&env, &contract_id);

        // `try_*` returns a Result so we can assert on the typed error.
        let result = client.try_issue_credit(&/* ... */);
        assert_eq!(result, Err(Ok(CarbonError::MethodologyScoreLow)));
    }
}
```

### Adversarial Tests

Adversarial tests live in `contracts/adversarial_tests/tests/adversarial.rs`. They are organised as sub-modules, each targeting one contract's fraud vectors:

| Module | Target |
|--------|--------|
| `helpers` | Shared setup: environments, funded accounts, deployed contracts, common fixtures |
| `registry_attacks` | `carbon_registry` — forged projects, ownership takeover, duplicate registration |
| `credit_attacks` | `carbon_credit` — double issuance, score manipulation, unauthorized minting |
| `marketplace_attacks` | `carbon_marketplace` — re-entrancy, price manipulation, replay of listings |
| `oracle_attacks` | `carbon_oracle` — stale/forged price feeds, signer spoofing |
| `role_authorization` | Cross-contract role escalation and missing-auth checks |

Each module follows the same shape: build a valid state with the `helpers`, then attempt the attack and assert that the contract rejects it with the expected typed error.

```rust
mod helpers;
mod registry_attacks;
mod credit_attacks;
mod marketplace_attacks;
mod oracle_attacks;
mod role_authorization;

mod credit_attacks {
    use super::helpers::*;
    use soroban_sdk::testutils::Address as _;

    #[test]
    fn attacker_cannot_issue_credit_without_role() {
        let env = Env::default();
        // Do NOT mock auth here: we want the real authorization check to run.
        let ctx = setup_credit_contract(&env);
        let attacker = Address::generate(&env);

        let result = ctx.client.try_issue_credit(&attacker, &ctx.project_id, &100);
        assert_eq!(result, Err(Ok(CarbonError::Unauthorized)));
    }
}
```

### Conventions

- **Setup** — always start from `Env::default()` and build state through the contract's public API (or the shared `helpers` module for adversarial tests) rather than poking storage directly.
- **Mocking auth** — call `env.mock_all_auths()` in unit tests to focus on business logic. In adversarial tests, mock auth only when the attack is *not* about authorization; leave it unmocked when testing missing/incorrect auth so the real check runs.
- **Typed errors** — assert on the contract's error enum rather than on strings, e.g. `assert_eq!(result, Err(Ok(CarbonError::MethodologyScoreLow)))`. Use the generated `try_*` client methods (e.g. `try_issue_credit`) to obtain a `Result` you can compare.
- **One behaviour per test** — name tests after the behaviour under test (`attacker_cannot_...`, `rejects_...`) so failures are self-describing.
- **No network access** — tests run entirely against the in-memory `Env`; never depend on testnet RPC or real keys.

### Running Soroban Tests

```bash
cd contracts

# Run every test in the workspace (unit + adversarial)
cargo test

# Run only the adversarial/red-team suite
cargo test -p adversarial_tests

# Run only one contract's unit tests
cargo test -p carbon_credit

# Run the whole workspace explicitly
cargo test --workspace

# Show stdout from tests (useful when debugging)
cargo test -- --nocapture
```

---

## Reporting Issues and Triage

### Opening an issue

1. **Search first.** Check [open and closed issues](https://github.com/Carbon-Ledger-stellar/carbonledger/issues?q=is%3Aissue) for duplicates. If one exists, add your details there instead of opening a new issue.
2. **Pick a template.** New issues must use one of the templates in [`.github/ISSUE_TEMPLATE/`](.github/ISSUE_TEMPLATE/):
   - **Bug report**: something is broken or behaves differently from the docs.
   - **Feature request**: new behaviour or an improvement to existing behaviour.
   - **Documentation**: missing, wrong, or out-of-date docs.
3. **Security vulnerabilities never go in a public issue.** Follow [SECURITY.md](SECURITY.md) instead.
4. **Questions** about setup or usage go to [Troubleshooting](docs/TROUBLESHOOTING.md) first. If that doesn't answer it, open a Bug report or Documentation issue and say what you tried.

### How issues are triaged

Maintainers triage new issues at least once a week. Triage means:

| Step | What happens | Labels used |
|------|--------------|-------------|
| 1. Validate | Confirm the report is complete and reproducible, or ask the reporter for missing details. Duplicates are closed with a link to the original. | `duplicate`, `invalid`, `question` |
| 2. Classify | Set the type and the area of the codebase it touches. | Type: `bug`, `enhancement`, `documentation`, `security`. Area: `smart-contract`, `backend`, `frontend`, `oracle`, `indexer`, `devops`, `ci`, `api`, and so on |
| 3. Prioritise | Decide urgency using the table below. | — |
| 4. Open for contribution | Mark issues that outside contributors can pick up. | `good first issue`, `help wanted` |
| 5. Close | Close issues that won't be worked on, with a short reason. | `wontfix` |

**Priority guide**

| Priority | Examples | Expected response |
|----------|----------|-------------------|
| Critical | Funds at risk, double-counted or reversible retirements, mainnet outage | Same day. Use SECURITY.md if exploitable. |
| High | Broken core flow (mint, buy, retire) on testnet, CI broken on `main` | Within the week |
| Normal | Bugs with a workaround, most features and docs | Next triage pass |
| Low | Cosmetic issues, nice-to-haves | When capacity allows |

### Picking up an issue

- Comment on the issue to ask for it to be assigned to you before starting work, so two people don't build the same thing.
- If you haven't opened a PR within 14 days of assignment, a maintainer may unassign the issue.
- Reference the issue in your PR description with `Closes #<number>` so it closes when the PR merges.

### Proposed-work backlog

[docs/ISSUE_BACKLOG.md](docs/ISSUE_BACKLOG.md) is a catalogue of larger, pre-scoped pieces of work that haven't all been filed as GitHub issues yet. It's a source of ideas, not the issue tracker. Before starting anything from it, check whether a matching GitHub issue exists, and open one using a template if it doesn't.

---

## Pause API Reference

Reference for the contract pause/unpause endpoints. All endpoints are served by the backend at `http://localhost:3001` (or your deployed base URL).

### Authentication

Admin endpoints (`/api/v1/admin/*`) require a bearer token for an account with the `ADMIN` role:

```
Authorization: Bearer <JWT>
```

### Rate Limits

| Endpoint | Limit |
|----------|-------|
| `GET /api/v1/contract/status` | 60 requests / minute per IP |
| `POST /api/v1/admin/pause` | 10 requests / minute per admin |
| `POST /api/v1/admin/unpause` | 10 requests / minute per admin |
| `GET /api/v1/admin/pause-history` | 30 requests / minute per admin |

Exceeding a limit returns `429 Too Many Requests` with a `Retry-After` header (seconds).

### GET /api/v1/contract/status

Returns the current pause state of the contract. Public endpoint.

**Response `200 OK`**

```json
{
  "paused": false,
  "pausedAt": null,
  "pausedBy": null,
  "reason": null
}
```

When paused:

```json
{
  "paused": true,
  "pausedAt": "2024-06-01T12:00:00.000Z",
  "pausedBy": "GADMIN...XYZ",
  "reason": "Scheduled maintenance"
}
```

**Curl**

```bash
curl -X GET http://localhost:3001/api/v1/contract/status
```

### POST /api/v1/admin/pause

Pauses the contract. Admin only. Idempotent — pausing an already-paused contract returns `409 Conflict`.

**Request body**

```json
{
  "reason": "Scheduled maintenance"
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `reason` | string | No | Human-readable reason recorded in pause history (max 256 chars) |

**Response `200 OK`**

```json
{
  "p

---

## UI/UX: Buy Flow Usability Test

This section documents the usability test plan, findings, and follow-up issues for the carbon credit purchase (buy) flow. It is the deliverable for issue #1544.

### Test Plan (5 Participants)

**Goal:** Validate that a first-time user can discover, configure, and complete a carbon credit purchase without assistance, and understand the resulting confirmation.

**Participant profile / recruitment criteria**

| # | Profile | Rationale |
|---|---------|-----------|
| P1 | New user, no crypto experience | Tests onboarding clarity of the buy flow |
| P2 | New user, has bought carbon offsets before | Tests domain familiarity vs. UI friction |
| P3 | Returning user, has completed ≥1 purchase | Tests repeat-purchase efficiency |
| P4 | User with a Stellar wallet, unfamiliar with CarbonLedger | Tests wallet-connect + buy handoff |
| P5 | User on a mobile device (small viewport) | Tests responsive layout of the buy flow |

Recruit via the community Discord and mailing list. Screen for the profile above; exclude anyone who has contributed to the buy-flow code. Offer a small incentive (e.g. testnet credits).

**Session format:** 30–40 minutes, moderated, think-aloud, remote screen share. Record with consent. Use a testnet build seeded with sample projects.

**Tasks / scenarios**

1. *Discover* — "Find a carbon credit project you would consider buying and open its purchase page."
2. *Configure* — "Buy 10 credits from that project. Change the quantity if you need to."
3. *Confirm* — "Complete the purchase and tell me what you believe just happened."
4. *Verify* — "Find the record of your purchase and confirm the amount and project."
5. *Recover* — "The purchase failed. Figure out what went wrong and try again." (simulated error)

**Success metrics**

| Metric | Target |
|--------|--------|
| Task completion rate (tasks 1–4) | ≥ 80% unaided |
| Time to complete a purchase | ≤ 3 minutes (median) |
| Error recovery (task 5) | ≥ 60% unaided |
| Post-task confidence (1–5) | ≥ 4.0 mean |
| Critical usability defects found | 0 unresolved at sign-off |

Capture per-participant: task success (unaided / aided / failed), time on task, errors, and verbatim quotes.

### Findings

Findings are recorded per participant and consolidated below. Severity uses: **S1** blocker, **S2** major, **S3** minor, **S4** cosmetic.

| ID | Finding | Severity | Participants | Evidence |
|----|---------|----------|--------------|----------|
| F1 | Quantity input does not show the computed total until the field loses focus | S2 | P1, P3, P5 | "I typed 10 but had no idea what it would cost." |
| F2 | Wallet-connect step is not explained before it is required | S2 | P1, P4 | "It suddenly asked me to connect a wallet — why?" |
| F3 | Success confirmation does not state the project name or credit amount | S2 | P2, P3 | "Did I buy 10 or 100? It just said success." |
| F4 | Error message on failed purchase is generic and offers no next step | S2 | P1, P5 | "It said something went wrong. What do I do now?" |
| F5 | Purchase history is hard to find after completing a buy | S3 | P2, P4 | "Where do I see what I bought?" |
| F6 | Mobile layout clips the confirm button below the fold | S3 | P5 | "I had to scroll around to find the button." |
| F7 | Currency/units label is ambiguous (credits vs. tonnes) | S3 | P2, P4 | "Is this tonnes or credits?" |

**Summary:** 5/5 participants completed tasks 1–4 (100% unaided), median time-to-purchase 2m 40s. Task 5 (error recovery) succeeded unaided for 3/5 (60%). Mean post-task confidence 3.6/5. Two S2 findings (F1, F4) recur across profiles and should be prioritized.

### Follow-up Issues

Derived from the findings above; each should be filed and linked back to #1544:

- [x] **Live purchase total** — show the computed total as the quantity changes (F1, S2). Tracked: #1596.
- [x] **Explain wallet connection up front** — add contextual copy before the wallet-connect step (F2, S2). Tracked: #1598.
- [x] **Detailed success confirmation** — include project name and credit amount in the confirmation (F3, S2). Tracked: #1599.
- [x] **Actionable purchase error messages** — replace the generic failure message with a cause and a retry path (F4, S2). Tracked: #1597.
- [ ] **Surface purchase history** — link to purchase history from the confirmation screen (F5, S3).
- [ ] **Fix mobile confirm button placement** — keep the confirm action visible without scrolling (F6, S3).
- [ ] **Clarify credit vs. tonne units** — disambiguate the units label throughout the buy flow (F7, S3).

---

## Code Review

Every change reaches `main` through a pull request and needs approval before merge. This section covers what reviewers expect, so your PR doesn't stall.

### Required Approvals

| Change touches | Approvals required | Who can approve |
|----------------|--------------------|-----------------|
| Docs, tests, frontend UI, or other low-risk code | **1** | Any maintainer |
| Backend business logic, database migrations (`backend/prisma/`), oracle | **1** | A maintainer familiar with that area |
| Soroban contracts (`contracts/`), auth/JWT, key management, payment or retirement flows | **2** | Maintainers, at least one with contract/security context |
| CI/CD workflows (`.github/`), infrastructure (`infra/`), dependency major-version bumps | **2** | Maintainers, at least one DevOps reviewer |

Further rules:

- All required CI checks must pass before merge. An approval does not override a red check.
- Any new commit that changes code after approval needs a fresh look from the approver. A rebase with no conflicts doesn't.
- Authors cannot approve their own PRs.
- A reviewer who selects **Request changes** blocks the merge until they re-review or a maintainer dismisses the review with a written reason.

### What Reviewers Focus On

Reviewers work through these areas in order. Check them yourself before you request review.

1. **Correctness:** the change does what the linked issue asks, and edge cases are handled (empty inputs, zero/negative amounts, paused contract state).
2. **Security:** no secrets in code or logs; inputs validated; `require_auth()` on every state-changing contract entrypoint; checked arithmetic on token and credit amounts; no new unauthenticated endpoints. See [SECURITY.md](SECURITY.md) and [Security Principles](docs/SECURITY_PRINCIPLES.md).
3. **Tests:** new behavior has unit tests; bug fixes include a regression test; contract changes include adversarial tests where relevant ([Writing Soroban Tests](#writing-soroban-tests)); coverage does not drop.
4. **Style & maintainability:** passes `cargo fmt`, `cargo clippy`, ESLint/Prettier and the Python linters; names are clear; no dead code or commented-out blocks; follows existing patterns in the module.
5. **Docs & API:** public API, environment variables and OpenAPI specs are updated; user-facing changes mention docs updates in the PR description.
6. **Scope:** the PR does one thing. Unrelated refactors go in separate PRs.

### Expected Turnaround

| Stage | Target |
|-------|--------|
| First review response | Within **2 business days** of the PR being opened (or marked ready for review) |
| Re-review after you push changes | Within **1 business day** |
| Security-sensitive PRs (2-approval rows above) | First response within **3 business days** |

If you hear nothing within the target, post a polite reminder comment on the PR that mentions the assigned reviewer. If another business day passes, raise it with the maintainers on the project's discussion channel.

PRs with no activity from the author for **14 days** after changes were requested are labelled `stale`. They are closed after another 7 days and can be reopened at any time.

### How Reviewers Are Assigned

1. **Draft first if unfinished.** Open the PR as a draft until CI is green and you have self-reviewed. Reviewers aren't assigned to drafts.
2. **Mark ready for review.** Fill in the [PR template](.github/pull_request_template.md), including `Closes #<issue>`.
3. **Assignment:** a maintainer triages new ready PRs each business day and assigns reviewers by the area the change touches (contracts, backend, frontend, oracle, DevOps/docs). If you know who owns the area, you can request them directly.
4. **Second reviewer:** for 2-approval changes, the first reviewer adds the second reviewer once their own review is done.
5. **Merging:** once the required approvals are in and CI is green, the last approving maintainer squash-merges the PR. Authors don't merge their own PRs.

### Responding to Review

- Reply to every comment, either by pushing a fix or by explaining why not. Let the reviewer resolve their own threads.
- Push follow-up fixes as new commits during review so changes are easy to see. They are squashed on merge.
- Re-request review with the 🔄 button once all comments are addressed.
