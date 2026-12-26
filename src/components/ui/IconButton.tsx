import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type IconButtonVariant = 'quiet' | 'secondary' | 'primary' | 'danger';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  label: string;
  variant?: IconButtonVariant;
  active?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<IconButtonVariant, string> = {
  quiet:
    'bg-transparent text-[var(--ink-muted)] border border-transparent hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] disabled:text-[var(--ink-muted)]',
  secondary:
    'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] disabled:bg-[var(--surface-muted)] disabled:text-[var(--ink-muted)]',
  primary:
    'bg-[var(--accent-fill)] text-[var(--ink-on-fill)] border border-transparent hover:bg-[var(--accent-hover)] disabled:bg-[var(--surface-muted)] disabled:text-[var(--ink-muted)]',
  danger:
    'bg-[var(--danger-soft)] text-[var(--danger-text)] border border-transparent hover:bg-[var(--danger-fill)] hover:text-[var(--ink-on-fill)] disabled:bg-[var(--surface-muted)] disabled:text-[var(--ink-muted)]',
};

export function IconButton({
  label,
  variant = 'quiet',
  active = false,
  className = '',
  type = 'button',
  children,
  ...rest
}: IconButtonProps) {
  const activeClasses = active
    ? 'bg-[var(--surface-selected)] text-[var(--accent-text)] border-[var(--accent)]/35'
    : VARIANT_CLASSES[variant];

  return (
    <button
      type={type}
      aria-label={label}
      aria-pressed={active ? true : rest['aria-pressed']}
      className={`inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-[10px] shrink-0 cursor-pointer disabled:cursor-not-allowed transition-[background-color,border-color,color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[var(--focus-ring)] ${activeClasses} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
