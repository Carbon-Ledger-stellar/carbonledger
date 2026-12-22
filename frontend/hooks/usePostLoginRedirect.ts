"use client";

/**
 * usePostLoginRedirect — issue #1763
 *
 * Two responsibilities:
 *  1. On mount, reads `?redirectTo=…` from the current URL and stores it in
 *     sessionStorage so it survives the wallet-connect flow (which may involve
 *     multiple re-renders or a focus change to the Freighter extension).
 *
 *  2. Watches `isConnected`.  When the wallet transitions to connected, it
 *     pops the stored destination and navigates there.  Falls back to
 *     `/dashboard` when nothing is stored.
 */

import { useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  captureRedirectParam,
  popRedirectDestination,
} from "../lib/post-login-redirect";

interface Options {
  /** Whether the wallet is currently connected. */
  isConnected: boolean;
  /**
   * Pass false to skip the automatic redirect (e.g. the page already has its
   * own post-connect logic).  Defaults to true.
   */
  autoRedirect?: boolean;
}

export function usePostLoginRedirect({
  isConnected,
  autoRedirect = true,
}: Options): void {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Capture the `redirectTo` param exactly once on mount.
  const capturedRef = useRef(false);
  useEffect(() => {
    if (capturedRef.current) return;
    capturedRef.current = true;
    captureRedirectParam(searchParams);
  }, [searchParams]);

  // Track whether the wallet was already connected on mount so we only
  // redirect on a *transition* to connected, not on a hot reload.
  const wasConnectedRef = useRef(isConnected);

  useEffect(() => {
    if (!autoRedirect) return;
    // Only act when the wallet newly becomes connected.
    if (isConnected && !wasConnectedRef.current) {
      const destination = popRedirectDestination();
      router.replace(destination);
    }
    wasConnectedRef.current = isConnected;
  }, [isConnected, autoRedirect, router]);
}
