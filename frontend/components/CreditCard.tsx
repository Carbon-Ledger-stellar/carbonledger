"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MarketListing } from "../lib/api";
import { formatStroops, formatTonnes, getCountryFlag } from "../lib/carbon-utils";
import { statusBadge, statusGlyph, colors } from "../styles/design-system";
import { useTranslations } from "next-intl";
import PriceChangeIndicator from "./PriceChangeIndicator";

interface Props {
  listing: MarketListing;
  onAddToCart?: (listing: MarketListing) => void;
  onBuyNow?: (listing: MarketListing) => void;
  /** Optional price movement shown under the price (#1756). */
  priceChange?: { absolute: number; percent: number; windowLabel?: string };
}

const methodologyColors: Record<string, string> = {
  VCS:           "#16a34a",
  "Gold Standard": "#d97706",
  ACR:           "#2563eb",
  CAR:           "#7c3aed",
};

export default function CreditCard({ listing, onAddToCart, onBuyNow, priceChange }: Props) {
  const t = useTranslations("creditCard");
  const badge = statusBadge(listing.status);
  const methodColor = methodologyColors[listing.methodology] ?? "#6b7280";
  const priceUSDC = formatStroops(listing.pricePerCredit);
  const projectLabel = listing.projectName || listing.projectId;
  const statusLabel = listing.status === "Active" ? t("statusActive") : listing.status;
  const statusIcon = statusGlyph(listing.status);

  const hasActions = Boolean((onBuyNow || onAddToCart) && listing.status === "Active");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFired = useRef(false);

  const closeMenu = useCallback((restoreFocus = false) => {
    setMenuOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const clearLongPress = useCallback(() => {
    if (longPressTimer.current !== null) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        closeMenu();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenu(true);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, closeMenu]);

  useEffect(() => clearLongPress, [clearLongPress]);

  const handleTouchStart = () => {
    longPressFired.current = false;
    clearLongPress();
    longPressTimer.current = setTimeout(() => {
      longPressFired.current = true;
      setMenuOpen(true);
    }, 500);
  };

  const handleTouchEnd = () => {
    clearLongPress();
    if (longPressFired.current) {
      longPressFired.current = false;
      return;
    }
    setMenuOpen((open) => !open);
  };

  return (
    <article
      data-testid="credit-card"
      aria-label={t("cardAria", { project: projectLabel, methodology: listing.methodology, vintageYear: listing.vintageYear })}
      className="credit-card"
    >
      <style>{`
        .credit-card {
          background: ${colors.surface};
          border: 1px solid ${colors.neutral[200]};
          border-radius: 0.75rem;
          padding: 1.5rem;
          box-shadow: 0 1px 3px rgb(0 0 0 / 0.08);
          display: flex;
          flex-direction: column;
          gap: 1rem;
          transition: box-shadow 0.2s;
        }
        @media (hover: hover) {
          .credit-card:hover {
            box-shadow: 0 4px 6px rgb(0 0 0 / 0.12);
          }
        }
        .credit-card:focus-within {
          box-shadow: 0 4px 6px rgb(0 0 0 / 0.12);
        }
        .credit-card-menu-trigger {
          min-width: 44px;
          min-height: 44px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: transparent;
          border: 1px solid ${colors.neutral[200]};
          border-radius: 0.5rem;
          color: ${colors.neutral[700]};
          font-size: 1.25rem;
          line-height: 1;
          cursor: pointer;
          touch-action: manipulation;
        }
        .credit-card-menu-trigger:focus-visible {
          outline: 2px solid ${colors.primary[600]};
          outline-offset: 2px;
        }
        .credit-card-menu {
          position: absolute;
          right: 0;
          top: calc(100% + 0.25rem);
          z-index: 20;
          min-width: 12rem;
          display: flex;
          flex-direction: column;
          gap: 0.25rem;
          padding: 0.25rem;
          background: ${colors.surface};
          border: 1px solid ${colors.neutral[200]};
          border-radius: 0.5rem;
          box-shadow: 0 8px 20px rgb(0 0 0 / 0.15);
        }
        .credit-card-menu button {
          min-height: 44px;
          min-width: 44px;
          padding: 0.5rem 0.75rem;
          text-align: left;
          font-size: 0.875rem;
          font-weight: 600;
          border: none;
          border-radius: 0.375rem;
          background: transparent;
          color: ${colors.neutral[800]};
          cursor: pointer;
        }
        .credit-card-menu button:focus-visible {
          outline: 2px solid ${colors.primary[600]};
          outline-offset: 2px;
        }
        @media (max-width: 639px) {
          .credit-card {
            padding: 1rem;
          }
          .credit-card-header {
            flex-direction: column !important;
            gap: 0.5rem;
          }
          .credit-card-stats {
            grid-template-columns: 1fr !important;
            gap: 0.5rem !important;
          }
          .credit-card-actions {
            flex-direction: column !important;
          }
          .credit-card-actions a,
          .credit-card-actions button {
            width: 100% !important;
            text-align: center !important;
          }
        }
        @media (min-width: 640px) and (max-width: 1023px) {
          .credit-card {
            padding: 1.25rem;
          }
        }
      `}</style>
      {/* Header */}
      <div className="credit-card-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <p style={{ fontSize: "0.75rem", color: colors.neutral[500], marginBottom: "0.25rem" }}>
            {getCountryFlag(listing.country)} {listing.country} · {listing.vintageYear} {t("vintageSuffix")}
          </p>
          <h3 style={{ fontSize: "1rem", fontWeight: 600, color: colors.neutral[900], margin: 0 }}>
            {projectLabel}
          </h3>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <span style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.3rem",
            background: badge.bg,
            color: badge.text,
            border: `1px solid ${badge.border}`,
            borderRadius: "9999px",
            padding: "0.2rem 0.6rem",
            fontSize: "0.7rem",
            fontWeight: 600,
            whiteSpace: "nowrap",
          }}>
            <span aria-hidden="true">{statusIcon}</span>
            {statusLabel}
          </span>
          {hasActions && (
            <div ref={menuRef} style={{ position: "relative" }}>
              <button
                ref={triggerRef}
                type="button"
                className="credit-card-menu-trigger"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label={t("actionsMenuAria", { project: projectLabel })}
                onClick={() => setMenuOpen((open) => !open)}
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
                onTouchCancel={clearLongPress}
                onTouchMove={clearLongPress}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenuOpen(true);
                }}
              >
                <span aria-hidden="true">⋯</span>
              </button>
              {menuOpen && (
                <div className="credit-card-menu" role="menu" aria-label={t("actionsMenuAria", { project: projectLabel })}>
                  {onBuyNow && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        closeMenu(true);
                        onBuyNow(listing);
                      }}
                    >
                      {t("purchaseCredits")}
                    </button>
                  )}
                  {onAddToCart && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        closeMenu(true);
                        onAddToCart(listing);
                      }}
                    >
                      {t("addToCart")}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Methodology badge */}
      <span style={{
        display: "inline-block",
        background: `${methodColor}18`,
        color: methodColor,
        border: `1px solid ${methodColor}40`,
        borderRadius: "0.375rem",
        padding: "0.2rem 0.5rem",
        fontSize: "0.75rem",
        fontWeight: 600,
        width: "fit-content",
      }}>
        {listing.methodology}
      </span>

      {/* Oracle status badge */}
      {listing.oracleDaysSinceUpdate !== undefined && listing.oracleDaysSinceUpdate !== null && (
        <span style={{
          display: "inline-block",
          background: listing.oracleDaysSinceUpdate <= 300 ? colors.verified.bg : colors.suspended.bg,
          color: listing.oracleDaysSinceUpdate <= 300 ? colors.verified.text : colors.suspended.text,
          border: `1px solid ${listing.oracleDaysSinceUpdate <= 300 ? colors.verified.border : colors.suspended.border}`,
          borderRadius: "0.375rem",
          padding: "0.2rem 0.5rem",
          fontSize: "0.75rem",
          fontWeight: 600,
          width: "fit-content",
        }}>
          {listing.oracleDaysSinceUpdate <= 300 ? t("verified") : t("staleOracle")}
        </span>
      )}

      {/* Stats */}
      <div className="credit-card-stats" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
        <div>
          <p style={{ fontSize: "0.7rem", color: colors.neutral[500], margin: "0 0 0.2rem" }}>
            {t("available")}
          </p>
          <p style={{ fontSize: "0.95rem", fontWeight: 600, color: colors.neutral[800], margin: 0 }}>
            {formatTonnes(listing.amountAvailable)}
          </p>
        </div>
        <div>
          <p style={{ fontSize: "0.7rem", color: colors.neutral[500], margin: "0 0 0.2rem" }}>
            {t("pricePerTonne")}
          </p>
          <p style={{ fontSize: "0.95rem", fontWeight: 700, color: colors.primary[700], margin: 0 }}>
            ${priceUSDC} USDC
          </p>
          {priceChange && (
            <PriceChangeIndicator
              absoluteChange={priceChange.absolute}
              percentChange={priceChange.percent}
              windowLabel={priceChange.windowLabel}
            />
          )}
        </div>
      </div>

      {/* CTA */}
      {hasActions && (
        <div className="credit-card-actions" style={{ display: "flex", gap: "0.5rem" }}>
          {onBuyNow && (
            <button
              onClick={() => onBuyNow(listing)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onBuyNow(listing);
                }
              }}
              aria-label={t("purchaseAria", { project: projectLabel })}
              style={{
                flex: 1,
                background: colors.primary[600],
                color: "#fff",
                border: "none",
                borderRadius: "0.5rem",
                padding: "0.6rem 1rem",
                minHeight: "44px",
                minWidth: "44px",
                fontSize: "0.875rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {t("purchaseCredits")}
            </button>
          )}
          {onAddToCart && (
            <button
              onClick={() => onAddToCart(listing)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onAddToCart(listing);
                }
              }}
              aria-label={t("addToCartAria", { project: projectLabel })}
              style={{
                flex: 1,
                background: colors.primary[100],
                color: colors.primary[700],
                border: `1px solid ${colors.primary[300]}`,
                borderRadius: "0.5rem",
                padding: "0.6rem 1rem",
                minHeight: "44px",
                minWidth: "44px",
                fontSize: "0.875rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {t("addToCart")}
            </button>
          )}
        </div>
      )}
    </article>
  );
}
