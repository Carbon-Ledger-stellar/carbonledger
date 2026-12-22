"use client";

import { useEffect, useState } from "react";
import { colors } from "../styles/design-system";
import StatusIcon from "./StatusIcon";

export type ToastType = "success" | "error" | "warning" | "info";

export interface ToastMessage {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  txHash?: string;
}

interface Props {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

const toastConfig: Record<ToastType, { bg: string; border: string; iconType: ToastType; titleColor: string; progressColor: string; live: "assertive" | "polite" }> = {
  success: { bg: colors.verified.bg,   border: colors.verified.border,   iconType: "success", titleColor: colors.verified.text, progressColor: "#16a34a", live: "polite" },
  error:   { bg: "#fee2e2",            border: "#fca5a5",                 iconType: "error",   titleColor: "#991b1b",            progressColor: "#dc2626", live: "assertive" },
  warning: { bg: colors.pending.bg,    border: colors.pending.border,     iconType: "warning", titleColor: colors.pending.text,  progressColor: "#d97706", live: "assertive" },
  info:    { bg: "#eff6ff",            border: "#93c5fd",                 iconType: "info",    titleColor: "#1d4ed8",            progressColor: "#2563eb", live: "polite" },
};

// WCAG 2.2.1: auto-dismiss must leave enough time to read the message.
const DISMISS_DELAY = 5000;
// Reduced-motion users get no animation and a longer reading window.
const REDUCED_MOTION_DISMISS_DELAY = 10000;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function ToastItem({ toast, onDismiss }: { toast: ToastMessage; onDismiss: (id: string) => void }) {
  const cfg = toastConfig[toast.type];
  const [reducedMotion, setReducedMotion] = useState(false);
  // progress goes from 100 → 0 over the dismiss delay
  const [progress, setProgress] = useState(100);

  useEffect(() => {
    setReducedMotion(prefersReducedMotion());
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    query.addEventListener?.("change", onChange);
    return () => query.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    // Errors persist until manually dismissed
    if (toast.type === "error") return;

    const delay = reducedMotion ? REDUCED_MOTION_DISMISS_DELAY : DISMISS_DELAY;

    if (reducedMotion) {
      // No animation: hold the full bar, then dismiss after the longer delay.
      setProgress(100);
      const timeout = setTimeout(() => onDismiss(toast.id), delay);
      return () => clearTimeout(timeout);
    }

    const start = performance.now();
    let raf: number;

    function tick(now: number) {
      const elapsed = now - start;
      const remaining = Math.max(0, 100 - (elapsed / delay) * 100);
      setProgress(remaining);
      if (elapsed < delay) {
        raf = requestAnimationFrame(tick);
      } else {
        onDismiss(toast.id);
      }
    }

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [toast.id, toast.type, onDismiss, reducedMotion]);

  return (
    <div
      role={toast.type === "error" || toast.type === "warning" ? "alert" : "status"}
      aria-live={cfg.live}
      aria-atomic="true"
      style={{
        background: cfg.bg,
        border: `1px solid ${cfg.border}`,
        borderRadius: "0.5rem",
        overflow: "hidden",
        boxShadow: "0 4px 12px rgb(0 0 0 / 0.1)",
        minWidth: "300px",
        maxWidth: "420px",
      }}
    >
      <div
        style={{
          padding: "0.875rem 1rem",
          display: "flex",
          gap: "0.75rem",
          alignItems: "flex-start",
        }}
      >
        <span aria-hidden="true" style={{ flexShrink: 0, display: "inline-flex" }}>
          <StatusIcon status={cfg.iconType} size={18} />
        </span>
        <div style={{ flex: 1 }}>
          <p style={{ fontWeight: 700, fontSize: "0.875rem", color: cfg.titleColor, margin: 0 }}>
            {toast.title}
          </p>
          {toast.message && (
            <p style={{ fontSize: "0.8rem", color: colors.neutral[600], margin: "0.2rem 0 0" }}>
              {toast.message}
            </p>
          )}
          {toast.txHash && (
            <a
              href={`https://stellar.expert/explorer/testnet/tx/${toast.txHash}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="View transaction on Stellar Explorer (opens in new tab)"
              style={{ fontSize: "0.75rem", color: colors.primary[600], fontFamily: "monospace" }}
            >
              View transaction →
            </a>
          )}
        </div>
        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          aria-label={`Dismiss notification: ${toast.title}`}
          style={{
            background: "none",
            border: `1px solid ${cfg.border}`,
            borderRadius: "0.25rem",
            cursor: "pointer",
            color: colors.neutral[600],
            fontSize: "0.75rem",
            fontWeight: 600,
            padding: "0.25rem 0.5rem",
            flexShrink: 0,
            whiteSpace: "nowrap",
          }}
        >
          Dismiss
        </button>
      </div>

      {/* Progress bar countdown — only for auto-dismissing toasts */}
      {toast.type !== "error" && (
        <div style={{ height: "3px", background: `${cfg.border}` }}>
          <div
            aria-hidden="true"
            style={{
              height: "100%",
              width: `${progress}%`,
              background: cfg.progressColor,
              transition: reducedMotion ? "none" : "width 100ms linear",
            }}
          />
        </div>
      )}
    </div>
  );
}

export default function Toast({ toasts, onDismiss }: Props) {
  return (
    <div
      aria-label="Notifications"
      style={{
        position: "fixed",
        top: "1.5rem",
        right: "1.5rem",
        display: "flex",
        flexDirection: "column",
        gap: "0.75rem",
        zIndex: 9999,
      }}
    >
      {toasts.map(t => (
        <ToastItem key={t.id} toast={t} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

// Hook for managing toasts
export function useToast() {
  const toastsInit: ToastMessage[] = [];
  const [toasts, setToasts] = useState(toastsInit);

  function addToast(toast: Omit<ToastMessage, "id">) {
    const id = Math.random().toString(36).slice(2);
    setToasts(prev => {
      const next = [...prev, { ...toast, id }];
      // Keep at most 3 toasts; drop the oldest when over the limit
      return next.length > 3 ? next.slice(next.length - 3) : next;
    });
  }

  function dismiss(id: string) {
    setToasts(prev => prev.filter(t => t.id !== id));
  }

  return { toasts, addToast, dismiss };
}
