"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { colors } from "../../../styles/design-system";
import BulkPurchaseCart from "../../../components/BulkPurchaseCart";

const PAYMENT_DRAFT_KEY = "checkout:payment-draft";

type PaymentDraft = {
  method?: string;
  cardNumber?: string;
  cardName?: string;
  expiry?: string;
  cvc?: string;
  billingAddress?: string;
  notes?: string;
  [key: string]: unknown;
};

function readPaymentDraft(): PaymentDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(PAYMENT_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as PaymentDraft) : null;
  } catch {
    return null;
  }
}

function clearPaymentDraft() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(PAYMENT_DRAFT_KEY);
  } catch {
    // ignore storage errors
  }
}

export default function CartPage() {
  const t = useTranslations("cartPage");
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);

  useEffect(() => {
    const draft = readPaymentDraft();
    if (draft) {
      setHasRestoredDraft(true);
    }
  }, []);

  const handleResumePayment = () => {
    if (typeof window !== "undefined") {
      window.location.href = "/buy/cart?step=payment";
    }
  };

  const handleDiscardDraft = () => {
    clearPaymentDraft();
    setHasRestoredDraft(false);
  };

  return (
    <div style={{ maxWidth: "700px", margin: "0 auto", padding: "2.5rem 2rem" }}>
      <a href="/marketplace" style={{ fontSize: "0.875rem", color: colors.primary[600], textDecoration: "none" }}>
        {t("backToMarketplace")}
      </a>
      <h1 style={{ fontSize: "2rem", fontWeight: 800, color: colors.neutral[900], margin: "1rem 0 0.25rem" }}>
        {t("title")}
      </h1>
      <p style={{ color: colors.neutral[500], fontSize: "0.875rem", margin: "0 0 2rem" }}>
        {t("subtitle")}
      </p>

      {hasRestoredDraft && (
        <div
          role="status"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
            padding: "0.875rem 1rem",
            marginBottom: "1.5rem",
            borderRadius: "0.75rem",
            border: `1px solid ${colors.primary[200] ?? colors.primary[600]}`,
            background: colors.primary[50] ?? "#f5f7ff",
            color: colors.neutral[800],
            fontSize: "0.875rem",
          }}
        >
          <span>{t("paymentDraftRestored")}</span>
          <span style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
            <button
              type="button"
              onClick={handleResumePayment}
              style={{
                padding: "0.5rem 0.875rem",
                borderRadius: "0.5rem",
                border: "none",
                background: colors.primary[600],
                color: "#fff",
                fontSize: "0.8125rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {t("resumePayment")}
            </button>
            <button
              type="button"
              onClick={handleDiscardDraft}
              style={{
                padding: "0.5rem 0.875rem",
                borderRadius: "0.5rem",
                border: `1px solid ${colors.neutral[300]}`,
                background: "transparent",
                color: colors.neutral[700],
                fontSize: "0.8125rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {t("discardPaymentDraft")}
            </button>
          </span>
        </div>
      )}

      <BulkPurchaseCart />
    </div>
  );
}