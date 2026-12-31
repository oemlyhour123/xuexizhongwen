import { Loader2 } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>;
  variant?: ButtonVariant;
  size?: ButtonSize;
  busy?: boolean;
  busyLabel?: string;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--accent-fill)] text-[var(--ink-on-fill)] border border-transparent hover:bg-[var(--accent-hover)] active:bg-[var(--accent-pressed)] disabled:bg-[var(--surface-muted)] disabled:text-[var(--ink-muted)] disabled:border-[var(--border)]',
  secondary:
    'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] active:bg-[var(--surface-muted)] disabled:bg-[var(--surface-muted)] disabled:text-[var(--ink-muted)] disabled:border-[var(--divider)]',
  quiet:
    'bg-transparent text-[var(--ink)] border border-transparent hover:bg-[var(--surface-muted)] active:bg-[var(--surface-muted)] disabled:text-[var(--ink-muted)]',
  danger:
    'bg-[var(--danger-fill)] text-[var(--ink-on-fill)] border border-transparent hover:bg-[color-mix(in_srgb,var(--danger-fill)_88%,var(--ink))] active:bg-[color-mix(in_srgb,var(--danger-fill)_78%,var(--ink))] disabled:bg-[var(--surface-muted)] disabled:text-[var(--ink-muted)] disabled:border-[var(--border)]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[44px] px-3.5 text-sm gap-1.5 rounded-[10px]',
  md: 'min-h-[48px] px-4 text-[0.9375rem] gap-2 rounded-[12px]',
  lg: 'min-h-[52px] px-5 text-base gap-2 rounded-[12px]',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  busy = false,
  busyLabel,
  leadingIcon,
  trailingIcon,
  fullWidth = false,
  disabled,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || busy;

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={busy || undefined}
      className={`inline-flex items-center justify-center font-semibold leading-none whitespace-nowrap select-none cursor-pointer disabled:cursor-not-allowed transition-[background-color,border-color,color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[var(--focus-ring)] ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {busy ? (
        <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
      ) : (
        leadingIcon && (
          <span className="inline-flex items-center shrink-0" aria-hidden="true">
            {leadingIcon}
          </span>
        )
      )}
      <span>{busy && busyLabel ? busyLabel : children}</span>
      {!busy && trailingIcon && (
        <span className="inline-flex items-center shrink-0" aria-hidden="true">
          {trailingIcon}
        </span>
      )}
    </button>
  );
}
