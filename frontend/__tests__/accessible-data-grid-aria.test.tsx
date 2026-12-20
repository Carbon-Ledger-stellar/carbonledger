/**
 * AccessibleDataGrid — ARIA live region tests  (#1764)
 *
 * Acceptance criteria:
 *  - aria-sort attribute updated on sorted column header
 *  - Live region announces sort changes (e.g. "Sorted by Name, ascending. 2 results.")
 *  - Live region announces filter description when filterDescription prop changes
 *    (e.g. "20 results filtered by Project Type: Forestry")
 *  - Live region is visually hidden (SR-only) and uses aria-live="polite"
 *  - Only one polite live region exists in the grid
 */

import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import AccessibleDataGrid, { type Column } from "../components/AccessibleDataGrid";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

interface Row {
  id: string;
  name: string;
  projectType: string;
}

const COLUMNS: Column<Row>[] = [
  { key: "name", label: "Name", sortable: true, render: (r) => r.name },
  { key: "projectType", label: "Project Type", sortable: true, render: (r) => r.projectType },
];

const DATA: Row[] = [
  { id: "1", name: "Alpha", projectType: "Forestry" },
  { id: "2", name: "Beta", projectType: "Renewable Energy" },
];

function renderGrid(overrides: Partial<React.ComponentPropsWithoutRef<typeof AccessibleDataGrid<Row>>> = {}) {
  return render(
    <AccessibleDataGrid<Row>
      data={DATA}
      columns={COLUMNS}
      rowId={(r) => r.id}
      {...overrides}
    />,
  );
}

// ─── aria-sort on column headers ──────────────────────────────────────────────

describe("aria-sort attribute on column headers", () => {
  it("sets aria-sort=none on unsorted columns initially", () => {
    renderGrid();
    const headers = document.querySelectorAll('[role="columnheader"]');
    // checkbox header + 2 data columns
    const nameHeader = Array.from(headers).find(h => h.textContent?.includes("Name"));
    expect(nameHeader).toHaveAttribute("aria-sort", "none");
  });

  it("sets aria-sort=ascending after clicking a sortable header", () => {
    renderGrid();
    const nameHeader = screen.getByRole("columnheader", { name: /Name/i });
    fireEvent.click(nameHeader);
    expect(nameHeader).toHaveAttribute("aria-sort", "ascending");
  });

  it("toggles aria-sort to descending after a second click", () => {
    renderGrid();
    const nameHeader = screen.getByRole("columnheader", { name: /Name/i });
    fireEvent.click(nameHeader);   // ascending
    fireEvent.click(nameHeader);   // descending
    expect(nameHeader).toHaveAttribute("aria-sort", "descending");
  });

  it("resets aria-sort=none on previously-sorted column when a new column is sorted", () => {
    renderGrid();
    const nameHeader = screen.getByRole("columnheader", { name: /Name/i });
    const typeHeader = screen.getByRole("columnheader", { name: /Project Type/i });
    fireEvent.click(nameHeader);
    fireEvent.click(typeHeader);
    expect(nameHeader).toHaveAttribute("aria-sort", "none");
    expect(typeHeader).toHaveAttribute("aria-sort", "ascending");
  });
});

// ─── ARIA live region ─────────────────────────────────────────────────────────

describe("ARIA live region — sort announcements", () => {
  it("renders exactly one polite live region", () => {
    renderGrid();
    expect(document.querySelectorAll('[aria-live="polite"]')).toHaveLength(1);
  });

  it("announces ascending sort after clicking a column header", async () => {
    renderGrid();
    const nameHeader = screen.getByRole("columnheader", { name: /Name/i });
    fireEvent.click(nameHeader);
    const region = document.querySelector('[aria-live="polite"]')!;
    await waitFor(() => {
      expect(region).toHaveTextContent(/Sorted by Name, ascending/i);
    });
  });

  it("announces descending sort on the second click", async () => {
    renderGrid();
    const nameHeader = screen.getByRole("columnheader", { name: /Name/i });
    fireEvent.click(nameHeader); // ascending
    fireEvent.click(nameHeader); // descending
    const region = document.querySelector('[aria-live="polite"]')!;
    await waitFor(() => {
      expect(region).toHaveTextContent(/Sorted by Name, descending/i);
    });
  });

  it("includes the result count in the sort announcement", async () => {
    renderGrid();
    const nameHeader = screen.getByRole("columnheader", { name: /Name/i });
    fireEvent.click(nameHeader);
    const region = document.querySelector('[aria-live="polite"]')!;
    await waitFor(() => {
      expect(region).toHaveTextContent(/2 results/i);
    });
  });

  it("live region has aria-atomic=true", () => {
    renderGrid();
    const region = document.querySelector('[aria-live="polite"]')!;
    expect(region).toHaveAttribute("aria-atomic", "true");
  });

  it("live region is visually hidden (sr-only styles)", () => {
    renderGrid();
    const region = document.querySelector('[aria-live="polite"]') as HTMLElement;
    expect(region.style.position).toBe("absolute");
    expect(region.style.width).toBe("1px");
    expect(region.style.height).toBe("1px");
  });
});

// ─── filterDescription prop ───────────────────────────────────────────────────

describe("ARIA live region — filterDescription prop", () => {
  it("announces filter description when filterDescription is provided", () => {
    renderGrid({ filterDescription: "20 results filtered by Project Type: Forestry" });
    const region = document.querySelector('[aria-live="polite"]')!;
    expect(region).toHaveTextContent("20 results filtered by Project Type: Forestry");
  });

  it("updates the live region when filterDescription changes", async () => {
    const { rerender } = renderGrid({ filterDescription: "5 results filtered by Project Type: Forestry" });
    rerender(
      <AccessibleDataGrid<Row>
        data={DATA}
        columns={COLUMNS}
        rowId={(r) => r.id}
        filterDescription="2 results filtered by Project Type: Renewable Energy"
      />,
    );
    const region = document.querySelector('[aria-live="polite"]')!;
    await waitFor(() => {
      expect(region).toHaveTextContent("2 results filtered by Project Type: Renewable Energy");
    });
  });
});
