# Realtime API (WebSocket and Server-Sent Events)

CarbonLedger has three realtime push channels:

| Channel | Transport | Served by | Status |
|---------|-----------|-----------|--------|
| [GraphQL subscriptions](#live-prices-priceupdated) | WebSocket, `graphql-ws` protocol | Backend (`/api/v1/graphql`) | **Implemented**, including the live price subscription. Price events have a [known limitation](#live-prices-priceupdated). |
| [`/ws` gateway](#1-websocket-gateway-ws) | WebSocket, JSON messages | Backend (planned) | **Client only.** The frontend client is implemented, but the backend doesn't run a WebSocket gateway yet. |
| [`/events` stream](#2-indexer-event-stream-get-events) | Server-Sent Events (SSE) | Indexer (`indexer/src/api/routes.ts`) | **Transport implemented.** Nothing in the indexer publishes events to it yet. |

> **Looking for the price ticker?** Use the [`priceUpdated` subscription](#live-prices-priceupdated). There is no `/prices` namespace.

---

## Live prices (`priceUpdated`)

Live prices are a GraphQL subscription, not a separate namespace: **there is no `/prices` WebSocket namespace.** Subscribe to `priceUpdated` on the GraphQL endpoint instead. The same connection also serves `creditRetired` and `orderFilled`; see [GraphQL API: Subscriptions](GRAPHQL_API.md#subscriptions) for those.

> **Known limitation: don't rely on this stream for prices yet.** You can connect, authenticate and subscribe, but price events don't currently arrive with usable data:
>
> - The backend reads contract events from `${STELLAR_HORIZON_URL}/events` (`backend/src/webhook/horizon.listener.ts`). The public testnet Horizon server returns `404` for that path, so no price events are received from it.
> - The oracle contract emits `price_upd` as a positional tuple, `(methodology, vintage_year, price_usdc)`, but the backend expects named fields. Without decoding, `methodology`, `vintageYear` and `priceUsdc` are `null`, and a subscription that filters on `methodology` or `vintageYear` never matches.
> - Only `update_credit_price` triggers the event. Timelocked updates emit `price_exe` or `p_exec`, which the backend ignores.
>
> Until this is fixed, poll the REST API for listing prices (see [API.md](API.md)).

### Endpoint

| Setting | Value |
|---------|-------|
| URL | `wss://api.carbonledger.com/api/v1/graphql` (local: `ws://localhost:3001/api/v1/graphql`) |
| Subprotocol | `graphql-transport-ws`, as implemented by the [`graphql-ws`](https://github.com/enisdenjo/graphql-ws) library. socket.io and the older `subscriptions-transport-ws` clients don't work. |
| Message format | JSON text frames |

### Messages

| Direction | Message | Purpose |
|-----------|---------|---------|
| Client → server | `{ "type": "connection_init", "payload": { "authorization": "Bearer <access_token>" } }` | Handshake. Must arrive within 3 s of the socket opening. |
| Server → client | `{ "type": "connection_ack" }` | Handshake accepted |
| Client → server | `{ "id": "1", "type": "subscribe", "payload": { "query": "…", "variables": {} } }` | Start a subscription |
| Server → client | `{ "id": "1", "type": "next", "payload": { "data": { "priceUpdated": { … } } } }` | One price event |
| Server → client | `{ "id": "1", "type": "error", "payload": [ … ] }` | Subscription rejected, for example because the token is invalid |
| Either | `{ "id": "1", "type": "complete" }` | Subscription ended |

A client library such as `graphql-ws` handles these messages for you.

### Event payload

Optional arguments: `methodology` (string) and `vintageYear` (integer). If you pass both, an event must match both.

| Field | Type | Description |
|-------|------|-------------|
| `methodology` | string, nullable | Methodology the price applies to, e.g. `"VCS"` |
| `vintageYear` | integer, nullable | [Vintage year](GLOSSARY.md#vintage-vintage-year) |
| `priceUsdc` | string, nullable | Price per credit, passed through from the contract event without conversion. The contract stores prices in stroops (1 USDC = 10,000,000), so `"125000000"` is 12.50 USDC. |
| `txHash` | string | Transaction hash of the price update |
| `ledger` | integer, nullable | Ledger the event was emitted in |
| `contractId` | string, nullable | Oracle contract ID |
| `updatedAt` | string | ISO-8601 time at which the backend processed the event |

```json
{
  "data": {
    "priceUpdated": {
      "methodology": "VCS",
      "vintageYear": 2024,
      "priceUsdc": "125000000",
      "txHash": "a3f1…9c2e",
      "ledger": 51234987,
      "contractId": "CORACLE…",
      "updatedAt": "2026-12-19T14:03:11.000Z"
    }
  }
}
```

### Authentication handshake

1. Get an access token from the REST login flow (see [API Integration Guide](API_INTEGRATION_GUIDE.md)).
2. Open the socket and send the token in the `connection_init` payload as `authorization: "Bearer <access_token>"`. An HTTP `Authorization` header on the upgrade request is ignored.
3. The server checks that a bearer token is present, then replies with `connection_ack`.
4. The token itself is verified when you subscribe, so an expired or revoked token passes step 3 and then fails with an `error` message.

| Failure | Result |
|---------|--------|
| No bearer token in `connection_init` | Socket closed with `4403 Forbidden` |
| No `connection_init` within 3 s | Socket closed with `4408` |
| Subscribing before `connection_ack` | Socket closed with `4401 Unauthorized` |
| Invalid, expired or revoked token, or unknown user | `error` message for that subscription. The socket stays open. |

Example, using `graphql-ws` in a browser or Node.js 22+:

```ts
import { createClient } from "graphql-ws";

export function watchPrices(
  url: string,
  getAccessToken: () => Promise<string>, // must return a currently valid token
  onPrice: (price: unknown) => void,
) {
  const client = createClient({
    url,
    // Runs on every connect and reconnect, so each one uses a fresh token.
    connectionParams: async () => ({
      authorization: `Bearer ${await getAccessToken()}`,
    }),
    retryAttempts: Infinity, // the library default is 5
    // By default only close events are retried. Some runtimes (Node.js, for
    // example) report a dropped connection as an error event instead.
    shouldRetry: () => true,
    on: {
      // Events missed while offline are not replayed: refetch prices here.
      connected: () => console.log("connected"),
    },
  });

  let stopped = false;
  const subscribe = () => {
    if (stopped) return;
    client.subscribe(
      {
        query: `subscription ($methodology: String) {
          priceUpdated(methodology: $methodology) {
            methodology vintageYear priceUsdc txHash updatedAt
          }
        }`,
        variables: { methodology: "VCS" },
      },
      {
        next: ({ data }) => onPrice(data?.priceUpdated),
        error: (err) => console.error("subscription failed", err),
        // The server completes the stream once the token has expired.
        complete: () => setTimeout(subscribe, 0),
      },
    );
  };
  subscribe();

  return () => {
    stopped = true;
    void client.dispose();
  };
}
```

### Heartbeat and reconnection

**Heartbeat:** the server sends a WebSocket ping frame every 12 s and terminates the connection if no pong arrives within the next 12 s. Browsers and the Node.js WebSocket client answer automatically. The client doesn't check the server by default. To detect a server that has silently gone away, set the `keepAlive` option in `graphql-ws` and close the socket if no pong arrives.

**Reconnection:** this is the client's job. `graphql-ws` retries dropped connections with exponential backoff (1 s, 2 s, 4 s, … plus 0.3–3 s of random delay), 5 times by default, and restarts active subscriptions after reconnecting. Set `shouldRetry: () => true` as in the example, or some dropped connections won't be retried. Fatal close codes such as `4400` and `4401` are never retried. With these settings, a failing `getAccessToken` is also retried indefinitely, so call the returned stop function when the user's session ends.

**Token expiry:** access tokens last at most 15 minutes. After expiry, the server completes the subscription when the next price event is published, without delivering that event. Subscribe again with a fresh token, as the example does.

**Missed events:** there is no replay. Refetch current prices after every reconnect. With more than one backend replica, you only receive events processed by the replica you're connected to.

---

## 1. WebSocket gateway (`/ws`)

This section is the **contract the frontend expects**. It's defined by [`frontend/lib/realtime/websocket.ts`](../frontend/lib/realtime/websocket.ts) and [`frontend/lib/realtime/events.ts`](../frontend/lib/realtime/events.ts). A backend gateway must implement exactly this protocol for the existing UI to work. Until one exists, the UI falls back to polling (see [Fallback to polling](#15-reconnection-and-heartbeat)).

### 1.1 Endpoint

| Setting | Value |
|---------|-------|
| Path | `/ws` (plain WebSocket, **not** socket.io, and no namespaces) |
| Message format | UTF-8 JSON text frames. Binary frames are ignored. |
| URL resolution | `NEXT_PUBLIC_WS_URL` if set. Otherwise derived from `NEXT_PUBLIC_API_URL`: `http(s)` becomes `ws(s)`, any trailing `/api` or `/api/vN` is removed, and `/ws` is appended. |

URL derivation examples (`deriveWebSocketUrl` in `websocket.ts`):

| `NEXT_PUBLIC_API_URL` | Derived WebSocket URL |
|-----------------------|-----------------------|
| `https://api.carbonledger.io/api/v1` | `wss://api.carbonledger.io/ws` |
| `http://localhost:3001/api` | `ws://localhost:3001/ws` |
| `http://localhost:3001` | `ws://localhost:3001/ws` |

### 1.2 Connection and subscription

There's no handshake beyond the WebSocket upgrade. Immediately after the socket opens, the client sends one subscribe message:

```json
{ "type": "subscribe", "channels": ["pause-events"] }
```

If the subscribed channels change while connected, for example when a wallet connects, the client sends a new `subscribe` message with the **full** list. The server should treat each `subscribe` as replacing the previous set. After a reconnect, the client re-sends its current list automatically.

| Channel | Subscribed by | Events delivered |
|---------|---------------|------------------|
| `pause-events` | `usePauseWebSocket` (marketplace, buy and retire pages) | `CONTRACT_PAUSED`, `CONTRACT_UNPAUSED` |
| `user:<stellar-public-key>` | `RealtimeNotificationProvider`, once a wallet is connected | `CREDITS_RETIRED_CONFIRMED` for that account's transactions |

### 1.3 Server messages

The server sends JSON in an envelope:

```ts
interface ServerMessage {
  event?: { type: string; payload: object }; // absent = subscription acknowledgement
  error?: string;
}
```

The client also accepts a bare event object (`{ "type": ..., "payload": ... }`) without the envelope. A message with `error` and no `event` is ignored.

#### `CREDITS_RETIRED_CONFIRMED`

Sent on `user:<publicKey>` when a retirement transaction by that account is confirmed on-chain.

| Field | Type | Description |
|-------|------|-------------|
| `txHash` | string | On-chain transaction hash |
| `amount` | number | Credits retired, in tCO₂e |
| `beneficiary` | string | [Retirement beneficiary](GLOSSARY.md#retirement-beneficiary) name |
| `retiredAt` | string | ISO-8601 timestamp |

```json
{
  "event": {
    "type": "CREDITS_RETIRED_CONFIRMED",
    "payload": {
      "txHash": "a1b2c3…",
      "amount": 25,
      "beneficiary": "Acme Corp",
      "retiredAt": "2026-12-18T10:15:00.000Z"
    }
  }
}
```

#### `CONTRACT_PAUSED`

Sent on `pause-events` when an admin pauses a contract.

| Field | Type | Description |
|-------|------|-------------|
| `contract` | `"credit"` \| `"marketplace"` | Which contract was paused |
| `pausedBy` | string | Admin's Stellar public key |
| `reason` | string, optional | Human-readable reason. May be absent for emergency pauses. |
| `pausedUntil` | number, optional | Auto-expiry as Unix time in **milliseconds**. Absent means indefinite. |
| `occurredAt` | string | ISO-8601 timestamp |
| `txHash` | string | Pause transaction hash |

#### `CONTRACT_UNPAUSED`

Sent on `pause-events` when a contract is resumed.

| Field | Type | Description |
|-------|------|-------------|
| `contract` | `"credit"` \| `"marketplace"` | Which contract was resumed |
| `unpausedBy` | string | Admin's Stellar public key |
| `occurredAt` | string | ISO-8601 timestamp |
| `txHash` | string | Unpause transaction hash |

### 1.4 Authentication

**There is none on `/ws` today.** The client sends no token, cookie, or query parameter, and there's no auth message in the protocol. This matters for the `user:<publicKey>` channel: as specified, anyone who knows a public key could subscribe to that account's retirement notifications. The data is also public on-chain, but a gateway implementation should still authenticate before serving `user:` channels.

The recommended approach when the gateway is built is to reuse the existing JWT from the REST API's Stellar challenge-response login (see [API Integration Guide](API_INTEGRATION_GUIDE.md)). The gateway should accept the token during the upgrade request and allow `user:<publicKey>` subscriptions only where `publicKey` matches the token's subject. When that's implemented, document the exact mechanism here and update `websocket.ts` to send the token.

### 1.5 Reconnection and heartbeat

**Reconnection** (client side, implemented in `RealtimeWebSocketClient`):

- Exponential backoff: 1 s, 2 s, 4 s, … capped at 30 s, with ±40% random jitter so clients don't reconnect in lockstep after an outage.
- The attempt counter resets after a successful connection.
- `close()` cancels pending reconnects. A socket closed by the caller is never reopened.
- Connection status moves through `idle`, `connecting`, `connected`, `reconnecting` and `disconnected`.

**Fallback to polling:** `usePauseWebSocket` caps reconnect attempts (default 5, `fallbackAfterAttempts`). After that, or immediately if no WebSocket URL can be resolved, it relies only on the pause state from REST polling. `RealtimeNotificationProvider` retries indefinitely.

**Heartbeat:** the protocol has no application-level ping/pong message. Dead connections are detected only when the socket closes. A gateway should send WebSocket protocol-level ping frames (browsers answer them automatically) every 30 s or so, so load balancers don't drop idle connections.

### 1.6 Client example

```ts
import { RealtimeWebSocketClient, deriveWebSocketUrl } from "@/lib/realtime/websocket";

const url =
  process.env.NEXT_PUBLIC_WS_URL ?? deriveWebSocketUrl(process.env.NEXT_PUBLIC_API_URL);

if (url) {
  const client = new RealtimeWebSocketClient({
    url,
    channels: ["pause-events", `user:${publicKey}`],
    onEvent: (event) => {
      if (event.type === "CONTRACT_PAUSED") {
        // update UI
      }
    },
    onStatusChange: (status) => console.log("ws:", status),
  });
  client.connect();
  // later: client.close();
}
```

---

## 2. Indexer event stream (`GET /events`)

The indexer serves a Server-Sent Events stream at `GET /events` (default port `4000`). It's implemented in [`indexer/src/api/routes.ts`](../indexer/src/api/routes.ts).

> **Status:** the transport works, but nothing calls `publishEvent()` yet, so a connected client currently receives only heartbeats and lifecycle events. Event types and payloads will be defined by whatever calls `publishEvent(type, data)`. Document them here when that happens.

### 2.1 Connecting

```ts
const es = new EventSource("http://localhost:4000/events");
es.addEventListener("buffer-overflow", () => refetchEverything());
es.addEventListener("server-shutdown", () => {
  /* the browser reconnects automatically */
});
```

| Response | Meaning |
|----------|---------|
| `200` with `Content-Type: text/event-stream` | Connected. The `X-SSE-Buffer-Size` header gives the number of buffered events. |
| `503` | `SSE_MAX_CLIENTS` connections already open (default 500). Retry later. |
| `429` | Rejected by the indexer's tiered rate limiter or IP blocklist, which apply to every route. Honour the `Retry-After` header. |

There's no authentication on `/events` beyond the rate limiting and blocklist.

### 2.2 Frames

| Frame | When |
|-------|------|
| `: connected` (comment) | Right after connecting |
| `: heartbeat` (comment) | Every `SSE_HEARTBEAT_MS` ms (default 15 000) |
| `id: <n>` / `event: <type>` / `data: <json>` | Each published event. IDs are integers that increase by one. |
| `event: buffer-overflow` | On reconnect, if the client's `Last-Event-ID` is older than the buffer. Data: `{ message, lastId }`. Do a full refresh. |
| `event: server-shutdown` | The indexer is shutting down. The stream then closes. |

### 2.3 Reconnection and replay

Browsers reconnect `EventSource` automatically and send a `Last-Event-ID` header. The indexer keeps the last `SSE_BUFFER_SIZE` events in memory (default 200) and replays every event with a higher ID. If the gap is larger than the buffer, it sends `buffer-overflow` instead. The buffer is in-memory only and is lost when the indexer restarts.

### 2.4 Configuration

| Env var | Default | Purpose |
|---------|---------|---------|
| `SSE_HEARTBEAT_MS` | `15000` | Heartbeat interval |
| `SSE_BUFFER_SIZE` | `200` | Events kept for replay |
| `SSE_MAX_CLIENTS` | `500` | Concurrent connection limit |
| `PORT` | `4000` | Indexer HTTP port |

---

## Related documentation

- [GraphQL API](GRAPHQL_API.md#subscriptions): all GraphQL subscriptions
- [API.md](API.md): REST API (OpenAPI)
- [Pause API Reference](pause-api-reference.md)
- [Backend API Reference](../backend/docs/API_REFERENCE.md)
