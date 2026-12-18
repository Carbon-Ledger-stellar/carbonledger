#!/usr/bin/env node
// Runnable version of docs/API_INTEGRATION_GUIDE.md (Node.js >= 18).
//
//   node integration.mjs                         # public endpoints only
//   STELLAR_SECRET_KEY=S... node integration.mjs # also log in + authed calls
//
// Environment:
//   CARBONLEDGER_URL    base URL, default http://localhost:3000
//   STELLAR_SECRET_KEY  optional; enables the authenticated steps
//                       (requires `npm install @stellar/stellar-sdk`)
//   PROJECT_ID, BATCH_ID, SERIAL  optional ids to look up

const BASE_URL = (process.env.CARBONLEDGER_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const API = `${BASE_URL}/api/v1`;

class CarbonLedgerError extends Error {
  constructor(status, body) {
    super(`[${status}] ${body?.error ?? ''}: ${JSON.stringify(body?.message ?? body)}`);
    this.status = status;
    this.body = body;
  }
}

async function api(method, path, { token, body, headers = {} } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  if (!res.ok) throw new CarbonLedgerError(res.status, parsed);
  return { data: parsed, res };
}

// 1. Authentication — challenge → sign → verify (guide §1)
async function login(secretKey) {
  const { Keypair } = await import('@stellar/stellar-sdk');
  const keypair = Keypair.fromSecret(secretKey);
  const publicKey = keypair.publicKey();

  const { data: challenge } = await api('GET', `/auth/challenge?publicKey=${publicKey}`);
  const signature = keypair.sign(Buffer.from(`carbonledger:${challenge.nonce}`, 'utf8')).toString('hex');
  const { data, res } = await api('POST', '/auth/verify', {
    body: { publicKey, signature, nonce: challenge.nonce },
  });
  const refreshCookie = (res.headers.getSetCookie?.() ?? [])
    .find((c) => c.startsWith('refresh_token='))
    ?.split(';')[0];
  return { accessToken: data.access_token, refreshCookie };
}

async function refresh(refreshCookie) {
  const { data } = await api('POST', '/auth/refresh', { headers: { Cookie: refreshCookie } });
  return data.access_token;
}

// 5.6 Browse marketplace listings (public)
const getListings = (filters = {}) => {
  const params = new URLSearchParams(
    Object.entries(filters).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]),
  );
  return api('GET', `/marketplace/listings?${params}`).then((r) => r.data);
};

// 5.1 Look up a project (public)
const getProject = (id) => api('GET', `/projects/${encodeURIComponent(id)}`).then((r) => r.data);

// 5.2 Check batch availability (public)
const getBatch = (id) => api('GET', `/credits/batch/${encodeURIComponent(id)}`).then((r) => r.data);

// 5.7 Verify a serial number (public)
const lookupSerial = (serial) =>
  api('GET', `/credits/lookup/${encodeURIComponent(serial)}`).then((r) => r.data);

async function step(name, fn) {
  try {
    const result = await fn();
    console.log(`✔ ${name}`);
    if (result !== undefined) console.log(JSON.stringify(result, null, 2).slice(0, 800));
    return result;
  } catch (err) {
    console.log(`✘ ${name}: ${err.message}`);
    return undefined;
  }
}

async function main() {
  console.log(`CarbonLedger API: ${API}\n`);

  const listings = await step('GET /marketplace/listings', () => getListings({ limit: 5 }));
  if (listings === undefined) {
    console.error('\nCannot reach the API — is the backend running and CARBONLEDGER_URL correct?');
    process.exit(1);
  }

  if (process.env.PROJECT_ID) await step('GET /projects/:id', () => getProject(process.env.PROJECT_ID));
  if (process.env.BATCH_ID) await step('GET /credits/batch/:id', () => getBatch(process.env.BATCH_ID));
  if (process.env.SERIAL) await step('GET /credits/lookup/:serial', () => lookupSerial(process.env.SERIAL));

  if (process.env.STELLAR_SECRET_KEY) {
    const session = await step('auth: challenge → verify', () => login(process.env.STELLAR_SECRET_KEY));
    if (session?.refreshCookie) await step('POST /auth/refresh', () => refresh(session.refreshCookie).then(() => 'ok'));
    if (session?.accessToken) {
      await step('GET /retirements (authenticated)', () =>
        api('GET', '/retirements?limit=5', { token: session.accessToken }).then((r) => r.data),
      );
    }
  } else {
    console.log('\n(set STELLAR_SECRET_KEY to run the authenticated steps)');
  }
}

main();
