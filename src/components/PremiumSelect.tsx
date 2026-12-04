'use client';

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type InvalidEvent } from 'react';

import { Sheet } from '@/components/Sheet';

import styles from './PremiumSelect.module.css';

// Server rendering uses false; hydration switches to the client-only enhanced control.
const subscribeToHydration = () => () => {};
const getClientHydrationSnapshot = () => true;
const getServerHydrationSnapshot = () => false;

/** Keep the native control and its form-reset default in sync with the enhanced control. */
function updateNativeSelect(select: HTMLSelectElement, next: string): void {
  select.value = next;
  for (const option of select.options) option.defaultSelected = option.value === next;
}

export interface PremiumSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  meta?: string;
}

interface PremiumSelectProps {
  id?: string;
  name: string;
  value?: string;
  defaultValue?: string;
  options: readonly PremiumSelectOption[];
  placeholder: string;
  title?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  required?: boolean;
  autoComplete?: string;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  className?: string;
  onChange?: (value: string) => void;
}

export function PremiumSelect({
  id: providedId,
  name,
  value: controlledValue,
  defaultValue = '',
  options,
  placeholder,
  title = placeholder,
  searchPlaceholder = 'Search options…',
  disabled = false,
  required = false,
  autoComplete,
  ariaInvalid = false,
  ariaDescribedBy,
  className,
  onChange,
}: PremiumSelectProps) {
  const generatedId = useId();
  const id = providedId ?? `premium-select-${generatedId}`;
  const enhanced = useSyncExternalStore(
    subscribeToHydration,
    getClientHydrationSnapshot,
    getServerHydrationSnapshot,
  );
  const [open, setOpen] = useState(false);
  const [internalValue, setInternalValue] = useState(controlledValue ?? defaultValue);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const checkedInitialNativeValue = useRef(false);

  const selectedValue = controlledValue ?? internalValue;
  const selectedOption = options.find((option) => option.value === selectedValue);
  const filteredOptions = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return options;
    return options.filter((option) =>
      `${option.label} ${option.meta ?? ''}`.toLocaleLowerCase().includes(needle),
    );
  }, [options, query]);


  // Keep the latest callback without making it an effect dependency: some
  // parents pass an inline handler that changes identity every render.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (controlledValue === undefined) return;

    const select = selectRef.current;

    // Inspect the native value exactly once, after initial hydration. A user
    // may have changed the server-rendered select before the JS arrived; adopt
    // that choice rather than restoring the stale server value over it.
    if (!checkedInitialNativeValue.current) {
      checkedInitialNativeValue.current = true;
      const nativeValue = select?.value ?? '';
      if (nativeValue && nativeValue !== controlledValue) {
        setInternalValue(nativeValue);
        onChangeRef.current?.(nativeValue);
        return;
      }
    }

    // Later parent updates are authoritative. Keep the real control in sync
    // with the controlled value as well as setting the form-reset default.
    // The default needs pinning even when the value already matches: a
    // choice that originated on the native control arrives here with the
    // value already set but the placeholder still marked default.
    setInternalValue(controlledValue);
    if (select) {
      const pinned = [...select.options].find((option) => option.defaultSelected)?.value ?? '';
      if (select.value !== controlledValue || pinned !== controlledValue) {
        updateNativeSelect(select, controlledValue);
      }
    }
  }, [controlledValue]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const selectValue = (next: string) => {
    setInternalValue(next);
    const select = selectRef.current;
    if (select) updateNativeSelect(select, next);
    onChange?.(next);
    setQuery('');
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const handleInvalid = (event: InvalidEvent<HTMLSelectElement>) => {
    event.preventDefault();
    triggerRef.current?.focus();
    setOpen(true);
  };

  return (
    <div className={`${styles.root} ${enhanced ? styles.enhanced : ''}${className ? ` ${className}` : ''}`}>
      {/* Keep the native control progressive-enhancement friendly. The custom
          sheet writes both .value and defaultSelected; defaultValue updates do
          not erase a choice made before React hydrates this page. */}
      <select
        ref={selectRef}
        className={styles.native}
        id={id}
        name={name}
        defaultValue={selectedValue}
        autoComplete={autoComplete}
        required={required}
        disabled={disabled}
        aria-invalid={ariaInvalid || undefined}
        aria-describedby={ariaDescribedBy}
        onChange={(event) => {
          const next = event.target.value;
          // A choice made on the native control itself (keyboard, assistive
          // tech, or before the enhanced sheet is used) must pin the
          // form-reset default too — otherwise a form reset silently
          // restores the placeholder over the customer's choice.
          updateNativeSelect(event.target, next);
          setInternalValue(next);
          onChange?.(next);
        }}
        onInvalid={handleInvalid}
      >
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>

      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-sheet`}
        aria-label={selectedOption ? `${title}: ${selectedOption.label}` : title}
        aria-describedby={ariaDescribedBy}
        onClick={() => setOpen(true)}
      >
        <span className={styles.triggerCopy}>
          <span className={`${styles.value} ${!selectedOption ? styles.placeholder : ''}`}>
            {selectedOption?.label ?? placeholder}
          </span>
          {selectedOption?.meta ? <span className={styles.meta}>{selectedOption.meta}</span> : null}
        </span>
        <span className={styles.chevron} aria-hidden="true">
          <svg viewBox="0 0 20 20" fill="none">
            <path
              d="m5 7.5 5 5 5-5"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </button>

      {enhanced ? (
        <div id={`${id}-sheet`}>
          <Sheet
            open={open}
            onClose={() => {
              setOpen(false);
              setQuery('');
            }}
            title={title}
            variant="adaptive"
          >
            <div className={styles.sheetIntro}>
              <span>{options.length} options</span>
              {selectedOption ? (
                <strong>{selectedOption.label} selected</strong>
              ) : (
                <span>Choose one to continue</span>
              )}
            </div>

            <label className={styles.search}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path
                  d="m16 16 4.5 4.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
              <span className="uk-visually-hidden">Search {title}</span>
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={searchPlaceholder}
                type="search"
                enterKeyHint="search"
                autoComplete="off"
              />
              {query ? (
                <button
                  type="button"
                  className={styles.clearSearch}
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                >
                  ×
                </button>
              ) : null}
            </label>

            <div className={styles.options} role="group" aria-label={title}>
              {filteredOptions.length ? (
                filteredOptions.map((option) => {
                  const selected = option.value === selectedValue;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      className={styles.option}
                      aria-pressed={selected}
                      aria-disabled={option.disabled || undefined}
                      disabled={option.disabled}
                      onClick={() => selectValue(option.value)}
                    >
                      <span className={styles.optionMark} aria-hidden="true">
                        {selected ? (
                          <svg viewBox="0 0 20 20" fill="none">
                            <circle cx="10" cy="10" r="9" fill="currentColor" />
                            <path
                              d="m6 10 2.4 2.4L14.5 7"
                              stroke="var(--uk-on-dark)"
                              strokeWidth="1.7"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        ) : (
                          <span />
                        )}
                      </span>
                      <span className={styles.optionText}>
                        <strong>{option.label}</strong>
                        {option.meta ? <small>{option.meta}</small> : null}
                      </span>
                      <span className={styles.optionArrow} aria-hidden="true">
                        ›
                      </span>
                    </button>
                  );
                })
              ) : (
                <div className={styles.empty}>No options match “{query}”.</div>
              )}
            </div>
          </Sheet>
        </div>
      ) : null}
    </div>
  );
}
