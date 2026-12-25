# GraphQL API

CarbonLedger exposes GraphQL alongside REST at:

```text
https://api.carbonledger.com/api/v1/graphql
```

The NestJS Apollo endpoint uses a generated code-first schema. GraphQL Playground is available outside production; production schema exploration is performed through Apollo Studio Explorer using the endpoint above and an approved authentication token. Introspection is enabled for Studio Explorer.

## Queries

```graphql
query GetProject($projectId: String!) {
  getProject(projectId: $projectId) {
    projectId
    name
    methodology
    country
    status
    vintageYear
  }
}

query ListCredits($input: ListCreditsInput!) {
  listCredits(input: $input) {
    batchId
    projectId
    amount
    status
    serialStart
    serialEnd
    issuedAt
  }
}

query SearchMarketplace($input: SearchMarketplaceInput!) {
  searchMarketplace(input: $input) {
    listings {
      listingId
      projectId
      batchId
      amountAvailable
      pricePerCredit
      status
      projectName
    }
    total
    hasMore
    nextCursor
  }
}
```

`searchMarketplace` requires at least one search or filter value, matching the REST search service behavior. `listCredits` is public and scopes results to the supplied project ID.

## Example queries by use case

All examples below are copy-pasteable into GraphQL Playground or Apollo Studio Explorer. Replace placeholder variable values with real IDs from your environment.

### Projects

Fetch a single project by ID:

```graphql
query GetProject($projectId: String!) {
  getProject(projectId: $projectId) {
    projectId
    name
    methodology
    country
    status
    vintageYear
  }
}
```

```json
{ "projectId": "proj_123" }
```

List projects with optional filters:

```graphql
query ListProjects($input: ListProjectsInput!) {
  listProjects(input: $input) {
    projects {
      projectId
      name
      methodology
      country
      status
      vintageYear
    }
    total
    hasMore
    nextCursor
  }
}
```

```json
{
  "input": {
    "country": "BR",
    "methodology": "VCS",
    "status": "ACTIVE",
    "limit": 20
  }
}
```

### Retirements

List retirements filtered by holder and/or batch:

```graphql
query ListRetirements($input: ListRetirementsInput!) {
  listRetirements(input: $input) {
    retirements {
      retirementId
      batchId
      amount
      retiredBy
      txHash
      retiredAt
    }
    total
    hasMore
    nextCursor
  }
}
```

```json
{
  "input": {
    "retiredBy": "GABC...PUBLIC_KEY",
    "batchId": "batch_456",
    "limit": 20
  }
}
```

### Portfolio

Aggregate a corporation's holdings and retirements:

```graphql
query GetPortfolio($holder: String!) {
  getPortfolio(holder: $holder) {
    holder
    totalCreditsHeld
    totalCreditsRetired
    holdings {
      batchId
      projectId
      projectName
      amountHeld
    }
    retirements {
      retirementId
      batchId
      amount
      txHash
      retiredAt
    }
  }
}
```

```json
{ "holder": "GABC...PUBLIC_KEY" }
```

## Pagination

Every list and search query in the GraphQL API is paginated with **opaque cursors**. You ask for a page of `limit` items, the response hands you a cursor that points just past the last item, and you send that cursor back to get the next page. You keep going until the server says there are no more pages.

Cursors are opaque: never decode, build or change one. Pass back exactly what the server returned, with the same filters as the first request. A cursor is only meaningful for the query and filters that produced it.

### Arguments and page fields

| Query | Page-size / cursor arguments | Next-page cursor | More pages? | Total |
|-------|------------------------------|------------------|-------------|-------|
| `projects` | `limit: Int` (default 20), `cursor: String` | `nextCursor` | `hasMore` | `total` |
| `searchProjects` | `limit: Int` (default 20), `cursor: String` | `nextCursor` | `hasMore` | `total` |
| `searchMarketplace` | `input.limit` (default 20), `input.cursor` | `nextCursor` | `hasMore` | `total` |
| `retirements` *(auth required)* | `limit: Int` (default 20), `cursor: String` | `next_cursor` | `next_cursor != null` | `total_count` |
| `searchRetirements` *(auth required)* | `limit: Int` (default 20), `cursor: String` | `next_cursor` | `next_cursor != null` | `total_count` |
| `listCredits` | `input.limit` (default 20), `input.cursor` | — | — | — |

