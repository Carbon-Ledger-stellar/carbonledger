/**
 * Tests for lib/post-login-redirect.ts — issue #1763
 *
 * Covers:
 *  - isSafeRedirectPath: safe/unsafe classification
 *  - storeRedirectDestination / popRedirectDestination round-trip
 *  - captureRedirectParam: reads from URLSearchParams, stores, returns
 *  - Security: open-redirect inputs are silently rejected
 *  - Fallback to /dashboard when nothing stored
 */

import {
  isSafeRedirectPath,
  storeRedirectDestination,
  popRedirectDestination,
  captureRedirectParam,
} from "../lib/post-login-redirect";

// jsdom provides sessionStorage via globalThis — reset between tests
beforeEach(() => {
  sessionStorage.clear();
});

// ─── isSafeRedirectPath ───────────────────────────────────────────────────────

describe("isSafeRedirectPath", () => {
  it("accepts ordinary same-origin paths", () => {
    expect(isSafeRedirectPath("/dashboard")).toBe(true);
    expect(isSafeRedirectPath("/projects/proj-001")).toBe(true);
    expect(isSafeRedirectPath("/retire/ret-123")).toBe(true);
    expect(isSafeRedirectPath("/audit/explorer?search=foo")).toBe(true);
  });

  it("rejects empty / non-string inputs", () => {
    expect(isSafeRedirectPath("")).toBe(false);
    expect(isSafeRedirectPath(null as unknown as string)).toBe(false);
    expect(isSafeRedirectPath(undefined as unknown as string)).toBe(false);
  });

  it("rejects paths that do not start with /", () => {
    expect(isSafeRedirectPath("dashboard")).toBe(false);
    expect(isSafeRedirectPath("https://evil.com")).toBe(false);
    expect(isSafeRedirectPath("javascript:alert(1)")).toBe(false);
  });

  it("rejects protocol-relative URLs (//)", () => {
    expect(isSafeRedirectPath("//evil.com/steal")).toBe(false);
    expect(isSafeRedirectPath("//evil.com")).toBe(false);
  });

  it("rejects absolute URLs smuggled as a path", () => {
    expect(isSafeRedirectPath("/redirect?url=https://evil.com")).toBe(false);
    expect(isSafeRedirectPath("https://app.carbonledger.com/dashboard")).toBe(false);
  });

  it("rejects paths containing a null byte", () => {
    expect(isSafeRedirectPath("/dash\0board")).toBe(false);
  });
});

// ─── store / pop round-trip ───────────────────────────────────────────────────

describe("storeRedirectDestination / popRedirectDestination", () => {
  it("stores and pops a safe path", () => {
    storeRedirectDestination("/projects/proj-123");
    expect(popRedirectDestination()).toBe("/projects/proj-123");
  });

  it("pops only once — subsequent pop returns fallback", () => {
    storeRedirectDestination("/projects/proj-123");
    popRedirectDestination();
    expect(popRedirectDestination()).toBe("/dashboard");
  });

  it("returns fallback /dashboard when nothing is stored", () => {
    expect(popRedirectDestination()).toBe("/dashboard");
  });

  it("silently ignores unsafe destinations", () => {
    storeRedirectDestination("//evil.com/steal");
    expect(popRedirectDestination()).toBe("/dashboard");
  });

  it("silently ignores a path without leading slash", () => {
    storeRedirectDestination("evil.com");
    expect(popRedirectDestination()).toBe("/dashboard");
  });
});

// ─── captureRedirectParam ─────────────────────────────────────────────────────

describe("captureRedirectParam", () => {
  it("reads and stores an encoded safe path from URLSearchParams", () => {
    const params = new URLSearchParams(`redirectTo=${encodeURIComponent("/projects/proj-001")}`);
    const result = captureRedirectParam(params);
    expect(result).toBe("/projects/proj-001");
    expect(popRedirectDestination()).toBe("/projects/proj-001");
  });

  it("returns null and stores nothing when redirectTo is absent", () => {
    const params = new URLSearchParams("");
    expect(captureRedirectParam(params)).toBeNull();
    expect(popRedirectDestination()).toBe("/dashboard");
  });

  it("rejects an external URL encoded as the param value", () => {
    const params = new URLSearchParams(`redirectTo=${encodeURIComponent("https://evil.com/steal")}`);
    expect(captureRedirectParam(params)).toBeNull();
    expect(popRedirectDestination()).toBe("/dashboard");
  });

  it("rejects a protocol-relative URL in the param value", () => {
    const params = new URLSearchParams(`redirectTo=${encodeURIComponent("//evil.com")}`);
    expect(captureRedirectParam(params)).toBeNull();
    expect(popRedirectDestination()).toBe("/dashboard");
  });
});
