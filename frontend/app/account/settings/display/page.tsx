"use client";

import SettingsCard from "../SettingsCard";
import { colors } from "../../../../styles/design-system";
import { useTableDensity, TableDensity } from "../../../../lib/table-density";

const OPTIONS: { value: TableDensity; label: string; description: string }[] = [
  {
    value: "comfortable",
    label: "Comfortable",
    description: "48 px rows — easier to scan and tap on small screens (default).",
  },
  {
    value: "compact",
    label: "Compact",
    description: "44 px rows — fits more data on screen while keeping 44 px touch targets.",
  },
];

export default function DisplaySettingsPage() {
  const [density, setDensity] = useTableDensity();

  return (
    <SettingsCard title="Display">
      <p style={{ margin: "0 0 1rem", fontSize: "0.9rem", color: colors.neutral[500] }}>
        Choose how dense admin data tables are rendered.
      </p>
      <fieldset style={{ border: "none", padding: 0, margin: 0 }}>
        <legend style={{ fontSize: "0.8rem", fontWeight: 600, color: colors.neutral[700], marginBottom: "0.5rem" }}>
          Admin table density
        </legend>
        <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          {OPTIONS.map(({ value, label, description }) => (
            <label
              key={value}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "0.75rem",
                minHeight: "44px",
                padding: "0.5rem 0.75rem",
                border: `1px solid ${density === value ? colors.primary[300] : colors.neutral[200]}`,
                borderRadius: "0.5rem",
                cursor: "pointer",
              }}
            >
              <input
                type="radio"
                name="admin-table-density"
                value={value}
                checked={density === value}
                onChange={() => setDensity(value)}
                style={{ marginTop: "0.2rem", width: "1rem", height: "1rem" }}
              />
              <span>
                <span style={{ display: "block", fontSize: "0.9rem", fontWeight: 600, color: colors.neutral[900] }}>
                  {label}
                </span>
                <span style={{ display: "block", fontSize: "0.8rem", color: colors.neutral[500] }}>
                  {description}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </SettingsCard>
  );
}
