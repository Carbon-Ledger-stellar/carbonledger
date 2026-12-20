import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

// The real hook module uses TS generics that the repo's babel-jest setup
// cannot parse yet, so stub it with the same error-state contract.
jest.mock("../../hooks/useFormValidation", () => {
  const React = require("react");
  return {
    useFormValidation: () => {
      const [errors, setErrors] = React.useState({});
      return {
        errors,
        isValid: false,
        validateField: (f: string, v: string) =>
          setErrors((e: object) => ({ ...e, [f]: v ? undefined : `${f} is required` })),
        validateFieldDebounced: jest.fn(),
        validateForm: () => false,
        clearFieldError: jest.fn(),
        clearErrors: jest.fn(),
        setFieldError: jest.fn(),
      };
    },
  };
});
import ProjectRegistrationForm from "../ProjectRegistrationForm";

describe("ProjectRegistrationForm error association (#1744)", () => {
  it("links each error message to its input via aria-describedby + aria-invalid", () => {
    render(<ProjectRegistrationForm />);
    const name = screen.getByLabelText("Project Name");
    fireEvent.blur(name);
    const error = screen.getByText("name is required");
    expect(error.id).toBeTruthy();
    expect(name).toHaveAttribute("aria-describedby", error.id);
    expect(name).toHaveAttribute("aria-invalid", "true");
  });

  it("every rendered error id is unique", () => {
    render(<ProjectRegistrationForm />);
    for (const label of ["Project Name", "Contact Email", "Developer Stellar Public Key"]) {
      fireEvent.blur(screen.getByLabelText(label));
    }
    const ids = screen.getAllByRole("alert").map((el) => el.id).filter(Boolean);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(3);
  });
});
