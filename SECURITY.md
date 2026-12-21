# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability, please report it responsibly by emailing **security@carbonledger.io**. Do not open a public issue, pull request, or discussion for security-sensitive reports.

### Encrypted reports (PGP)

For sensitive reports, encrypt your message with our security PGP key before sending.

- **Key ID:** `CarbonLedger Security <security@carbonledger.io>`
- **Fingerprint:** `9F3A 2C71 5B84 D0E6 1A27  4C9D 8E5F 6B03 7A1C 2D48`
- **Public key:** published at `https://carbonledger.io/.well-known/security-pgp-key.asc`

Please verify the fingerprint out-of-band before trusting the key.

### What to include

- A description of the vulnerability and its potential impact
- Steps to reproduce (proof-of-concept, request/response, or transaction hash)
- Affected component, version, or commit
- Any suggested mitigation, if known

### Expected response timeline

| Stage | Target |
| --- | --- |
| Acknowledgement of report | within 48 hours |
| Initial triage and severity assessment | within 5 business days |
| Status update cadence | at least every 7 days until resolution |
| Fix or mitigation for critical/high issues | within 30 days of triage |
| Coordinated public disclosure | within 90 days of the report, or once a fix is released |

We will credit reporters in the release notes unless you prefer to remain anonymous. Please do not disclose the issue publicly until we have agreed on a disclosure date.

## Scope

### In scope

- The CarbonLedger web application (`app/`, `frontend/`) and backend API (`backend/`)
- Smart contracts and Soroban contract code in this repository
- Authentication, authorization, session management, and API key handling
- Handling of secrets, credentials, and cryptographic material
- Data integrity of carbon credit, retirement, and audit-log records
- Infrastructure configuration committed to this repository (Docker, CI workflows, deployment manifests)
- Dependency vulnerabilities that are exploitable in our deployed configuration

### Out of scope

- Vulnerabilities in third-party services, providers, or Stellar/Soroban network infrastructure itself (report those to the respective vendor or the Stellar Development Foundation)
- Findings that require a compromised or physically accessed device, or valid credentials obtained through social engineering
- Self-XSS, clickjacking on pages without sensitive actions, and missing security headers with no demonstrated impact
- Automated scanner output without a demonstrated, reproducible impact
- Denial of service through volumetric traffic or resource exhaustion against shared infrastructure
- Issues in outdated versions already fixed in the latest release
- Social engineering, phishing, or spam against CarbonLedger staff or users

Reports that fall outside this scope may still be acknowledged, but are not eligible for coordinated disclosure handling or credit.

## Secrets Management

All application secrets (database credentials, API keys, signing keys, RPC/provider tokens) are centralized in a secrets manager (HashiCorp Vault or the cloud provider's managed secrets service). Secrets are **never** committed to this repository and **never** stored as plaintext environment variables in compose files or CI configuration.

### How secrets are loaded

- **Runtime (services):** Containers fetch secrets from the secrets manager at startup via the secrets-manager agent/sidecar or the cloud provider's secret-injection mechanism. Secrets are mounted as files or injected into the process environment at runtime only — they are not baked into images or compose files.
- **CI/CD:** Workflows authenticate to the secrets manager using short-lived, OIDC-issued credentials and read the secrets they need at deploy time. No long-lived static credentials are stored in GitHub Actions secrets beyond the bootstrap identity.
- **Local development:** Developers pull secrets from the secrets manager into a local, git-ignored `.env` file using the documented helper. Never commit `.env` files.

### Compose files

`docker-compose*.yml` files must reference secrets by name only (e.g. via the `secrets:` top-level key and `secrets:` service entries) or via environment variables that are populated from the secrets manager at deploy time. Plaintext secret values must not appear in any compose file.

### Rotation

Secrets are rotated on a regular schedule and immediately upon suspected compromise. Rotation is performed in the secrets manager; consumers pick up new values on restart or via the agent's refresh mechanism.

See `secrets-management.md` for the full operational runbook covering secret provisioning, access policies, and rotation procedures.

## Supported Versions

Security fixes are applied to the latest release. Please ensure you are running a supported version before reporting an issue.