`listCredits` returns a bare list without a page wrapper, so it accepts `cursor` but gives no cursor back. To page through a project's batches, use the REST endpoint `GET /api/v1/credits` instead.

### Coming from Relay (`first` / `after` / `pageInfo`)

The CarbonLedger schema does **not** implement Relay connections. There are no `edges`, `node`, `first`, `after` or `pageInfo` fields, and a query that uses them fails validation. The concepts map one-to-one:

| Relay connection | CarbonLedger equivalent |
|------------------|-------------------------|
| `first: 20` | `limit: 20` |
| `after: $cursor` | `cursor: $cursor` |
| `pageInfo.endCursor` | `nextCursor` (`next_cursor` on retirement pages) |
| `pageInfo.hasNextPage` | `hasMore` (on retirement pages: `next_cursor` is not `null`) |
| `totalCount` | `total` (`total_count` on retirement pages) |

So a Relay-style loop like "read `pageInfo.endCursor`, pass it as `after`, stop when `hasNextPage` is false" becomes "read `nextCursor`, pass it as `cursor`, stop when `hasMore` is false".

### Example: paging through projects

The query takes the cursor as a nullable variable, so the same document works for the first page (`cursor: null`) and for every page after it.

```graphql
query ProjectsPage($limit: Int, $cursor: String, $country: String) {
  projects(limit: $limit, cursor: $cursor, country: $country) {
    projects {
      projectId
      name
      methodology
      country
      vintageYear
    }
    total
    hasMore
    nextCursor
  }
}
```

First page:

```json
{ "limit": 20, "cursor": null, "country": "BR" }
```

Response (truncated):

```json
{
  "data": {
    "projects": {
      "projects": [ { "projectId": "proj_001", "name": "Amazon Reforestation A" } ],
      "total": 57,
      "hasMore": true,
      "nextCursor": "eyJpZCI6InByb2pfMDIwIn0"
    }
  }
}
```

Next page: send the same query with the same filters, plus `nextCursor` from the previous response:

```json
{ "limit": 20, "cursor": "eyJpZCI6InByb2pfMDIwIn0", "country": "BR" }
```

On the last page `hasMore` is `false` and `nextCursor` is `null`. Stop there.

### JavaScript (fetch)

Works in Node 18+ and in browsers. `projects` is public, so it needs no token. For authenticated queries such as `retirements`, add an `Authorization: Bearer <token>` header.

```js
const GRAPHQL_URL = 'https://api.carbonledger.com/api/v1/graphql';

const QUERY = `
  query ProjectsPage($limit: Int, $cursor: String, $country: String) {
    projects(limit: $limit, cursor: $cursor, country: $country) {
      projects { projectId name methodology country vintageYear }
      hasMore
      nextCursor
    }
  }
`;

async function fetchAllProjects(filters = {}, pageSize = 50) {
  const all = [];
  let cursor = null;

  do {
    const res = await fetch(GRAPHQL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: QUERY,
        variables: { ...filters, limit: pageSize, cursor },
      }),
    });
    const { data, errors } = await res.json();
    if (errors?.length) throw new Error(errors.map((e) => e.message).join('; '));

    const page = data.projects;
    all.push(...page.projects);
    cursor = page.hasMore ? page.nextCursor : null;
  } while (cursor);

  return all;
}

fetchAllProjects({ country: 'BR' }).then((projects) =>
  console.log(`Fetched ${projects.length} projects`),
);
```

### Python (requests)

```python
import requests

GRAPHQL_URL = "https://api.carbonledger.com/api/v1/graphql"

QUERY = """
query ProjectsPage($limit: Int, $cursor: String, $country: String) {
  projects(limit: $limit, cursor: $cursor, country: $country) {
    projects { projectId name methodology country vintageYear }
    hasMore
    nextCursor
  }
}
"""


def fetch_all_projects(page_size=50, **filters):
    projects, cursor = [], None
    while True:
        resp = requests.post(
            GRAPHQL_URL,
            json={"query": QUERY, "variables": {**filters, "limit": page_size, "cursor": cursor}},
            timeout=30,
        )
        resp.raise_for_status()
        body = resp.json()
        if body.get("errors"):
            raise RuntimeError("; ".join(e["message"] for e in body["errors"]))

        page = body["data"]["projects"]
        projects.extend(page["projects"])
        if not page["hasMore"]:
            return projects
        cursor = page["nextCursor"]


if __name__ == "__main__":
    print(f"Fetched {len(fetch_all_projects(country='BR'))} projects")
```

