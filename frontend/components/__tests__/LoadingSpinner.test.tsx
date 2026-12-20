import React from "react";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
// axe-core ships with @axe-core/playwright (already a devDependency).
import axe from "axe-core";
import LoadingSpinner from "../LoadingSpinner";

describe("LoadingSpinner (#1739)", () => {
  it("exposes role=status with an accessible Loading label while loading", () => {
    render(<LoadingSpinner loading />);
    expect(screen.getByRole("status", { name: "Loading..." })).toBeInTheDocument();
  });

  it("removes the spinner and announces completion via a live region when done", () => {
    const { rerender } = render(<LoadingSpinner loading />);
    rerender(<LoadingSpinner loading={false} />);
    expect(screen.queryByRole("status", { name: "Loading..." })).not.toBeInTheDocument();
    const live = screen.getByRole("status");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveTextContent("Loading complete");
  });

  it("has no axe violations while loading or complete", async () => {
    const { container, rerender } = render(<LoadingSpinner loading />);
    expect((await axe.run(container)).violations).toEqual([]);
    rerender(<LoadingSpinner loading={false} />);
    expect((await axe.run(container)).violations).toEqual([]);
  });
});
