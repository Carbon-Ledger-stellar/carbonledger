'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export interface DatePickerProps {
  /** Selected date as YYYY-MM-DD, or '' when empty. */
  value: string;
  onChange: (value: string) => void;
  label?: string;
  id?: string;
  disabled?: boolean;
  min?: string;
  max?: string;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function toIso(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Parses a strict YYYY-MM-DD string into a local Date, or null when invalid. */
export function parseIsoDate(value: string): Date | null {
  if (!ISO_DATE.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    return null;
  }
  return date;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

/** Builds the 6x7 day grid for a month, including leading/trailing days. */
function buildMonthGrid(month: Date): Date[] {
  const first = startOfMonth(month);
  const gridStart = addDays(first, -first.getDay());
  return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
}

export function DatePicker({
  value,
  onChange,
  label = 'Date',
  id,
  disabled = false,
  min,
  max,
}: DatePickerProps) {
  const generatedId = useId();
  const inputId = id ?? `${generatedId}-input`;
  const dialogId = `${generatedId}-dialog`;

  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState<Date>(() => startOfMonth(parseIsoDate(value) ?? new Date()));
  const [activeDate, setActiveDate] = useState<Date>(() => parseIsoDate(value) ?? new Date());

  const inputRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLTableElement>(null);
  const shouldFocusGrid = useRef(false);

  useEffect(() => {
    setText(value);
    const parsed = parseIsoDate(value);
    if (parsed) {
      setActiveDate(parsed);
      setViewMonth(startOfMonth(parsed));
    }
  }, [value]);

  const days = useMemo(() => buildMonthGrid(viewMonth), [viewMonth]);
  const selectedIso = value;
  const activeIso = toIso(activeDate);

  const isDisabledDay = useCallback(
    (date: Date) => {
      const iso = toIso(date);
      if (min && iso < min) return true;
      if (max && iso > max) return true;
      return false;
    },
    [min, max],
  );

  const commit = useCallback(
    (date: Date) => {
      const iso = toIso(date);
      setText(iso);
      onChange(iso);
      setOpen(false);
      inputRef.current?.focus();
    },
    [onChange],
  );

  const openPopup = useCallback(() => {
    if (disabled) return;
    const parsed = parseIsoDate(text) ?? parseIsoDate(value) ?? new Date();
    setActiveDate(parsed);
    setViewMonth(startOfMonth(parsed));
    setOpen(true);
    shouldFocusGrid.current = true;
  }, [disabled, text, value]);

  useEffect(() => {
    if (open && shouldFocusGrid.current) {
      shouldFocusGrid.current = false;
      gridRef.current?.focus();
    }
  }, [open]);

  const moveActive = useCallback(
    (next: Date) => {
      setActiveDate(next);
      if (next.getMonth() !== viewMonth.getMonth() || next.getFullYear() !== viewMonth.getFullYear()) {
        setViewMonth(startOfMonth(next));
      }
    },
    [viewMonth],
  );

  const handleInputChange = (raw: string) => {
    setText(raw);
    const parsed = parseIsoDate(raw);
    if (parsed) {
      setActiveDate(parsed);
      setViewMonth(startOfMonth(parsed));
      onChange(raw);
    } else if (raw === '') {
      onChange('');
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openPopup();
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLTableElement>) => {
    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        moveActive(addDays(activeDate, -1));
        break;
      case 'ArrowRight':
        e.preventDefault();
        moveActive(addDays(activeDate, 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        moveActive(addDays(activeDate, -7));
        break;
      case 'ArrowDown':
        e.preventDefault();
        moveActive(addDays(activeDate, 7));
        break;
      case 'Home':
        e.preventDefault();
        moveActive(addDays(activeDate, -activeDate.getDay()));
        break;
      case 'End':
        e.preventDefault();
        moveActive(addDays(activeDate, 6 - activeDate.getDay()));
        break;
      case 'PageUp':
        e.preventDefault();
        moveActive(addMonths(activeDate, -1));
        break;
      case 'PageDown':
        e.preventDefault();
        moveActive(addMonths(activeDate, 1));
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (!isDisabledDay(activeDate)) commit(activeDate);
        break;
      case 'Escape':
        e.preventDefault();
        setOpen(false);
        inputRef.current?.focus();
        break;
      default:
        break;
    }
  };

  const monthLabel = viewMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return (
    <div className="date-picker">
      <label htmlFor={inputId}>{label}</label>
      <input
        ref={inputRef}
        id={inputId}
        type="text"
        inputMode="numeric"
        placeholder="YYYY-MM-DD"
        autoComplete="off"
        value={text}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        onChange={(e) => handleInputChange(e.target.value)}
        onKeyDown={handleInputKeyDown}
        onClick={() => !open && openPopup()}
      />

      {open && (
        <div id={dialogId} role="dialog" aria-modal="false" aria-label={`${label} calendar`}>
          <div className="date-picker__header">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => setViewMonth(addMonths(viewMonth, -1))}
            >
              ‹
            </button>
            <span aria-live="polite">{monthLabel}</span>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => setViewMonth(addMonths(viewMonth, 1))}
            >
              ›
            </button>
          </div>

          <table
            ref={gridRef}
            role="grid"
            tabIndex={0}
            aria-label={monthLabel}
            aria-activedescendant={`${generatedId}-day-${activeIso}`}
            onKeyDown={handleGridKeyDown}
          >
            <thead>
              <tr role="row">
                {WEEKDAYS.map((day) => (
                  <th key={day} role="columnheader" scope="col" abbr={day}>
                    {day}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 6 }, (_, week) => (
                <tr key={week} role="row">
                  {days.slice(week * 7, week * 7 + 7).map((date) => {
                    const iso = toIso(date);
                    const outside = date.getMonth() !== viewMonth.getMonth();
                    const selected = iso === selectedIso;
                    const active = iso === activeIso;
                    const dayDisabled = isDisabledDay(date);
                    return (
                      <td
                        key={iso}
                        role="gridcell"
                        id={`${generatedId}-day-${iso}`}
                        aria-selected={selected}
                        aria-current={selected ? 'date' : undefined}
                        aria-disabled={dayDisabled || undefined}
                        data-outside={outside || undefined}
                        data-active={active || undefined}
                        onClick={() => !dayDisabled && commit(date)}
                      >
                        {date.getDate()}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default DatePicker;
