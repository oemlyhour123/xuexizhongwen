import type { InputHTMLAttributes, ReactNode } from 'react';

export interface FieldProps {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  className?: string;
  children: ReactNode;
}

export function Field({ id, label, hint, error, className = '', children }: FieldProps) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <label htmlFor={id} className="block text-[0.8125rem] font-medium text-[var(--ink)]">
        {label}
      </label>
      {children}
      {error ? (
        <p
          id={`${id}-error`}
          role="alert"
          className="text-xs font-medium text-[var(--danger-text)] leading-snug"
        >
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="text-xs text-[var(--ink-muted)] leading-snug">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export function TextInput({ hasError = false, className = '', ...rest }: TextInputProps) {
  return (
    <input
      aria-invalid={hasError || rest['aria-invalid']}
      className={`w-full min-h-[44px] px-3 py-2 rounded-[10px] bg-[var(--surface)] text-[var(--ink)] text-base border transition-colors duration-[var(--dur-fast)] placeholder:text-[var(--ink-muted)]/75 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--focus-ring)] ${
        hasError
          ? 'border-[var(--danger-fill)]'
          : 'border-[var(--border)] hover:border-[var(--border-strong)]'
      } ${className}`}
      {...rest}
    />
  );
}
