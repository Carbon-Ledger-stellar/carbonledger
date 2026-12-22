"use client";

import { useEffect } from "react";

/**
 * Locks background body scroll while `locked` is true, including on iOS Safari
 * where `overflow: hidden` alone does not prevent touch scrolling.
 *
 * The body is pinned with `position: fixed` at its current scroll offset and
 * restored on unlock. The pinning happens synchronously inside the effect
 * (before paint) so no scroll-lock flash is visible.
 */
export function useScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked || typeof window === "undefined") return;

    const body = document.body;
    const scrollY = window.scrollY;
    const previous = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
    };

    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    body.style.overflow = "hidden";

    return () => {
      body.style.position = previous.position;
      body.style.top = previous.top;
      body.style.left = previous.left;
      body.style.right = previous.right;
      body.style.width = previous.width;
      body.style.overflow = previous.overflow;
      window.scrollTo(0, scrollY);
    };
  }, [locked]);
}
