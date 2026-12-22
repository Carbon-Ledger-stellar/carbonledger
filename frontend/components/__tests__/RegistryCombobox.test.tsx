import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import RegistryCombobox from "../RegistryCombobox";

const OPTIONS = [
  "Gold Standard",
  "Verra VCS",
  "American Carbon Registry",
  "Climate Action Reserve",
  "Plan Vivo",
  "REDD+",
];

function Wrapper({
  initialValue = "",
  options = OPTIONS,
}: {
  initialValue?: string;
  options?: string[];
}) {
  const [value, setValue] = React.useState(initialValue);
  return (
    <RegistryCombobox
      id="test-registry"
      value={value}
      onChange={setValue}
      options={options}
      placeholder="Search registries…"
      ariaLabel="Registry"
    />
  );
}

describe("RegistryCombobox", () => {
  it("renders a combobox input with the correct placeholder", () => {
    render(<Wrapper />);
    expect(screen.getByRole("combobox", { name: "Registry" })).toHaveAttribute(
      "placeholder",
      "Search registries…"
    );
  });

  it("opens the listbox on focus and shows all options when query is empty", () => {
    render(<Wrapper />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getAllByRole("option").length).toBe(OPTIONS.length);
  });

  it("filters options as the user types", async () => {
    render(<Wrapper />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "gold" } });

    await screen.findByRole("listbox");
    // "Gold Standard" matches "gold"; no other option does.
    const opts = screen.getAllByRole("option");
    expect(opts).toHaveLength(1);
    expect(opts[0]).toHaveTextContent("Gold Standard");
  });

  it("highlights the matching portion of the text", async () => {
    render(<Wrapper />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Verra" } });

    // findByText with exact:false finds the <mark> element containing "Verra".
    const mark = await screen.findByText("Verra", { exact: true, selector: "mark" });
    expect(mark.tagName).toBe("MARK");
  });

  it("shows a 'No results' message when the query matches nothing", async () => {
    render(<Wrapper />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "xyznonexistent" } });

    expect(await screen.findByText(/no results/i)).toBeInTheDocument();
  });

  it("navigates options with ArrowDown and commits with Enter", async () => {
    render(<Wrapper />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    // Open with ArrowDown from closed state.
    fireEvent.keyDown(input, { key: "ArrowDown" });
    await screen.findByRole("listbox");

    // Move down once more to the second item.
    fireEvent.keyDown(input, { key: "ArrowDown" });
    // Commit with Enter.
    fireEvent.keyDown(input, { key: "Enter" });

    // The second option ("Verra VCS") should be committed.
    expect(input).toHaveValue("Verra VCS");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("navigates options with ArrowUp (wraps from top to bottom)", async () => {
    render(<Wrapper />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: "ArrowDown" }); // open + index 0
    await screen.findByRole("listbox");

    fireEvent.keyDown(input, { key: "ArrowUp" }); // wraps to last
    fireEvent.keyDown(input, { key: "Enter" });

    // Last option in the unfiltered list is "REDD+".
    expect(input).toHaveValue("REDD+");
  });

  it("closes the listbox on Escape without committing", async () => {
    render(<Wrapper />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "gold" } });
    await screen.findByRole("listbox");

    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    // Value is restored to the last committed value (empty string here).
    expect(input).toHaveValue("");
  });

  it("commits an option on mouse click", async () => {
    render(<Wrapper />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "plan" } });

    // "Plan Vivo" is split into <mark>Plan</mark> Vivo by Highlight;
    // query by role instead of full text.
    const listbox = await screen.findByRole("listbox");
    const option = Array.from(listbox.querySelectorAll('[role="option"]')).find(
      (el) => el.textContent?.includes("Plan Vivo")
    ) as HTMLElement;
    expect(option).toBeTruthy();
    fireEvent.mouseDown(option);
    expect(input).toHaveValue("Plan Vivo");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("renders aria-expanded correctly when open vs closed", async () => {
    render(<Wrapper />);
    const input = screen.getByRole("combobox");
    expect(input).toHaveAttribute("aria-expanded", "false");
    fireEvent.focus(input);
    expect(input).toHaveAttribute("aria-expanded", "true");
  });

  it("marks the currently selected option with aria-selected=true", async () => {
    render(<Wrapper initialValue="Plan Vivo" />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    await screen.findByRole("listbox");

    const selectedOption = screen
      .getAllByRole("option")
      .find((o) => o.getAttribute("aria-selected") === "true");
    expect(selectedOption).toHaveTextContent("Plan Vivo");
  });

  it("shows the error ring when hasError is true", () => {
    render(
      <RegistryCombobox
        id="err-test"
        value=""
        onChange={() => {}}
        options={OPTIONS}
        hasError
      />
    );
    const input = screen.getByRole("combobox");
    expect(input).toHaveAttribute("aria-invalid", "true");
  });
});