### Paging `searchMarketplace`

`searchMarketplace` takes its filters and cursor inside `input`. Keep every filter the same between pages and change only `cursor`:

```json
{ "input": { "search": "solar", "limit": 10 } }
```

```json
{ "input": { "search": "solar", "limit": 10, "cursor": "eyJpZCI6ImxzdF8xMCJ9" } }
```

### Paging retirements

`retirements` and `searchRetirements` return `next_cursor` and `total_count` (snake_case) and have no `hasMore` field. Loop until `next_cursor` is `null`:

```graphql
query MyRetirements($cursor: String) {
  retirements(limit: 50, cursor: $cursor) {
    retirements { retirementId batchId amount retiredAt txHash }
    next_cursor
    total_count
  }
}
```

### Tips

- **Page size:** use 20 to 50 for interactive views and up to 100 for bulk export. Large pages make each request slower without making the whole export much faster.
- **Changing filters:** if the user changes a filter or sort, drop the cursor and start again from the first page.
- **Deduplicate on export:** records created while you page can shift what later pages contain. If you need an exact snapshot, dedupe by ID (`projectId`, `listingId`, `retirementId`).
- **REST parity:** the REST list endpoints use the same `limit`/`cursor`/`nextCursor`/`hasMore` contract. See [API.md: Pagination](API.md#pagination).

## Errors

GraphQL errors are returned in the standard `errors` array. Each entry includes a `message` and an `extensions.code` value that mirrors the REST error semantics. Representative responses:

Unauthenticated (missing or invalid bearer token):

```json
{
  "errors": [
    {
      "message": "Unauthorized",
      "extensions": { "code": "UNAUTHENTICATED" }
    }
  ],
  "data": null
}
```

Forbidden (authenticated but insufficient role):

```json
{
  "errors": [
    {
      "message": "Forbidden resource",
      "extensions": { "code": "FORBIDDEN" }
    }
  ],
  "data": null
}
```

Not found:

```json
{
  "errors": [
    {
      "message": "Project not found",
      "extensions": { "code": "NOT_FOUND" }
    }
  ],
  "data": { "getProject": null }
}
```

Bad user input (validation failure):

```json
{
  "errors": [
    {
      "message": "limit must not be greater than 100",
      "extensions": {
        "code": "BAD_USER_INPUT",
        "field": "input.limit"
      }
    }
  ],
  "data": null
}
```

## API collections (Postman / Insomnia)

A shared collection lives at `docs/api-collections/carbonledger-graphql.postman_collection.json` and can be imported into Postman or Insomnia. It must be kept in sync with this document and include:

- The example queries above for projects, retirements, portfolio, and marketplace search.
- The bearer authentication header (`Authorization: Bearer <token>`) configured at the collection level.
- Pagination examples using `limit` and `cursor`.
- Error-case requests that reproduce the `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, and `BAD_USER_INPUT` responses.

When changing the schema or these examples, update the collection in the same pull request and verify every example against the generated schema before committing.

## Mutations

The request must include the same bearer authentication used by REST. Resolver authorization matches REST roles:

- `mintCredits`: `admin`
- `retireCredits`: `corporation` or `admin`
- `purchaseCredits`: `corporation` or `admin`

```graphql
mutation MintCredits($input: MintCreditsInput!) {
  mintCredits(input: $input) {
    batchId
    projectId
    amount
    status
  }
}

mutation RetireCredits($input: RetireCreditsInput!) {
  retireCredits(input: $input) {
    retirementId
    batchId
    amount
    retiredBy
    txHash
  }
}

mutation PurchaseCredits($input: PurchaseCreditsInput!) {
  purchaseCredits(input: $input)
}
```

The authenticated public key is derived from the request context for mint actor, retirement holder, and purchase buyer values; clients cannot supply those identities through GraphQL input.

## Subscriptions

Three real-time subscriptions are served over WebSocket using the [`graphql-ws`](https://github.com/enisdenjo/graphql-ws) protocol on the same path as queries:

```text
wss://api.carbonledger.com/api/v1/graphql
```

| Subscription | Fires when | Source event | Filter arguments (all optional) |
|---|---|---|---|
| `priceUpdated` | The price oracle's `update_credit_price` is confirmed on-chain | `oracle.price_updated` | `methodology`, `vintageYear` |
| `creditRetired` | A retirement is recorded | `retirement.confirmed` | `projectId`, `batchId`, `retiredBy` |
| `orderFilled` | A marketplace listing is fully or partially filled | `credit.purchased` | `listingId`, `projectId`, `seller` |

Subscriptions fire for exactly the same occurrences as the matching [outbound webhooks](WEBHOOK_VERIFICATION_EXAMPLES.md): `WebhookService.dispatch` publishes each event to GraphQL subscribers and to webhook subscribers. An omitted (or `null`) filter argument matches every event; several arguments are combined with AND.

The machine-readable SDL, including every subscription type below, is generated from the resolvers into [`backend/docs/graphql/schema.graphql`](../backend/docs/graphql/schema.graphql) by `npm run export:graphql`. CI (`.github/workflows/openapi.yml`, job `graphql-schema-drift`) regenerates it on every PR and fails if the committed file is out of date.

### Authentication

Every subscription requires the same bearer access token as REST and GraphQL over HTTP.

- Send it in the `graphql-ws` `connectionParams` as `authorization: "Bearer <access_token>"`. Browsers cannot set headers on a WebSocket, so the `Authorization` header is not used.
- A connection without a bearer token is refused during the handshake: the server closes it with code `4403 Forbidden`.
- Each subscription then fully verifies the token: signature (current or in-overlap previous secret), issuer, `type: "access"`, expiry, the logout blacklist, and that the user exists and is not deleted. A failure returns a GraphQL error with message `Authentication required`, `Token expired`, `Token has been revoked`, `Invalid or expired token` or `User not found`, and no events are delivered.
- Any authenticated role may subscribe. The payloads contain only data that is already public on-chain.
- Access tokens last at most 15 minutes. Once the token used for a subscription has expired, the server **completes** that subscription when the next event arrives. Clients should refresh the token (`POST /api/v1/auth/refresh`) and reconnect with the new token. The example below does this automatically.

> **Multi-replica note:** events are fanned out through an in-process PubSub, so a subscriber only receives events that happened on the backend replica it is connected to. Before running more than one replica with subscriptions, swap the `GRAPHQL_PUB_SUB` provider (`backend/src/graphql/subscriptions/graphql-pubsub.module.ts`) for a Redis-backed `PubSubEngine`.

### `priceUpdated`

> **Known limitation:** price events don't currently arrive with usable data, and `priceUsdc` is passed through in the contract's units (stroops) rather than converted to a decimal such as the `"12.50"` shown below. See [Realtime API: Live prices](REALTIME_API.md#live-prices-priceupdated), which also covers the handshake, heartbeat and reconnection.

```graphql
type PriceUpdatedEvent {
  methodology: String      # e.g. "VCS"
  vintageYear: Int
  priceUsdc: String        # decimal string
  txHash: String!
  ledger: Int
  contractId: String
  updatedAt: DateTime!
}

subscription OnPriceUpdated($methodology: String, $vintageYear: Int) {
  priceUpdated(methodology: $methodology, vintageYear: $vintageYear) {
    methodology
    vintageYear
    priceUsdc
    txHash
    ledger
    updatedAt
  }
}
```

Variables:

```json
{ "methodology": "VCS", "vintageYear": 2024 }
```

Example payload:

```json
{
  "data": {
    "priceUpdated": {
      "methodology": "VCS",
      "vintageYear": 2024,
      "priceUsdc": "12.50",
      "txHash": "a3f1…9c2e",
      "ledger": 51234987,
      "updatedAt": "2026-12-19T14:03:11.000Z"
    }
  }
}
```

`methodology`, `vintageYear`, `priceUsdc`, `ledger` and `contractId` are nullable: they are decoded from the on-chain event and are `null` if the contract event omits them.

### `creditRetired`

```graphql
type CreditRetiredEvent {
  retirementId: String!
  batchId: String!
  projectId: String!
  amount: Float!
  retiredBy: String!       # Stellar public key of the retiring account
  beneficiary: String
  vintageYear: Int
  txHash: String!
  retiredAt: DateTime!
}

subscription OnCreditRetired($projectId: String, $batchId: String, $retiredBy: String) {
  creditRetired(projectId: $projectId, batchId: $batchId, retiredBy: $retiredBy) {
    retirementId
    batchId
    projectId
    amount
    retiredBy
    beneficiary
    txHash
    retiredAt
  }
}
```

Variables:

```json
{ "projectId": "proj_123" }
```

Example payload:

```json
{
  "data": {
    "creditRetired": {
      "retirementId": "ret_8842",
      "batchId": "batch_456",
      "projectId": "proj_123",
      "amount": 250,
      "retiredBy": "GABC…PUBLIC_KEY",
      "beneficiary": "Acme Corp FY2026 offset",
      "txHash": "5be0…71aa",
      "retiredAt": "2026-12-19T14:05:42.000Z"
    }
  }
}
```

### `orderFilled`

```graphql
type OrderFilledEvent {
  listingId: String!
  batchId: String!
  projectId: String!
  buyer: String!
  seller: String!
  amount: Int!             # credits bought in this fill
  amountRemaining: Int     # credits left on the listing
  listingStatus: String    # "PartiallyFilled" | "Sold"
  pricePerCredit: String!
  methodology: String
  vintageYear: Int
  txHash: String!
  filledAt: DateTime!
}

subscription OnOrderFilled($listingId: String, $projectId: String, $seller: String) {
  orderFilled(listingId: $listingId, projectId: $projectId, seller: $seller) {
    listingId
    buyer
    seller
    amount
    amountRemaining
    listingStatus
    pricePerCredit
    txHash
    filledAt
  }
}
```

Variables:

```json
{ "seller": "GSELLER…PUBLIC_KEY" }
```

Example payload:

```json
{
  "data": {
    "orderFilled": {
      "listingId": "lst_10",
      "buyer": "GBUYER…PUBLIC_KEY",
      "seller": "GSELLER…PUBLIC_KEY",
      "amount": 40,
      "amountRemaining": 60,
      "listingStatus": "PartiallyFilled",
      "pricePerCredit": "12.50",
      "txHash": "c91d…04be",
      "filledAt": "2026-12-19T14:07:03.000Z"
    }
  }
}
```

### JavaScript client example

Using [`graphql-ws`](https://www.npmjs.com/package/graphql-ws) (`npm install graphql-ws`). Works in browsers and in Node.js 22+ (older Node needs the `ws` package passed as `webSocketImpl`).

```ts
import { createClient } from 'graphql-ws';

// Return a currently valid access token, refreshing it if needed.
// POST /api/v1/auth/refresh uses the HTTP-only refresh cookie.
async function getAccessToken(): Promise<string> {
  const res = await fetch('https://api.carbonledger.com/api/v1/auth/refresh', {
    method: 'POST',
    credentials: 'include',
  });
  if (!res.ok) throw new Error('Session expired: sign in again');
  return (await res.json()).access_token;
}

const client = createClient({
  url: 'wss://api.carbonledger.com/api/v1/graphql',
  // Called on every (re)connect, so reconnects always use a fresh token.
  connectionParams: async () => ({ authorization: `Bearer ${await getAccessToken()}` }),
  retryAttempts: Infinity,
  shouldRetry: () => true,
});

function subscribeToRetirements(projectId: string, onEvent: (e: unknown) => void) {
  let stopped = false;
  let dispose = () => {};
  const subscribe = () => {
    if (stopped) return;
    dispose = client.subscribe(
      {
        query: `subscription ($projectId: String) {
          creditRetired(projectId: $projectId) { retirementId amount retiredBy txHash retiredAt }
        }`,
        variables: { projectId },
      },
      {
        next: ({ data }) => onEvent(data?.creditRetired),
        error: (err) => console.error('subscription error', err),
        // The server completes the stream when the access token expires;
        // subscribe again and the client reconnects with a fresh token.
        complete: () => setTimeout(subscribe, 0),
      },
    );
  };
  subscribe();
  return () => {
    stopped = true;
    dispose();
  };
}

const unsubscribe = subscribeToRetirements('proj_123', (retirement) => console.log(retirement));
// later: unsubscribe();
```

## Apollo Studio setup

1. Create or select the CarbonLedger graph in Apollo Studio.
2. Add the production GraphQL endpoint as the graph URL.
3. Configure the required bearer token header in Studio Explorer using an approved operator token.
4. Use the Schema and Explorer views to inspect the generated schema and run the examples above.
5. Keep Apollo Studio credentials and graph registry credentials in the deployment secret manager; never commit them.

## Performance acceptance

GraphQL delegates to the existing service layer, so database and blockchain behavior remains shared with REST. Record a production-like comparison before release using equivalent REST and GraphQL queries, including serialization time and p95 latency. The release meets the target only when GraphQL overhead is measured at **less than 5%** for the agreed query set; no unmeasured performance claim is made by this implementation.
