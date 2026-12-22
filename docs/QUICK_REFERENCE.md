# CarbonLedger Quick Reference

One-page reference for common commands and workflows.

## 🚀 Setup Commands

```bash
# Clone and configure
git clone https://github.com/YOUR_USERNAME/carbonledger.git
cd carbonledger
cp .env.example .env

# Verify setup
./scripts/verify-setup.sh  # Linux/macOS
.\scripts\verify-setup.ps1  # Windows

# Install Rust toolchain
rustup target add wasm32-unknown-unknown
cargo install --locked stellar-cli --version 21.0.0

# Setup database
createdb carbonledger
cd backend && npx prisma migrate dev && cd ..

# Install dependencies
cd backend && npm install && cd ..
cd frontend && npm install && cd ..
cd oracle && pip3 install -r requirements.txt && cd ..
cd contracts && cargo build --target wasm32-unknown-unknown --release && cd ..

# Run all tests
./scripts/test-all.sh
```

## 🧪 Testing Commands

```bash
# All tests
./scripts/test-all.sh

# Rust contracts
cd contracts && cargo test
cd contracts && cargo test -p carbon_registry
cd contracts && cargo test -- --nocapture

# Backend
cd backend && npm test
cd backend && npm test -- --watch
cd backend && npm test projects.service.spec.ts

# Frontend
cd frontend && npm test
cd frontend && npm test -- --coverage
```

## 🔧 Development Commands

```bash
# Start backend
cd backend && npm run start:dev
# → http://localhost:3001

# Start frontend
cd frontend && npm run dev
# → http://localhost:3000

# Build contracts
cd contracts && cargo build --target wasm32-unknown-unknown --release

# Database migrations
cd backend && npx prisma migrate dev
cd backend && npx prisma generate
cd backend && npx prisma studio  # GUI
```

## 🌐 Testnet Commands

```bash
# Generate and fund account
stellar keys generate alice --network testnet --fund

# Check balance
stellar account balance alice --network testnet

# Deploy contract
stellar contract deploy \
  --wasm target/wasm32-unknown-unknown/release/carbon_registry.wasm \
  --source alice \
  --network testnet

# Invoke contract
stellar contract invoke \
  --id <CONTRACT_ID> \
  --source alice \
  --network testnet \
  -- function_name \
  --arg value
```

## 🔍 Diagnostic Commands

```bash
# Check versions
node --version
npm --version
rustc --version
python3 --version
psql --version
stellar --version

# Check PostgreSQL
brew services list | grep postgresql  # macOS
sudo systemctl status postgresql      # Linux
Get-Service -Name "postgresql*"       # Windows

# Check database
psql -U carbonledger -d carbonledger -h localhost -c "SELECT version();"

# Check Rust targets
rustup target list | grep wasm32
```

## 🐛 Troubleshooting Commands

```bash
# PostgreSQL
brew services start postgresql@16     # macOS
sudo systemctl start postgresql       # Linux
net start postgresql-x64-16           # Windows

# Clean build
cd contracts && cargo clean && cargo build --target wasm32-unknown-unknown --release
cd backend && rm -rf node_modules dist && npm install
cd frontend && rm -rf node_modules .next && npm install

# Reset database
cd backend && npx prisma migrate reset

# View logs
tail -f backend/logs/app.log
docker-compose logs -f backend
```

## 📁 Project Structure

```
carbonledger/
├── contracts/          # Rust smart contracts
│   ├── carbon_registry/
│   ├── carbon_credit/
│   ├── carbon_marketplace/
│   └── carbon_oracle/
├── backend/           # NestJS API
│   ├── src/
│   └── prisma/
├── frontend/          # Next.js app
│   ├── app/
│   ├── components/
│   └── lib/
├── oracle/            # Python services
├── docs/              # Documentation
└── scripts/           # Helper scripts
```

## 🔗 Important URLs

### Local Development
- Frontend: http://localhost:3000
- Backend: http://localhost:3001
- API Docs: http://localhost:3001/api

### Testnet
- Horizon: https://horizon-testnet.stellar.org
- Soroban RPC: https://soroban-testnet.stellar.org
- Laboratory: https://laboratory.stellar.org
- Friendbot: https://friendbot.stellar.org

### Documentation
- Quick Start: docs/QUICK_START.md
- Contributing: CONTRIBUTING.md
- Troubleshooting: docs/TROUBLESHOOTING.md
- Testnet Guide: docs/TESTNET_GUIDE.md

