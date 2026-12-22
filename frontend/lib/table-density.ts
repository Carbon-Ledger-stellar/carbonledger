"use client";

import { useCallback, useEffect, useState } from "react";

export type TableDensity = "comfortable" | "compact";

export const TABLE_DENSITY_STORAGE_KEY = "cl_admin_table_density";

/** Default (comfortable) row height in px for admin data tables. */
export const DEFAULT_ROW_HEIGHT = 48;
/** Compact row height in px — still meets the 44px minimum touch target. */
export const COMPACT_ROW_HEIGHT = 44;
/** Minimum touch target size in px. */
export const MIN_TOUCH_TARGET = 44;

export function rowHeightFor(density: TableDensity): number {
  return density === "compact" ? COMPACT_ROW_HEIGHT : DEFAULT_ROW_HEIGHT;
}

export function readTableDensity(): TableDensity {
  if (typeof window === "undefined") return "comfortable";
  const stored = window.localStorage.getItem(TABLE_DENSITY_STORAGE_KEY);
  return stored === "compact" ? "compact" : "comfortable";
}

export function writeTableDensity(density: TableDensity): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TABLE_DENSITY_STORAGE_KEY, density);
}

export function useTableDensity(): [TableDensity, (density: TableDensity) => void] {
  const [density, setDensity] = useState<TableDensity>("comfortable");

  useEffect(() => {
    setDensity(readTableDensity());
  }, []);

  const update = useCallback((next: TableDensity) => {
    setDensity(next);
    writeTableDensity(next);
  }, []);

  return [density, update];
}
