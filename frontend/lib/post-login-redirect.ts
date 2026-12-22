/**
 * Post-login redirect — issue #1763
 *
 * When an email link carries a `redirectTo` query parameter, we store the
 * destination so the app can send the user there after they connect their
 * wallet, rather than landing on the home page.
 *
 * Security: only same-origin paths are accepted — the destination must start
 * with `/` and must NOT contain `//` (which could smuggle a protocol) or a
 * host component.  External URLs are silently dropped and the fallback
 * `/dashboard` is used instead.
 */

const STORAGE_KEY = "cl_post_login_redirect";
const FALLBACK = "/dashboard";

/**
 * Return true when `path` is a safe, same-origin relative path.
 *
 * Rules:
 *  - Must start with `/`
 *  - Must not start with `//` (protocol-relative URL)
 *  - Must not contain `://` (absolute URL smuggled as a path)
 *  - Must not contain a null byte
 */
export function isSafeRedirectPath(path: string): boolean {
  if (!path || typeof path !== "string") return false;
  if (!path.startsWith("/")) return false;
  if (path.startsWith("//")) return false;
  if (path.includes("://")) return false;
  if (path.includes("\0")) return false;
  return true;
}

/**
 * Persist `destination` in sessionStorage for use after the wallet-connect
 * flow completes.  Silently ignores unsafe destinations.
 */
export function storeRedirectDestination(destination: string): void {
  if (!isSafeRedirectPath(destination)) return;
  try {
    sessionStorage.setItem(STORAGE_KEY, destination);
  } catch {
    // sessionStorage unavailable (e.g. private browsing quota reached) — no-op
  }
}

/**
 * Pop and return the stored destination.  Returns `FALLBACK` when nothing is
 * stored or the stored value fails the safety check (e.g. tampered storage).
 */
export function popRedirectDestination(): string {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
    if (stored && isSafeRedirectPath(stored)) {
      return stored;
    }
  } catch {
    // sessionStorage unavailable — fall through to default
  }
  return FALLBACK;
}

/**
 * Read the `redirectTo` query param from the current URL (if present), store
 * it, and return it.  Call this on page load / in a `useEffect` on any page
 * that might be reached via an email link.
 *
 * Example URL:  /projects/proj-001?redirectTo=%2Fprojects%2Fproj-001
 */
export function captureRedirectParam(searchParams: URLSearchParams): string | null {
  const raw = searchParams.get("redirectTo");
  if (!raw) return null;
  const decoded = decodeURIComponent(raw);
  if (!isSafeRedirectPath(decoded)) return null;
  storeRedirectDestination(decoded);
  return decoded;
}
