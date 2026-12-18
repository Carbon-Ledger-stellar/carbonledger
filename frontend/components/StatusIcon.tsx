import React from 'react';

export type StatusIconStatus = 'error' | 'warning' | 'info' | 'success';

export interface StatusIconProps {
  /** The status to represent. Each status has a unique shape so it is distinguishable without colour. */
  status: StatusIconStatus;
  /** Icon size in pixels (width and height). Defaults to 24. */
  size?: number;
  /** Optional accessible label. When provided, the icon is no longer aria-hidden. */
  'aria-label'?: string;
  /** Additional class names. */
  className?: string;
  /** Additional inline styles. */
  style?: React.CSSProperties;
}

const STATUS_LABELS: Record<StatusIconStatus, string> = {
  error: 'Error',
  warning: 'Warning',
  info: 'Information',
  success: 'Success',
};

/**
 * StatusIcon renders shape-differentiated SVG icons for each status:
 * - error:   X inside a circle
 * - warning: triangle with exclamation mark
 * - info:    "i" inside a circle
 * - success: check inside a circle
 *
 * Icons rely on shape alone (not colour) to convey meaning, and use
 * `currentColor` for fill/stroke so they inherit the surrounding text colour.
 */
export const StatusIcon: React.FC<StatusIconProps> = ({
  status,
  size = 24,
  'aria-label': ariaLabel,
  className,
  style,
}) => {
  const hasLabel = typeof ariaLabel === 'string' && ariaLabel.length > 0;

  const commonProps = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    xmlns: 'http://www.w3.org/2000/svg',
    className,
    style,
    role: hasLabel ? 'img' : undefined,
    'aria-label': hasLabel ? ariaLabel : undefined,
    'aria-hidden': hasLabel ? undefined : true,
    focusable: 'false' as const,
  };

  switch (status) {
    case 'error':
      return (
        <svg {...commonProps} data-status="error">
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" />
          <path
            d="M8.5 8.5L15.5 15.5M15.5 8.5L8.5 15.5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'warning':
      return (
        <svg {...commonProps} data-status="warning">
          <path
            d="M12 3L22 20H2L12 3Z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M12 9.5V14"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="12" cy="17" r="1" fill="currentColor" />
        </svg>
      );

    case 'info':
      return (
        <svg {...commonProps} data-status="info">
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" />
          <circle cx="12" cy="8" r="1" fill="currentColor" />
          <path
            d="M12 11V16"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'success':
      return (
        <svg {...commonProps} data-status="success">
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" />
          <path
            d="M7.5 12.5L10.5 15.5L16.5 9"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    default:
      return null;
  }
};

export default StatusIcon;