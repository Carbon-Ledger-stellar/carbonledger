import React from "react";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import PriceChangeIndicator from "../PriceChangeIndicator";

describe("PriceChangeIndicator (#1756)", () => {
  it("shows absolute value before percentage for a gain", () => {
    render(<PriceChangeIndicator absoluteChange={0.42} percentChange={3.2} locale="en-US" />);
    const el = screen.getByTestId("price-change-indicator");
    expect(el).toHaveTextContent("+$0.42 (+3.2%)");
    expect(el).toHaveAttribute("data-direction", "up");
  });

  it("shows signed absolute + percentage for a loss, tooltip names the window", () => {
    render(
      <PriceChangeIndicator absoluteChange={-1.5} percentChange={-4} locale="en-US" windowLabel="7d" />,
    );
    const el = screen.getByTestId("price-change-indicator");
    expect(el).toHaveTextContent("−$1.50 (-4.0%)");
    expect(el.getAttribute("title")).toMatch(/last 7d/);
    expect(el).toHaveAttribute("data-direction", "down");
  });

  it("applies localised currency formatting", () => {
    render(
      <PriceChangeIndicator absoluteChange={1234.5} percentChange={1} locale="de-DE" currency="EUR" />,
    );
    expect(screen.getByTestId("price-change-indicator").textContent).toMatch(/1\.234,50/);
  });
});
