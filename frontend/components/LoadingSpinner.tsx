"use client";

/**
 * LoadingSpinner — accessible loading indicator (#1739).
 *
 * While `loading` is true the spinner exposes role="status" with an
 * aria-label so screen readers announce that work is in progress. Once
 * loading completes the spinner itself leaves the accessibility tree and a
 * polite live region announces completion instead.
 */
export interface LoadingSpinnerProps {
  loading?: boolean;
  label?: string;
  completionMessage?: string;
  size?: string;
  className?: string;
}

export default function LoadingSpinner({
  loading = true,
  label = "Loading...",
  completionMessage = "Loading complete",
  size = "1em",
  className,
}: LoadingSpinnerProps) {
  if (!loading) {
    return (
      <span role="status" aria-live="polite" className="sr-only">
        {completionMessage}
      </span>
    );
  }
  return (
    <span role="status" aria-label={label} className={className} style={{ display: "inline-flex" }}>
      <style>{`@keyframes loading-spinner-spin { to { transform: rotate(360deg); } }
        @media (prefers-reduced-motion: reduce) { .loading-spinner-ring { animation: none !important; } }`}</style>
      <span
        aria-hidden="true"
        className="loading-spinner-ring"
        style={{
          display: "inline-block",
          width: size,
          height: size,
          borderRadius: "50%",
          border: "2px solid currentColor",
          borderTopColor: "transparent",
          animation: "loading-spinner-spin 0.6s linear infinite",
          flexShrink: 0,
        }}
      />
      <span className="sr-only">{label}</span>
    </span>
  );
}
