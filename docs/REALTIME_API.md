# Realtime API (WebSocket and Server-Sent Events)

CarbonLedger has two realtime push channels:

| Channel | Transport | Served by | Status |
|---------|-----------|-----------|--------|
| [`/ws` gateway](#1-websocket-gateway-ws) | WebSocket, JSON messages | Backend (planned) | **Client only.** The frontend client is implemented, but the backend doesn't run a WebSocket gateway yet. |
| [`/events` stream](#2-indexer-event-stream-get-events) | Server-Sent Events (SSE) | Indexer (`indexer/src/api/routes.ts`) | **Transport implemented.** Nothing in the indexer publishes events to it yet. |

> **There is no `/prices` WebSocket namespace and no live price ticker.** Issue #1728 assumed one existed. There is no `@nestjs/websockets` or socket.io in the backend. Get prices from the REST API: see [API.md](API.md) and the [oracle price methodology](oracle-price-methodology.md). This document describes what the code actually does today, and will need updating when a gateway or price stream ships.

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

**There is none today.** The client sends no token, cookie, or query parameter, and there's no auth message in the protocol. This matters for the `user:<publicKey>` channel: as specified, anyone who knows a public key could subscribe to that account's retirement notifications. The data is also public on-chain, but a gateway implementation should still authenticate before serving `user:` channels.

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

- [API.md](API.md): REST API (OpenAPI)
- [Pause API Reference](pause-api-reference.md)
- [Backend API Reference](../backend/docs/API_REFERENCE.md)