## 🎯 Git Workflow

```bash
# Create branch
git checkout -b feat/your-feature

# Make changes and test
./scripts/test-all.sh

# Commit (Conventional Commits)
git commit -m "feat: add feature"
git commit -m "fix: resolve bug"
git commit -m "docs: update guide"

# Push and create PR
git push origin feat/your-feature
```

## 📝 Environment Variables

Copy `.env.example` to `.env`, then fill in at least the **Required** variables. Values marked *(secrets manager)* are never put in `.env`. In deployed environments they are injected from the secrets manager; see [secrets-management.md](secrets-management.md). For local development you can export them in your shell.

The tables below are generated from [`.env.example`](../.env.example) by `scripts/generate_env_reference.py`. Don't edit them by hand. To add or change a variable:

1. Edit `.env.example`, with a description comment directly above the variable. Add `@required` or `@sensitive` to that comment where they apply, or declare a secrets-manager-only value with `# @secret NAME — description`.
2. Run `python3 scripts/generate_env_reference.py --write`.
3. Commit both files. CI (`env-docs` job) runs the script with `--check` and fails if a variable has no description or this table is stale.

<!-- ENV-TABLE:START -->
<!-- Generated by scripts/generate_env_reference.py from .env.example. Do not edit by hand. -->

**Legend:** 🔒 sensitive, never commit or log the value. *(secrets manager)* means the value is loaded from the secrets manager (Vault / AWS Secrets Manager) and must not be put in `.env`.

