/**
 * smoke-production.test.ts
 *
 * Critical-path post-deploy smoke tests for production deployments (#1809).
 * Covers: health endpoints, authentication/login flow, marketplace load,
 * projects listing, and optional frontend reachability.
 */

import axios from 'axios';

const API_URL = process.env.SMOKE_API_URL ?? 'http://localhost:3001/api/v1';
const RAW_URL = process.env.SMOKE_API_RAW_URL ?? 'http://localhost:3001';
const FRONTEND_URL = process.env.SMOKE_FRONTEND_URL ?? '';
const TIMEOUT_MS = 10_000;

const http = axios.create({
  baseURL: API_URL,
  timeout: TIMEOUT_MS,
  validateStatus: () => true,
});

const raw = axios.create({
  baseURL: RAW_URL,
  timeout: TIMEOUT_MS,
  validateStatus: () => true,
});

describe('Production Critical-Path Smoke Tests (#1809)', () => {
  it('1. GET /health returns 200 ok', async () => {
    const res = await raw.get('/health');
    expect(res.status).toBe(200);
    expect(res.data).toHaveProperty('status', 'ok');
  });

  it('2. GET /health/ready reports database health', async () => {
    const res = await raw.get('/health/ready');
    expect([200, 503]).toContain(res.status);
    expect(res.data).toHaveProperty('checks.db');
  });

  it('3. GET /auth/challenge responds cleanly for wallet login', async () => {
    const res = await http.get('/auth/challenge', {
      params: { publicKey: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF' },
    });
    expect([200, 400]).toContain(res.status);
    expect(res.status).toBeLessThan(500);
  });

  it('4. POST /auth/wallet-login rejects invalid login cleanly (no 5xx)', async () => {
    const res = await http.post('/auth/wallet-login', {
      publicKey: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
      signature: '00',
      nonce: 'smoke-test-nonce',
    });
    expect([400, 401, 403, 429]).toContain(res.status);
    expect(res.status).toBeLessThan(500);
  });

  it('5. GET /marketplace/listings loads marketplace listings', async () => {
    const res = await http.get('/marketplace/listings');
    expect(res.status).toBe(200);
    const items = Array.isArray(res.data)
      ? res.data
      : res.data.listings ?? res.data.data ?? [];
    expect(Array.isArray(items)).toBe(true);
  });

  it('6. GET /projects loads registered projects', async () => {
    const res = await http.get('/projects');
    expect(res.status).toBe(200);
    const items = Array.isArray(res.data)
      ? res.data
      : res.data.projects ?? res.data.data ?? [];
    expect(Array.isArray(items)).toBe(true);
  });

  it('7. Frontend home and marketplace load when SMOKE_FRONTEND_URL is set', async () => {
    if (!FRONTEND_URL) {
      return;
    }
    const home = await axios.get(FRONTEND_URL, { timeout: TIMEOUT_MS, validateStatus: () => true });
    expect(home.status).toBe(200);

    const market = await axios.get(`${FRONTEND_URL.replace(/\/$/, '')}/marketplace`, {
      timeout: TIMEOUT_MS,
      validateStatus: () => true,
    });
    expect(market.status).toBe(200);
  });
});
