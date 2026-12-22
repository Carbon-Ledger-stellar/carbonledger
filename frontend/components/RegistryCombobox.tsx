"use client";

/**
 * RegistryCombobox — Searchable combobox for selecting a registry / accreditation body.
 *
 * Replaces the plain <select> that listed all 50+ registries in an unfiltered
 * dropdown, requiring extensive scrolling. Follows the WAI-ARIA combobox pattern:
 *   role="combobox" on the input + role="listbox" on the popup.
 *
 * Features
 *  • Inline search: filters options as the user types (case-insensitive substring match)
 *  • Match highlighting: the matched portion is highlighted with <mark>
 *  • Keyboard navigation: ArrowUp / ArrowDown move focus, Enter commits, Escape closes
 *  • "No results" message shown when query matches nothing
 *  • Accessible: aria-expanded, aria-controls, aria-activedescendant, aria-selected
 *
 * Closes #1765
 */

import { useEffect, useRef, useState } from "react";
import { colors, borderRadius } from "../styles/design-system";
import Highlight from "./Highlight";

export interface RegistryComboboxProps {
  /** HTML id for the combobox input */
  id: string;
  /** Currently selected value (the option string itself, or "" for no selection) */
  value: string;
  /** Called when the user selects an option */
  onChange: (value: string) => void;
  /** All selectable options */
  options: string[];
  /** Placeholder text shown when no value is selected */
  placeholder?: string;
  /** Accessible label for the input (used by screen readers) */
  ariaLabel?: string;
  /** aria-describedby for inline error messages */
  ariaDescribedBy?: string;
  /** Whether to show the error ring */
  hasError?: boolean;
  /** Whether the field is required */
  required?: boolean;
  /** Additional styles applied to the trigger input */
  inputStyle?: React.CSSProperties;
  /** onBlur forwarded from the parent form */
  onBlur?: () => void;
}

