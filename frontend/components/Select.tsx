"use client";

import { SelectHTMLAttributes, forwardRef } from "react";
import { colors, borderRadius, spacing, typography } from "../styles/design-system";

// ─── Types ────────────────────────────────────────────────────────────────────

export type SelectSize = "sm" | "md" | "lg";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  /** Size of the select. Defaults to `md`. */
  size?: SelectSize;
  /** Marks the field as invalid (error border). */
  invalid?: boolean;
  /** Stretch to fill its container. Defaults to `true`. */
  fullWidth?: boolean;
  /** Options to render. Ignored when `children` are provided. */
  options?: SelectOption[];
  /** Placeholder option rendered with an empty value. */
  placeholder?: string;
}

// ─── Style helpers ────────────────────────────────────────────────────────────

type SizeTokens = {
  paddingV: string;
  paddingH: string;
  fontSize: string;
  height: string;
};

const SIZE_TOKENS: Record<SelectSize, SizeTokens> = {
  sm: { paddingV: spacing[1], paddingH: spacing[3], fontSize: typography.fontSize.sm,   height: "2rem"   },
  md: { paddingV: spacing[2], paddingH: spacing[3], fontSize: typography.fontSize.sm,   height: "2.5rem" },
  lg: { paddingV: spacing[3], paddingH: spacing[4], fontSize: typography.fontSize.base, height: "3rem"   },
};

function buildStyle(
  size: SelectSize,
  invalid: boolean,
  disabled: boolean,
  fullWidth: boolean,
): React.CSSProperties {
  const { paddingV, paddingH, fontSize, height } = SIZE_TOKENS[size];

  return {
    height,
    padding:      `${paddingV} ${paddingH}`,
    fontSize,
    fontFamily:   typography.fontFamily.sans,
    fontWeight:   typography.fontWeight.normal,
    lineHeight:   typography.lineHeight.tight,
    color:        disabled ? colors.neutral[400] : colors.neutral[700],
    background:   disabled ? colors.neutral[100] : colors.surface,
    border:       `1px solid ${invalid ? colors.rejected.border : colors.neutral[300]}`,
    borderRadius: borderRadius.md,
    boxSizing:    "border-box",
    width:        fullWidth ? "100%" : undefined,
    cursor:       disabled ? "not-allowed" : "pointer",
    opacity:      disabled ? 0.6 : 1,
    transition:   "border-color 0.15s, box-shadow 0.15s",
  };
}

// ─── Component ────────────────────────────────────────────────────────────────

/**
 * Select — the single dropdown control across CarbonLedger.
 *
 * Styled with design tokens for height, border and typography so every
 * dropdown in the app renders consistently.
 */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  {
    size       = "md",
    invalid    = false,
    fullWidth  = true,
    options,
    placeholder,
    disabled,
    children,
    style,
    ...rest
  },
  ref,
) {
  const computedStyle = buildStyle(size, invalid, Boolean(disabled), fullWidth);

  return (
    <select
      ref={ref}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      style={{ ...computedStyle, ...style }}
      {...rest}
    >
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options
        ? options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))
        : children}
    </select>
  );
});

export default Select;
