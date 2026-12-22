# API Key Authentication for Third-Party Integrators

This guide is for external developers (ESG platforms, registries, data providers and analytics tools) who read CarbonLedger data from their own servers. It covers getting an API key, sending it on requests, rotating and revoking it, and the rate limits that apply.

> **Which credential do I need?**
>
> | You are… | Use | Guide |
> |----------|-----|-------|
> | A server-side integration reading project, credit-batch or certificate data | **API key** (`X-Api-Key` header) | This page |
> | Acting *as* a Stellar account: minting, buying, transferring or retiring credits | **Wallet JWT** (`Authorization: Bearer`) | [backend/docs/AUTH.md](../backend/docs/AUTH.md), [API Integration Guide §1](API_INTEGRATION_GUIDE.md#1-authentication) |
>
> API keys give **read-only** access to the public data API. They can never move or retire credits.

---

## Contents

1. [Base URL and endpoints](#1-base-url-and-endpoints)
2. [Create an API key](#2-create-an-api-key)
3. [Authenticate requests](#3-authenticate-requests)
4. [Rate limits and key tiers](#4-rate-limits-and-key-tiers)
5. [Rotate a key](#5-rotate-a-key)
6. [Revoke a key](#6-revoke-a-key)
7. [Security checklist](#7-security-checklist)
8. [Troubleshooting](#8-troubleshooting)

---

## 1. Base URL and endpoints

All examples on this page use a `BASE` variable:

| Environment | `BASE` |
|-------------|--------|
| Production | `https://carbonledger.io/api/v1` |
| Local development | `http://localhost:3001/api/v1` |

The public data API is mounted under `/v1/` *inside* the versioned API prefix, so full paths contain `v1` twice (for example `https://carbonledger.io/api/v1/v1/projects`). This is expected.

| Method & path | Auth | Purpose |
|---------------|------|---------|
| `POST {BASE}/v1/api-keys` | None | Create an API key |
| `GET {BASE}/v1/projects` | API key | List verified projects (`methodology`, `country`, `vintage`, `limit` ≤ 100, `cursor`) |
| `GET {BASE}/v1/credits/batch/{batchId}` | API key | Get one credit batch |
| `GET {BASE}/v1/certificates/{retirementId}` | API key | Verify a retirement certificate |

The machine-readable contract is [backend/docs/public-api.openapi.yaml](../backend/docs/public-api.openapi.yaml).

---

## 2. Create an API key

**Step 1: Send your organization details.** No account or wallet is needed.

```bash
curl -sS -X POST "$BASE/v1/api-keys" \
  -H "Content-Type: application/json" \
  -d '{
        "organizationName": "Acme ESG Platform",
        "contactEmail": "api-admin@acme.example"
      }'
```

| Field | Rules |
|-------|-------|
| `organizationName` | String, at least 2 characters. Shown to CarbonLedger operators, so use your legal or product name. |
| `contactEmail` | A valid email address. Use a shared team mailbox, not a personal one: it is where security and revocation notices go. |

**Step 2: Save the key from the response.** A successful call returns `201 Created`:

```json
{
  "id": "clx8k2m4p0000qz8h3v6f1a2b",
  "key": "cl_7c1e9a4f2b8d6035e1a9c7f4b2d8e6a0c3f5b7d9e1a3c5f7",
  "organizationName": "Acme ESG Platform",
  "contactEmail": "api-admin@acme.example",
  "createdAt": "2026-12-18T10:15:42.381Z"
}
```

- `key` is the secret. It always starts with `cl_` followed by 48 hexadecimal characters.
- `id` is the key's public identifier. Quote it, never the key itself, when you contact CarbonLedger about the key (for example to request revocation).
- **The key is only returned once.** Store it straight away in a secrets manager (AWS Secrets Manager, Vault, GCP Secret Manager, a CI secret store). If you lose it, create a new key and have the old one revoked.

A body that fails validation returns `400 Bad Request` with a message listing the invalid fields.

**Step 3: Make a test call** (next section) to confirm the key works.

---

## 3. Authenticate requests

Send the key in the `X-Api-Key` header on every request:

```http
GET /api/v1/v1/projects?country=BR&limit=20 HTTP/1.1
Host: carbonledger.io
X-Api-Key: cl_7c1e9a4f2b8d6035e1a9c7f4b2d8e6a0c3f5b7d9e1a3c5f7
Accept: application/json
```

> `X-Api-Key` is the **only** header the API-key guard accepts. Sending the key as `Authorization: Bearer cl_…` returns `401 API key required`. Never put the key in a query string, because URLs end up in proxy and server logs.

### cURL

```bash
export CARBONLEDGER_API_KEY="cl_..."   # loaded from your secrets manager

curl -sS "$BASE/v1/projects?country=BR&limit=20" \
  -H "X-Api-Key: $CARBONLEDGER_API_KEY"
```

### JavaScript (Node 18+)

```js
const BASE = process.env.CARBONLEDGER_BASE ?? 'https://carbonledger.io/api/v1';
const API_KEY = process.env.CARBONLEDGER_API_KEY;

async function carbonledger(path, params = {}) {
  const url = new URL(`${BASE}${path}`);
  Object.entries(params).forEach(([k, v]) => v != null && url.searchParams.set(k, v));

  const res = await fetch(url, { headers: { 'X-Api-Key': API_KEY } });
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get('Retry-After') ?? 1);
    await new Promise((r) => setTimeout(r, retryAfter * 1000));
    return carbonledger(path, params);
  }
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json();
}

const page = await carbonledger('/v1/projects', { country: 'BR', limit: 20 });
const cert = await carbonledger('/v1/certificates/ret_abc123');
```

### Python (requests)

```python
import os
import time

import requests

BASE = os.environ.get("CARBONLEDGER_BASE", "https://carbonledger.io/api/v1")
session = requests.Session()
session.headers["X-Api-Key"] = os.environ["CARBONLEDGER_API_KEY"]


def carbonledger(path, **params):
    while True:
        resp = session.get(f"{BASE}{path}", params=params, timeout=30)
        if resp.status_code == 429:
            time.sleep(int(resp.headers.get("Retry-After", "1")))
            continue
        resp.raise_for_status()
        return resp.json()


projects = carbonledger("/v1/projects", country="BR", limit=20)
batch = carbonledger("/v1/credits/batch/batch_456")
```

### Authentication errors

| Status | Body `message` | Meaning |
|--------|----------------|---------|
| `401` | `API key required` | No `X-Api-Key` header was sent. |
| `401` | `Invalid or inactive API key` | The key does not exist or has been revoked. |
| `429` | `Rate limit exceeded for this API key` | See [§4](#4-rate-limits-and-key-tiers). |

---

## 4. Rate limits and key tiers

Limits are counted **per API key**, so one heavy consumer cannot use up another integrator's quota. Each key belongs to a tier:

| Tier | Requests per minute | Window | Who gets it |
|------|--------------------:|--------|-------------|
| `default` | **60** | 60 s fixed window | Every newly created key |
| `basic` | **300** | 60 s fixed window | Reserved for higher-volume partners |
| `premium` | **1,000** | 60 s fixed window | Reserved for high-volume partners |

In addition, the data endpoints (`/v1/projects`, `/v1/credits/batch/…`, `/v1/certificates/…`) have a daily ceiling of **1,000 requests per 24 hours** per client.

> **Current status of tiers:** key records do not yet store a tier, so **all keys are throttled at the `default` tier (60 req/min)** today. The `basic` and `premium` quotas exist in the throttler and are documented here so you can plan capacity. If you need more than the default, contact CarbonLedger before you depend on it.

Operators can tune each tier per deployment with `PUBLIC_API_THROTTLE_<TIER>_LIMIT` and `PUBLIC_API_THROTTLE_<TIER>_WINDOW_MS` (for example `PUBLIC_API_THROTTLE_DEFAULT_LIMIT=120`). See the environment variable table in [QUICK_REFERENCE.md](QUICK_REFERENCE.md#-environment-variables).

### Rate-limit headers

Every response to a request that carries an API key includes:

| Header | Meaning |
|--------|---------|
| `X-RateLimit-Limit` | Requests allowed in the current window for your tier |
| `X-RateLimit-Remaining` | Requests left in the current window |
| `X-RateLimit-Reset` | Unix time (seconds) when the window resets |
| `Retry-After` | On `429` only: seconds to wait before retrying |

A throttled request returns:

```json
{
  "statusCode": 429,
  "message": "Rate limit exceeded for this API key",
  "retryAfter": 23
}
```

**Client guidance:** watch `X-RateLimit-Remaining` and slow down before it reaches 0. On `429`, wait `Retry-After` seconds before retrying; don't retry in a tight loop. Cache project and certificate responses, which change rarely.

---

## 5. Rotate a key

Rotate keys on a schedule (we recommend every **90 days**), when someone with access to the key leaves your team, and **immediately** if you suspect a leak. Keys don't expire on their own.

There is no self-service rotate endpoint yet. Rotation is done by creating a new key, switching over, then revoking the old one, so there is no downtime:

1. **Create the replacement key** with `POST {BASE}/v1/api-keys` ([§2](#2-create-an-api-key)), using the same `organizationName` and `contactEmail`. Record the new `id`.
2. **Store it** next to the current key in your secrets manager (for example `CARBONLEDGER_API_KEY_NEXT`).
3. **Roll out** the new key to every service and job that calls CarbonLedger. Both keys are valid during this overlap.
4. **Verify** that calls succeed with the new key. Check your logs for any remaining caller still sending the old one.
5. **Revoke the old key** ([§6](#6-revoke-a-key)), quoting its `id`.
6. **Confirm** that a request with the old key now returns `401 Invalid or inactive API key`, then delete it from your secrets store.

Keep the overlap short, ideally hours, not days.

---

## 6. Revoke a key

Revocation is permanent and takes effect on the **next request**: the key is checked against the database on every call, and nothing is cached.

### As an integrator

Ask CarbonLedger to revoke the key through the security contact in [SECURITY.md](../SECURITY.md). Include:

- the key `id` (never the key itself),
- your `organizationName` and `contactEmail`,
- whether the key is **suspected compromised**. If so, mark the request urgent and rotate first if you can ([§5](#5-rotate-a-key)).

If a key has leaked and you can't rotate fast enough, request revocation straight away. A short outage is better than leaked access.

### As a CarbonLedger operator

Keys live in the `ApiKey` table and are revoked by setting `isActive` to `false`. Rows are never deleted, which keeps the audit trail. Run this against the production database through the normal change-approved access path:

```sql
-- Look up by the id the integrator gave you; confirm the organization first.
SELECT id, "organizationName", "contactEmail", "isActive", "createdAt"
FROM "ApiKey"
WHERE id = 'clx8k2m4p0000qz8h3v6f1a2b';

UPDATE "ApiKey"
SET "isActive" = false
WHERE id = 'clx8k2m4p0000qz8h3v6f1a2b';
```

Then reply to the contact email to confirm the revocation, and record it in the incident or audit log. For a suspected leak, also follow [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md).

---

## 7. Security checklist

- [ ] The key is stored in a secrets manager and never committed to source control. Add `cl_[0-9a-f]{48}` to your secret-scanning patterns.
- [ ] The key is only used server-side. Never ship it in a browser, mobile app or public repo.
- [ ] The key is sent only in the `X-Api-Key` header, never in URLs or logs.
- [ ] Use a separate key per environment (staging and production) so you can revoke one without the other.
- [ ] Rotate at least every 90 days, and immediately after a suspected leak or staff change.
- [ ] Your client honours `Retry-After` and backs off on `429`.

---

## 8. Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| `401 API key required` | Header missing, misspelled, or sent as `Authorization: Bearer` | Send `X-Api-Key: cl_…` |
| `401 Invalid or inactive API key` | Typo, wrong environment's key, or key revoked | Check the key against your secrets store. If it was revoked, create a new one |
| `404` on every path | Path is missing the doubled `v1` | Use `{BASE}/v1/projects`, i.e. `/api/v1/v1/projects` |
| `429` well under 60 req/min | Daily ceiling of 1,000 reached, or several services sharing one key | Spread load over the day, cache responses, or request a higher tier |
| `400` when creating a key | Invalid `contactEmail` or `organizationName` shorter than 2 characters | Fix the request body |

Still stuck? See [TROUBLESHOOTING.md](TROUBLESHOOTING.md) or open a GitHub issue. Never include your key in an issue.