export default function RegistryCombobox({
  id,
  value,
  onChange,
  options,
  placeholder = "Search or select…",
  ariaLabel,
  ariaDescribedBy,
  hasError = false,
  required,
  inputStyle,
  onBlur,
}: RegistryComboboxProps) {
  const [query, setQuery] = useState(value);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  // useRef without a generic — React 19 + Babel/jsdom compat (typed generics
  // on useRef can be misread as JSX by some transform configurations).
  const containerRef = useRef(null) as React.MutableRefObject<HTMLDivElement | null>;
  const listboxId = `${id}-listbox`;

  // Keep local query in sync when parent resets the value externally.
  useEffect(() => {
    setQuery(value);
  }, [value]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        closeAndReset();
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open]);

  // Reset active index whenever the filtered list changes.
  useEffect(() => {
    setActiveIndex(-1);
  }, [query]);

  const trimmed = query.trim();
  const matches = trimmed
    ? options.filter((opt) => opt.toLowerCase().includes(trimmed.toLowerCase()))
    : options;

  /** Commit a selection: update state, notify parent, close dropdown. */
  function commit(option: string) {
    setQuery(option);
    onChange(option);
    setOpen(false);
    setActiveIndex(-1);
  }

  /**
   * If the user blurs / escapes without picking from the list, restore the
   * query to the last committed value so the input is not left in a half-typed state.
   */
  function closeAndReset() {
    setQuery(value);
    setOpen(false);
    setActiveIndex(-1);
  }

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    setQuery(e.target.value);
    setOpen(true);
    // Clear the committed value so the parent knows nothing is selected while the user is still typing.
    if (e.target.value !== value) {
      onChange("");
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (!open) {
          setOpen(true);
          setActiveIndex(0);
        } else {
          setActiveIndex((i) => (i + 1) % Math.max(matches.length, 1));
        }
        break;
      case "ArrowUp":
        e.preventDefault();
        if (!open) {
          setOpen(true);
          setActiveIndex(matches.length - 1);
        } else {
          setActiveIndex((i) => (i <= 0 ? matches.length - 1 : i - 1));
        }
        break;
      case "Enter":
        if (open && activeIndex >= 0 && matches[activeIndex]) {
          e.preventDefault();
          commit(matches[activeIndex]);
        }
        break;
      case "Escape":
        closeAndReset();
        break;
      case "Tab":
        // Commit the top match if the user tabs away with an active option.
        if (open && activeIndex >= 0 && matches[activeIndex]) {
          commit(matches[activeIndex]);
        } else {
          closeAndReset();
        }
        break;
    }
  }

  function handleBlur(e: React.FocusEvent<HTMLInputElement>) {
    // Let mousedown on a list option fire first before we close.
    setTimeout(() => {
      if (containerRef.current && !containerRef.current.contains(document.activeElement)) {
        closeAndReset();
        onBlur?.();
      }
    }, 150);
  }

  const borderColor = hasError ? "#dc2626" : colors.neutral[300];

  return (
    <div ref={containerRef} style={{ position: "relative", width: "100%" }}>
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={
          open && activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined
        }
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-required={required}
        aria-invalid={hasError || undefined}
        required={required}
        placeholder={placeholder}
        value={query}
        autoComplete="off"
        style={{
          width: "100%",
          boxSizing: "border-box",
          padding: "0.6rem 2.25rem 0.6rem 0.75rem",
          border: `1px solid ${borderColor}`,
          borderRadius: borderRadius.md,
          fontSize: "1rem",
          color: colors.neutral[800],
          background: colors.surface,
          outline: "none",
          minHeight: "48px",
          ...inputStyle,
        }}
        onChange={handleInputChange}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
      />

      {/* Chevron indicator */}
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          right: "0.6rem",
          top: "50%",
          transform: `translateY(-50%) rotate(${open ? "180deg" : "0deg"})`,
          transition: "transform 150ms ease",
          pointerEvents: "none",
          color: colors.neutral[400],
          fontSize: "0.75rem",
          lineHeight: 1,
        }}
      >
        ▾
      </span>

      {/* Listbox popup */}
      {open && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          style={{
            position: "absolute",
            top: "calc(100% + 0.25rem)",
            left: 0,
            right: 0,
            zIndex: 30,
            background: colors.surface,
            border: `1px solid ${colors.neutral[200]}`,
            borderRadius: borderRadius.md,
            boxShadow: "0 8px 24px rgba(0,0,0,0.12)",
            listStyle: "none",
            margin: 0,
            padding: "0.35rem",
            maxHeight: "280px",
            overflowY: "auto",
          }}
        >
          {matches.length === 0 ? (
            <li
              role="option"
              aria-selected={false}
              aria-disabled="true"
              style={{
                padding: "0.6rem 0.75rem",
                fontSize: "0.875rem",
                color: colors.neutral[400],
                fontStyle: "italic",
              }}
            >
              No results for &ldquo;{trimmed}&rdquo;
            </li>
          ) : (
            matches.map((opt, i) => (
              <li
                key={opt}
                id={`${listboxId}-option-${i}`}
                role="option"
                aria-selected={i === activeIndex || opt === value}
                onMouseDown={(e) => {
                  // Prevent input blur before commit fires.
                  e.preventDefault();
                  commit(opt);
                }}
                onMouseEnter={() => setActiveIndex(i)}
                style={{
                  padding: "0.5rem 0.6rem",
                  borderRadius: "0.375rem",
                  cursor: "pointer",
                  fontSize: "0.875rem",
                  background:
                    i === activeIndex
                      ? colors.primary[50]
                      : opt === value
                      ? colors.primary[50]
                      : "transparent",
                  color: colors.neutral[800],
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <Highlight text={opt} query={trimmed} />
                {opt === value && (
                  <span
                    aria-hidden="true"
                    style={{ color: colors.primary[600], fontWeight: 700, marginLeft: "0.5rem" }}
                  >
                    ✓
                  </span>
                )}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
