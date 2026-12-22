/**
 * frontend-rolling-deploy.k6.js — zero-downtime check for frontend rollouts
 * (#1788).
 *
 * Sends steady traffic to the frontend Service while a rolling deploy is in
 * progress and fails if ANY request returns a gateway error (502/503/504) or
 * fails to connect. With the readinessProbe on `/` and maxUnavailable: 0, no
 * request should ever be routed to a pod that is still starting.
 *
 * Usage (run in one terminal, trigger the rollout in another):
 *
 *   k6 run -e BASE_URL=https://app.carbonledger.com \
 *     load-tests/frontend-rolling-deploy.k6.js
 *
 *   kubectl -n carbonledger rollout restart deployment/frontend
 *   kubectl -n carbonledger rollout status deployment/frontend
 *
 * The default duration (3m) comfortably covers a 2-replica rollout; override
 * with -e DURATION=5m for slower clusters.
 */

import http from "k6/http";
import { check, sleep } from "k6";
import { Counter } from "k6/metrics";

const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";
const DURATION = __ENV.DURATION || "3m";

const gatewayErrors = new Counter("gateway_errors");

export const options = {
  scenarios: {
    steady_traffic: {
      executor: "constant-arrival-rate",
      rate: 20,
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: 20,
      maxVUs: 50,
    },
  },
  thresholds: {
    // Hard requirement: zero 502/503/504 responses during the rollout.
    gateway_errors: ["count==0"],
    // Every request must succeed (also catches connection resets).
    http_req_failed: ["rate==0"],
    http_req_duration: ["p(95)<2000"],
  },
};

const PATHS = ["/", "/api/health", "/marketplace"];

export default function () {
  const path = PATHS[Math.floor(Math.random() * PATHS.length)];
  const res = http.get(`${BASE_URL}${path}`, { tags: { path } });

  if (res.status === 502 || res.status === 503 || res.status === 504) {
    gatewayErrors.add(1, { path, status: String(res.status) });
  }

  check(res, {
    "status is 2xx/3xx": (r) => r.status >= 200 && r.status < 400,
  });

  sleep(0.1);
}
