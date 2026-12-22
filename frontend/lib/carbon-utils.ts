import { formatStroops, parseStroops } from "./stellar";

export { formatStroops, parseStroops };

/** Calculate total cost in USDC stroops for a given amount and price per credit. */
export function calculateCreditCost(amount: number, pricePerCreditStroops: bigint): bigint {
  return BigInt(amount) * pricePerCreditStroops;
}

/** Format a tonne amount with CO2e suffix. Supports fractional values (e.g. 0.5 tCO₂e). */
export function formatTonnes(tonnes: number | bigint | string): string {
  const n = typeof tonnes === "string" ? parseFloat(tonnes) : Number(tonnes);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M tCO₂e`;
  if (n >= 1_000)     return `${(n / 1_000).toFixed(1)}K tCO₂e`;
  // Show up to 2 decimal places for fractional amounts, no trailing zeros
  if (n % 1 !== 0)    return `${n.toFixed(2).replace(/\.?0+$/, "")} tCO₂e`;
  return `${n.toLocaleString()} tCO₂e`;
}

/**
 * Format a raw numeric amount for display inside an amount input, using
 * locale-appropriate thousand separators (e.g. 1234.5 -> "1,234.5" in en-US).
 * The returned string is display-only; never send it to the API.
 */
export function formatAmountInput(value: number | string, locale?: string): string {
  const n = typeof value === "string" ? parseFloat(value) : value;
  if (!Number.isFinite(n)) return "";
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n);
}

/**
 * Parse a user-typed amount that may contain locale thousand separators
 * (e.g. "1,234.5" or "1.234,5") back into a raw number for the API.
 */
export function parseAmountInput(value: string): number {
  const cleaned = value.replace(/[^\d.,-]/g, "");
  if (!cleaned) return NaN;
  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");
  // Treat the right-most separator as the decimal separator when it is
  // followed by 1-2 digits; otherwise all separators are grouping.
  let normalized = cleaned;
  if (lastComma > lastDot && cleaned.length - lastComma - 1 <= 2) {
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else {
    normalized = cleaned.replace(/,/g, "");
  }
  return parseFloat(normalized);
}

// ── KPI card formatting ───────────────────────────────────────────────────────
//
// Design spec (issue #1766):
//
//  Card type          | Display format        | Tooltip (full value)
//  -------------------|---------------------- |----------------------------------
//  tonnes (tCO₂e)     | abbreviated: 12.5K    | locale full: 12,500 tCO₂e
//  count (integer)    | abbreviated: 1.2K     | locale full: 1,200
//  currency (USDC $)  | abbreviated: $12.5K   | locale full: $12,500.00
//
// Rules:
//  • Values < 1 000 — always shown in full (no abbreviation)
//  • Values ≥ 1 000 — abbreviated with 1 decimal + K suffix
//  • Values ≥ 1 000 000 — abbreviated with 2 decimals + M suffix
//  • The suffix (tCO₂e, USDC, …) is always omitted from the abbreviated
//    display value and placed separately in the card's unit badge, so the
//    large numeric figure stays uncluttered.
//  • The full value for the tooltip always uses the platform locale with
//    grouping separators and the appropriate suffix.

export type KpiCardType = "tonnes" | "count" | "currency";

export interface KpiFormatResult {
  /** Short form shown large in the card body, e.g. "12.5K" */
  display: string;
  /** Full value used in aria-label and tooltip, e.g. "12,500 tCO₂e" */
  full: string;
}

/**
 * Canonical formatter for all KPI dashboard cards.
 *
 * Returns `{ display, full }` so every card can render an abbreviated number
 * at large size while surfacing the precise value on hover / focus via a
 * `title` attribute (tooltip) and `aria-label`.
 */
export function formatKpiValue(
  value: number,
  type: KpiCardType = "count",
): KpiFormatResult {
  const abs = Math.abs(value);

  // ── abbreviated display value ─────────────────────────────────────────────
  let display: string;
  if (abs >= 1_000_000) {
    display = `${(value / 1_000_000).toFixed(2)}M`;
  } else if (abs >= 1_000) {
    display = `${(value / 1_000).toFixed(1)}K`;
  } else if (type === "currency") {
    display = `$${value.toFixed(2)}`;
  } else if (value % 1 !== 0) {
    display = value.toFixed(2).replace(/\.?0+$/, "");
  } else {
    display = value.toLocaleString();
  }

  // Currency prefix on abbreviated millions/thousands
  if (type === "currency" && abs >= 1_000) {
    display = `$${display}`;
  }

  // ── full value for tooltip / aria ─────────────────────────────────────────
  let full: string;
  if (type === "tonnes") {
    full = `${value.toLocaleString()} tCO₂e`;
  } else if (type === "currency") {
    full = `$${value.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} USDC`;
  } else {
    full = value.toLocaleString();
  }

  return { display, full };
}

/** Generate a deterministic retirement ID from batch + timestamp. */
export function generateRetirementId(batchId: string, timestamp: number): string {
  return `ret-${batchId}-${timestamp}`;
}

/** Generate a batch ID from project + vintage + sequence. */
export function generateBatchId(projectId: string, vintageYear: number, seq: number): string {
  return `batch-${projectId}-${vintageYear}-${String(seq).padStart(4, "0")}`;
}

/** Validate that serial_end >= serial_start and range is non-zero. */
export function validateSerialRange(start: bigint, end: bigint): boolean {
  return end >= start && start > 0n;
}

/** Format vintage year as "2023 Vintage". */
export function formatVintageYear(year: number): string {
  return `${year} Vintage`;
}

/** Convert tonnes CO2e to equivalent metrics for display. */
export function calculateCO2Equivalent(tonnes: number): {
  cars: number;
  flights: number;
  homes: number;
} {
  return {
    cars:    Math.round(tonnes / 4.6),    // avg US car = 4.6 tCO2/year
    flights: Math.round(tonnes / 0.255),  // avg transatlantic flight = 0.255 tCO2
    homes:   Math.round(tonnes / 7.5),    // avg US home = 7.5 tCO2/year
  };
}

/** Get country flag emoji from country name. */
export function getCountryFlag(country: string): string {
  const flags: Record<string, string> = {
    "United States": "🇺🇸",
    "Brazil": "🇧🇷",
    "India": "🇮🇳",
    "China": "🇨🇳",
    "Indonesia": "🇮🇩",
    "Mexico": "🇲🇽",
    "Peru": "🇵🇪",
    "Colombia": "🇨🇴",
    "Kenya": "🇰🇪",
    "Ethiopia": "🇪🇹",
    // Add more as needed
  };
  return flags[country] || "🏳️";
}

/** Format USDC amount from stroops for display. */
export function formatUSDC(stroops: bigint | number | string): string {
  return `$${formatStroops(stroops)} USDC`;
}

