/**
 * GET /api/health — lightweight liveness endpoint for the frontend container
 * (#1788).
 *
 * Used by the Kubernetes livenessProbe. It deliberately does NOT call the
 * backend or render any page: liveness must only answer "is the Node.js
 * process alive and serving requests?" so that a backend outage never causes
 * the kubelet to restart healthy frontend pods.
 *
 * Readiness is checked separately against `/` (a full page render), so a pod
 * only joins the Service endpoints once Next.js can actually serve pages.
 */

import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(
    { status: "ok", uptime: process.uptime() },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
