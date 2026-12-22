"use client";

/**
 * PriceChangeIndicator (#1756) — shows the absolute change alongside the
 * percentage, e.g. "+$0.42 (+3.2%)", following financial-data conventions
 * (absolute first, percentage in parentheses). A tooltip names the time
 * window, and currency/percent formatting is localised via Intl.
 */
export interface PriceChangeIndicatorProps {
  /** Absolute change in `currency` units, signed. */
  absoluteChange: number;
  /** Percentage change, signed (3.2 means +3.2%). */
  percentChange: number;
  currency?: string;
  locale?: string;
  /** Time window the change covers, e.g. "24h". */
  windowLabel?: string;
}

export default function PriceChangeIndicator({
  absoluteChange,
  percentChange,
  currency = "USD",
  locale,
  windowLabel = "24h",
}: PriceChangeIndicatorProps) {
  const direction = absoluteChange > 0 ? "up" : absoluteChange < 0 ? "down" : "flat";
  const sign = absoluteChange > 0 ? "+" : absoluteChange < 0 ? "−" : "";
  const money = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(absoluteChange));
  const percent = new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  }).format(percentChange / 100);
  const tooltip = `Price change over the last ${windowLabel}: ${sign}${money} (${percent})`;
  const color = direction === "up" ? "#16a34a" : direction === "down" ? "#dc2626" : "#6b7280";
  const arrow = direction === "up" ? "▲" : direction === "down" ? "▼" : "—";

  return (
    <span
      data-testid="price-change-indicator"
      data-direction={direction}
      title={tooltip}
      aria-label={tooltip}
      style={{ color, fontWeight: 600, whiteSpace: "nowrap" }}
    >
      <span aria-hidden="true">{arrow} </span>
      {sign}
      {money} ({percent})
    </span>
  );
}