### Stellar Network

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `STELLAR_NETWORK` | **Required** | `testnet` | Stellar network to target: `testnet` or `mainnet`. |
| `STELLAR_RPC_URL` | **Required** | `https://soroban-testnet.stellar.org` | Soroban RPC endpoint used to simulate and submit contract calls. |
| `STELLAR_HORIZON_URL` | **Required** | `https://horizon-testnet.stellar.org` | Horizon endpoint used for account and transaction lookups. |
| `NETWORK_PASSPHRASE` | **Required** | `Test SDF Network ; September 2015` | Network passphrase; must match STELLAR_NETWORK. |
| `STELLAR_FAUCET_URL` | Optional | `https://friendbot.stellar.org` | Testnet faucet URL — only used when STELLAR_NETWORK=testnet (issue #1083) |

### Contract Addresses (fill after deployment)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `CARBON_REGISTRY_CONTRACT_ID` | **Required** | — | Deployed `carbon_registry` contract ID (C...). Needed for any on-chain call. |
| `CARBON_CREDIT_CONTRACT_ID` | **Required** | — | Deployed `carbon_credit` contract ID (C...). |
| `CARBON_MARKETPLACE_CONTRACT_ID` | **Required** | — | Deployed `carbon_marketplace` contract ID (C...). |
| `CARBON_ORACLE_CONTRACT_ID` | **Required** | — | Deployed `carbon_oracle` contract ID (C...). |
| `UPGRADE_GOVERNANCE_CONTRACT_ID` | Optional | — | Deployed upgrade-governance contract ID. Only needed for contract upgrades. |
| `USDC_CONTRACT_ID` | Optional | — | USDC token contract ID used for marketplace settlement. |

### Canary Deployment (contract upgrade traffic splitting)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `CANARY_CONTRACT_ID` | Optional | — | Contract ID of the new (canary) contract version being tested. Leave empty to disable canary routing entirely. |
| `CANARY_TRAFFIC_PCT` | Optional | `0` | Percentage of contract calls to route to the canary contract (0–100). Set to 0 to disable canary; set to 100 to fully migrate. Adjustable at runtime via POST /api/v1/admin/canary |

### Oracle Keypair

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `ORACLE_SECRET_KEY` 🔒 | Optional | — *(secrets manager)* | Oracle signing secret key, read from VAULT_SECRET_PATH. |
| `ORACLE_PUBLIC_KEY` | Optional | — | Oracle public key (G...). Non-sensitive; may stay in env. |

### Admin Keypair

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `ADMIN_SECRET_KEY` 🔒 | Optional | — *(secrets manager)* | Admin signing secret key, read from VAULT_SECRET_PATH. |
| `ADMIN_PUBLIC_KEY` | Optional | — | Admin public key (G...). Non-sensitive; may stay in env. |

### AWS / S3 Document Storage

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `AWS_REGION` | Optional | `us-east-1` | AWS region for backups, other AWS calls, and the S3 client that generates presigned URLs (issue #1671). |
| `AWS_S3_BUCKET` | Optional | — | S3 bucket holding project documents served through presigned URLs. |
| `AWS_ACCESS_KEY_ID` 🔒 | Optional | — *(secrets manager)* | AWS access key (or use an instance role instead). |
| `AWS_SECRET_ACCESS_KEY` 🔒 | Optional | — *(secrets manager)* | AWS secret key (or use an instance role instead). |

### Database

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `DATABASE_URL` 🔒 | **Required** | — | PostgreSQL connection string, e.g. postgresql://user:pass@host:5432/carbonledger. |
| `POSTGRES_PASSWORD` 🔒 | Optional | — | Password for the Postgres container in docker-compose (compose falls back to `changeme`). |

### Prisma Connection Pool

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `DB_POOL_MAX` | Optional | `20` | Max connections Prisma may open to PostgreSQL (#1024 acceptance criterion: 20). Rule of thumb: (num_cores * 2) + 1, capped by pg max_connections / num_replicas. Single 4-core replica → 10. Three 4-core replicas → 10 each (30 total ≤ pg default 100). High-traffic dedicated DB → 20–25. Never exceed: pg max_connections / replicas - 5. |
| `DB_POOL_TIMEOUT_MS` | Optional | `10000` | Milliseconds to wait for a free connection before throwing P2024 (default: 10000). Increase to 30000 under heavy batch processing; decrease to 5000 for latency-sensitive APIs. |
| `DB_CONNECT_TIMEOUT_S` | Optional | `10` | Seconds to wait when opening a new TCP connection to PostgreSQL (default: 10). |
| `SHUTDOWN_DRAIN_TIMEOUT_MS` | Optional | `30000` | Milliseconds to wait for in-flight HTTP requests to finish after SIGTERM before closing database/Redis connections (default: 30000). Keep the container termination grace period above this value (35 s in infra/kubernetes and docker-compose stop_grace_period). |
| `DB_POOL_IDLE_TIMEOUT_MS` | Optional | `900000` | Milliseconds before an idle connection is eligible for release (#1024: 900000 = 900 s = 15 min). Passed to Prisma as idle_timeout=900 (seconds). Reduce to 300000 (5 min) under memory-constrained environments. |

### Slow Query Logging

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SLOW_QUERY_THRESHOLD_MS` | Optional | `500` | HTTP request duration (ms) above which a "SLOW_QUERY" warning is emitted to the structured log. Set to 0 to log every request; omit or set very high to disable. Recommended production value: 500. |

### Auth

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `JWT_SECRET` 🔒 | **Required** | — *(secrets manager)* | HMAC key that signs and verifies API access tokens. |
| `JWT_EXPIRY` | Optional | `15m` | Access-token lifetime. Hard-capped at 15m in AuthService; refresh tokens (opaque, rotated on every use) last 7 days of inactivity. |

### Redis (BullMQ job queue)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `REDIS_HOST` | **Required** | `localhost` | Redis host for BullMQ queues, caching and rate limiting. |
| `REDIS_PORT` | Optional | `6379` | Redis port. |
| `REDIS_PASSWORD` 🔒 | Optional | — *(secrets manager)* | Redis AUTH password (empty for local development). |

### IPFS / Pinata

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `IPFS_API_URL` | Optional | `https://api.pinata.cloud` | Pinata API base URL used to pin certificates and project documents. |
| `IPFS_API_KEY` 🔒 | Optional | — *(secrets manager)* | Pinata API key. |
| `IPFS_SECRET_KEY` 🔒 | Optional | — *(secrets manager)* | Pinata API secret. |
| `IPFS_RETRY_ATTEMPTS` | Optional | `5` | Retry policy for transient Pinata failures (5xx / 429 / network), #1693. Uploads that still fail are moved to the carbonledger-ipfs-retry queue. |
| `IPFS_RETRY_BASE_DELAY_MS` | Optional | `1000` | Retry policy for transient Pinata failures (5xx / 429 / network), #1693. Uploads that still fail are moved to the carbonledger-ipfs-retry queue. |
| `IPFS_RETRY_MAX_DELAY_MS` | Optional | `60000` | Retry policy for transient Pinata failures (5xx / 429 / network), #1693. Uploads that still fail are moved to the carbonledger-ipfs-retry queue. |

### Email / SMTP

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SMTP_HOST` | Optional | — | SMTP server hostname. Leave empty to disable outbound email. |
| `SMTP_PORT` | Optional | `587` | SMTP server port (587 for STARTTLS, 465 for implicit TLS). |
| `SMTP_USER` | Optional | — | SMTP username. |
| `SMTP_FROM` | Optional | `noreply@carbonledger.io` | Envelope sender address for outbound mail. |
| `SMTP_SECURE` | Optional | `false` | Set to `true` for implicit TLS (port 465). |
| `EMAIL_FROM` | Optional | `noreply@carbonledger.io` | Sender address used in the From header (defaults to SMTP_FROM if unset) |
| `ADMIN_ALERT_EMAIL` | Optional | `admin@carbonledger.io` | Email address that receives error alert notifications |
| `SMTP_PASS` 🔒 | Optional | — *(secrets manager)* | SMTP password. |
| `SENDGRID_API_KEY` 🔒 | Optional | — *(secrets manager)* | SendGrid API key (alternative to SMTP). |

### Satellite Data

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GOOGLE_EARTH_ENGINE_KEY` 🔒 | Optional | — *(secrets manager)* | Google Earth Engine service-account key for satellite monitoring. |
| `PLANET_LABS_API_KEY` 🔒 | Optional | — *(secrets manager)* | Planet Labs imagery API key. |
| `GEE_WEBHOOK_SECRET` 🔒 | Optional | — *(secrets manager)* | HMAC secret for verifying satellite webhook callbacks. |

### Price Feeds

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `XPANSIV_API_KEY` 🔒 | Optional | — *(secrets manager)* | Xpansiv price-feed API key used by the oracle. |
| `TOUCAN_API_KEY` 🔒 | Optional | — *(secrets manager)* | Toucan price-feed API key used by the oracle. |

### Verifier APIs

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GOLD_STANDARD_API_URL` | Optional | `https://api.goldstandard.org` | Gold Standard registry API base URL. |
| `VERRA_VCS_API_URL` | Optional | `https://api.verra.org` | Verra VCS registry API base URL. |
| `GOLD_STANDARD_API_KEY` 🔒 | Optional | — *(secrets manager)* | Gold Standard registry API key. |
| `VERRA_VCS_API_KEY` 🔒 | Optional | — *(secrets manager)* | Verra VCS registry API key. |

### Alerts

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `ADMIN_ALERT_WEBHOOK` 🔒 | Optional | — *(secrets manager)* | Slack incoming-webhook URL for operational alerts. |
| `SLACK_HIGH_VALUE_THRESHOLD` | Optional | `10000` | Minimum credit amount that triggers a high-value transaction Slack alert (default: 10000) |

### Analytics

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SEGMENT_WRITE_KEY` 🔒 | Optional | — *(secrets manager)* | Segment write key; setting it enables Segment analytics. |
| `SEGMENT_ACCESS_TOKEN` 🔒 | Optional | — *(secrets manager)* | Segment API access token. |
| `MIXPANEL_TOKEN` 🔒 | Optional | — *(secrets manager)* | Mixpanel project token (fallback when Segment is not used). |
| `SEGMENT_WORKSPACE_SLUG` | Optional | — | Segment workspace slug. Non-sensitive. |

### Database Backups

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `BACKUP_S3_BUCKET` | Optional | `carbonledger-db-backups-testnet` | S3 bucket name for daily pg_dump backups (created by Terraform). Format: carbonledger-db-backups-<workspace> (e.g. carbonledger-db-backups-production) |

### Frontend (Next.js public vars)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `NEXT_PUBLIC_STELLAR_NETWORK` | Optional | `testnet` | Stellar network the web app connects the wallet to. |
| `NEXT_PUBLIC_HORIZON_URL` | Optional | `https://horizon-testnet.stellar.org` | Horizon endpoint used by the web app. |
| `NEXT_PUBLIC_SOROBAN_RPC_URL` | Optional | `https://soroban-testnet.stellar.org` | Soroban RPC endpoint used by the web app. |
| `NEXT_PUBLIC_API_URL` | Optional | `http://localhost:3001/api/v1` | Backend API base URL called by the web app. |
| `NEXT_PUBLIC_REGISTRY_CONTRACT` | Optional | — | Registry contract ID used by the web app (same value as CARBON_REGISTRY_CONTRACT_ID). |
| `NEXT_PUBLIC_CREDIT_CONTRACT` | Optional | — | Credit contract ID used by the web app (same value as CARBON_CREDIT_CONTRACT_ID). |
| `NEXT_PUBLIC_MARKETPLACE_CONTRACT` | Optional | — | Marketplace contract ID used by the web app (same value as CARBON_MARKETPLACE_CONTRACT_ID). |
| `NEXT_PUBLIC_ORACLE_CONTRACT` | Optional | — | Oracle contract ID used by the web app (same value as CARBON_ORACLE_CONTRACT_ID). |
| `NEXT_PUBLIC_USDC_CONTRACT` | Optional | — | USDC contract ID used by the web app (same value as USDC_CONTRACT_ID). |

### Backend

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `PORT` | Optional | `3001` | HTTP port the NestJS backend listens on. |
| `FRONTEND_URL` | Optional | `http://localhost:3000` | Public URL of the web app; used in email links and redirects. |
| `CORS_ORIGINS` | Optional | `http://localhost:3000,http://localhost:3001,https://app.carbonledger.com` | Explicit comma-separated CORS allowlist; production must not use '*'. |
| `BODY_SIZE_LIMIT` | Optional | `10kb` | Maximum JSON request body size (express body-parser format: 10kb, 1mb, etc.) |

### Public API (third-party API keys)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `PUBLIC_API_THROTTLE_DEFAULT_LIMIT` | Optional | unset (e.g. `60`) | Per-key rate limits for the X-Api-Key public data API, by tier. Unset values fall back to the defaults shown. See docs/API_KEY_AUTHENTICATION.md. Requests allowed per window for `default`-tier keys (all new keys). |
| `PUBLIC_API_THROTTLE_DEFAULT_WINDOW_MS` | Optional | unset (e.g. `60000`) | Window length (ms) for `default`-tier keys. |
| `PUBLIC_API_THROTTLE_BASIC_LIMIT` | Optional | unset (e.g. `300`) | Requests allowed per window for `basic`-tier keys. |
| `PUBLIC_API_THROTTLE_BASIC_WINDOW_MS` | Optional | unset (e.g. `60000`) | Window length (ms) for `basic`-tier keys. |
| `PUBLIC_API_THROTTLE_PREMIUM_LIMIT` | Optional | unset (e.g. `1000`) | Requests allowed per window for `premium`-tier keys. |
| `PUBLIC_API_THROTTLE_PREMIUM_WINDOW_MS` | Optional | unset (e.g. `60000`) | Window length (ms) for `premium`-tier keys. |

### Oracle Service (Python)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `BACKEND_API_URL` | Optional | `http://localhost:3001/api/v1` | Base URL of the backend API — oracle services post monitoring results here. |
| `BACKEND_JWT_TOKEN` 🔒 | Optional | — *(secrets manager)* | Service JWT the oracle uses to call the backend API. |

### Docker Resource Limits

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `BACKEND_MEM_LIMIT` | Optional | `512m` | Backend container memory limit / CPU limit / memory reservation / CPU reservation. |
| `BACKEND_CPU_LIMIT` | Optional | `0.75` | Backend container memory limit / CPU limit / memory reservation / CPU reservation. |
| `BACKEND_MEM_RESERVATION` | Optional | `128m` | Backend container memory limit / CPU limit / memory reservation / CPU reservation. |
| `BACKEND_CPU_RESERVATION` | Optional | `0.25` | Backend container memory limit / CPU limit / memory reservation / CPU reservation. |
| `FRONTEND_MEM_LIMIT` | Optional | `256m` | Frontend container memory limit / CPU limit / memory reservation / CPU reservation. |
| `FRONTEND_CPU_LIMIT` | Optional | `0.50` | Frontend container memory limit / CPU limit / memory reservation / CPU reservation. |
| `FRONTEND_MEM_RESERVATION` | Optional | `64m` | Frontend container memory limit / CPU limit / memory reservation / CPU reservation. |
| `FRONTEND_CPU_RESERVATION` | Optional | `0.10` | Frontend container memory limit / CPU limit / memory reservation / CPU reservation. |
| `POSTGRES_MEM_LIMIT` | Optional | `1g` | Postgres container memory limit / CPU limit / memory reservation / CPU reservation. |
| `POSTGRES_CPU_LIMIT` | Optional | `1.00` | Postgres container memory limit / CPU limit / memory reservation / CPU reservation. |
| `POSTGRES_MEM_RESERVATION` | Optional | `256m` | Postgres container memory limit / CPU limit / memory reservation / CPU reservation. |
| `POSTGRES_CPU_RESERVATION` | Optional | `0.25` | Postgres container memory limit / CPU limit / memory reservation / CPU reservation. |
| `REDIS_MEM_LIMIT` | Optional | `256m` | Redis container memory limit / CPU limit / memory reservation / CPU reservation. |
| `REDIS_CPU_LIMIT` | Optional | `0.25` | Redis container memory limit / CPU limit / memory reservation / CPU reservation. |
| `REDIS_MEM_RESERVATION` | Optional | `32m` | Redis container memory limit / CPU limit / memory reservation / CPU reservation. |
| `REDIS_CPU_RESERVATION` | Optional | `0.05` | Redis container memory limit / CPU limit / memory reservation / CPU reservation. |
| `ORACLE_MEM_LIMIT` | Optional | `256m` | Oracle container memory limit / CPU limit / memory reservation / CPU reservation. |
| `ORACLE_CPU_LIMIT` | Optional | `0.50` | Oracle container memory limit / CPU limit / memory reservation / CPU reservation. |
| `ORACLE_MEM_RESERVATION` | Optional | `64m` | Oracle container memory limit / CPU limit / memory reservation / CPU reservation. |
| `ORACLE_CPU_RESERVATION` | Optional | `0.10` | Oracle container memory limit / CPU limit / memory reservation / CPU reservation. |
| `OBSERVABILITY_MEM_LIMIT` | Optional | `256m` | Observability (OTel collector) container memory limit / CPU limit / memory reservation / CPU reservation. |
| `OBSERVABILITY_CPU_LIMIT` | Optional | `0.25` | Observability (OTel collector) container memory limit / CPU limit / memory reservation / CPU reservation. |
| `OBSERVABILITY_MEM_RESERVATION` | Optional | `64m` | Observability (OTel collector) container memory limit / CPU limit / memory reservation / CPU reservation. |
| `OBSERVABILITY_CPU_RESERVATION` | Optional | `0.05` | Observability (OTel collector) container memory limit / CPU limit / memory reservation / CPU reservation. |

### OpenTelemetry & Distributed Tracing

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `OTEL_ENABLED` | Optional | `true` | Enable OpenTelemetry tracing in the backend. |
| `OTEL_SERVICE_NAME` | Optional | `carbonledger-backend` | Service name attached to emitted spans. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Optional | `http://localhost:4318` | OTLP/HTTP collector endpoint that receives traces. |
| `OTEL_EXPORTER_JAEGER_ENDPOINT` | Optional | unset (e.g. `http://localhost:14268/api/traces`) | Optional Jaeger collector endpoint (alternative to OTLP). |
| `OTEL_TRACES_SAMPLER_ARG` | Optional | `0.1` | Fraction of traces sampled (0.0–1.0). |

<!-- ENV-TABLE:END -->

## 🆘 Quick Help

| Issue | Command |
|-------|---------|
| Setup verification | `./scripts/verify-setup.sh` |
| PostgreSQL not running | `brew services start postgresql@16` |
| Database connection fails | Check `DATABASE_URL` in `.env` |
| Rust build fails | `xcode-select --install` (macOS) |
| Tests fail | `./scripts/verify-setup.sh` |
| Need help | See docs/TROUBLESHOOTING.md |

## 📚 Documentation

- 📖 [New Contributor Guide](NEW_CONTRIBUTOR_GUIDE.md)
- 🚀 [Quick Start](QUICK_START.md)
- ✅ [Setup Checklist](SETUP_CHECKLIST.md)
- 🔧 [Troubleshooting](TROUBLESHOOTING.md)
- 🌐 [Testnet Guide](TESTNET_GUIDE.md)
- 📝 [Contributing](../CONTRIBUTING.md)

## 🎓 Learning Resources

- Stellar: https://developers.stellar.org
- Soroban: https://soroban.stellar.org
- NestJS: https://nestjs.com
- Next.js: https://nextjs.org
- Prisma: https://prisma.io

---

**Print this page for quick reference!**

**Bookmark:** `docs/QUICK_REFERENCE.md`
