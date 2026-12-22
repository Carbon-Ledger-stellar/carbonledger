"use client";

import { colors } from "../styles/design-system";

/**
 * Figma designs for the empty states (issue #1742):
 * https://www.figma.com/design/carbonledger/CarbonLedger-Empty-States
 */

/** Illustrations sourced from the existing asset library (public/images/project-types). */
export const EMPTY_STATE_ILLUSTRATIONS = {
  search: "/images/project-types/tree.svg",
  portfolio: "/images/project-types/turbine.svg",
  transactions: "/images/project-types/factory.svg",
  default: "/images/project-types/wave.svg",
} as const;

export type EmptyStateIllustration = keyof typeof EMPTY_STATE_ILLUSTRATIONS;

interface EmptyStateProps {
  title?: string;
  description?: string;
  /** Which library illustration to show. Defaults to the generic one. */
  illustration?: EmptyStateIllustration;
  /** Optional next step rendered as a link (e.g. "Browse the marketplace"). */
  actionLabel?: string;
  actionHref?: string;
}

/**
 * Generic placeholder shown wherever a list/collection has no items to
 * display (empty marketplace, empty project batches, empty search
 * results, etc).
 */
export function EmptyState({
  title = "No data available",
  description,
  illustration = "default",
  actionLabel,
  actionHref,
}: EmptyStateProps) {
  const illustrationSrc = EMPTY_STATE_ILLUSTRATIONS[illustration] ?? EMPTY_STATE_ILLUSTRATIONS.default;

  return (
    <div
      style={{
        textAlign: "center",
        padding: "3rem 2rem",
        background: colors.surfaceAlt,
        borderRadius: "1rem",
        border: `1px solid ${colors.neutral[200]}`,
      }}
    >
      <img
        src={illustrationSrc}
        alt=""
        aria-hidden="true"
        width={64}
        height={64}
        style={{ display: "block", margin: "0 auto 1rem" }}
      />
      <p style={{ color: colors.neutral[900], fontWeight: 700, fontSize: "1.125rem", margin: description ? "0 0 0.5rem" : 0 }}>
        {title}
      </p>
      {description && (
        <p style={{ color: colors.neutral[500], fontSize: "0.875rem", margin: 0 }}>{description}</p>
      )}
      {actionLabel && actionHref && (
        <a
          href={actionHref}
          style={{
            display: "inline-block",
            marginTop: "1.5rem",
            padding: "0.75rem 1.5rem",
            borderRadius: "0.5rem",
            background: colors.primary[600],
            color: "#fff",
            fontSize: "0.875rem",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          {actionLabel}
        </a>
      )}
    </div>
  );
}
