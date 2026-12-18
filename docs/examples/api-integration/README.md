# API Integration — Runnable Examples

Runnable versions of the examples in the
[API Integration Guide](../../API_INTEGRATION_GUIDE.md). Both scripts call the
current `/api/v1` routes and do the same things:

1. List marketplace listings (public). This also checks that the API is reachable.
2. Optionally look up a project, credit batch and serial number (public).
3. If `STELLAR_SECRET_KEY` is set, log in with the challenge → sign → verify
   flow, refresh the access token using the refresh-token cookie, and make an
   authenticated call.

| File | Runtime | Dependencies |
|------|---------|--------------|
| [`integration.mjs`](integration.mjs) | Node.js ≥ 18 | none for public calls; `@stellar/stellar-sdk` for login |
| [`integration.py`](integration.py) | Python ≥ 3.9 | `requests`; `stellar-sdk` for login |

## Running

Start the backend locally (see [Local Development Setup](../../LOCAL_DEVELOPMENT_SETUP.md)),
then:

```bash
cd docs/examples/api-integration

# Node.js
node integration.mjs
npm install --no-save @stellar/stellar-sdk   # only for the login steps
STELLAR_SECRET_KEY=S... node integration.mjs

# Python
pip install requests stellar-sdk
python3 integration.py
STELLAR_SECRET_KEY=S... python3 integration.py
```

| Variable | Default | Purpose |
|----------|---------|---------|
| `CARBONLEDGER_URL` | `http://localhost:3000` | API base URL (without `/api/v1`) |
| `STELLAR_SECRET_KEY` | — | Enables the authenticated steps. **Use a testnet key only.** |
| `PROJECT_ID` / `BATCH_ID` / `SERIAL` | — | IDs for the optional lookups |

The scripts exit non-zero if the API is unreachable.

## CI

`node scripts/check-docs.mjs` (run by `.github/workflows/docs-check.yml`)
syntax-checks both scripts and every `javascript`/`python` block in the
integration guide. It also fails if the guide uses an unversioned (v0)
route.
