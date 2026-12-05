'use client';

import { useState, type ClipboardEvent, type SyntheticEvent } from 'react';
import { splitOtpDigits } from '@/lib/design-vocabulary';

type OtpCodeInputProps = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  describedBy?: string;
  invalid?: boolean;
  autoFocus?: boolean;
  readOnly?: boolean;
  className?: string;
};

export default function OtpCodeInput({
  id,
  value,
  onChange,
  describedBy,
  invalid,
  autoFocus,
  readOnly,
  className = '',
}: OtpCodeInputProps) {
  const [selection, setSelection] = useState({ start: value.length, end: value.length });
  const digits = splitOtpDigits(value);

  function syncSelection(event: SyntheticEvent<HTMLInputElement>) {
    const { selectionStart, selectionEnd } = event.currentTarget;
    setSelection({ start: selectionStart ?? value.length, end: selectionEnd ?? value.length });
  }

  function pasteCode(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = splitOtpDigits(event.clipboardData.getData('text')).join('');
    if (readOnly || pasted.length !== digits.length) return;
    event.preventDefault();
    onChange(pasted);
    setSelection({ start: pasted.length, end: pasted.length });
  }

  return (
    <div className={`dv-otp-input ${className}`}>
      <div aria-hidden="true" className="dv-otp-cluster">
        {digits.map((digit, index) => (
          <span
            key={index}
            className="dv-otp-cell"
            data-active={selection.start === selection.end && index === Math.min(selection.start, digits.length - 1) ? '' : undefined}
            data-selected={index >= selection.start && index < selection.end ? '' : undefined}
          >
            {digit}
          </span>
        ))}
      </div>
      <input
        id={id}
        type="text"
        className="dv-otp-control"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        readOnly={readOnly}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        pattern="[0-9]{6}"
        value={value}
        onChange={(event) => {
          const { value: rawValue, selectionStart } = event.currentTarget;
          const next = splitOtpDigits(rawValue).join('');
          const caret = splitOtpDigits(rawValue.slice(0, selectionStart ?? rawValue.length)).join('').length;
          onChange(next);
          setSelection({ start: caret, end: caret });
        }}
        onSelect={syncSelection}
        onFocus={syncSelection}
        onPaste={pasteCode}
      />
    </div>
  );
}
