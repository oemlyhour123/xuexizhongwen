export interface SealStampProps {
  label: string;
  size?: 'sm' | 'md';
  animate?: boolean;
  variant?: 'solid' | 'outline';
  className?: string;
}

/**
 * Traditional cinnabar 印章 (chop) achievement mark. Use sparingly at genuine
 * milestones — completed sessions, demonstrated mastery, or high assessment scores.
 */
export function SealStamp({
  label,
  size = 'sm',
  animate = false,
  variant = 'outline',
  className = '',
}: SealStampProps) {
  const sizeClasses =
    size === 'md'
      ? 'px-2 py-0.5 text-xs tracking-[0.06em]'
      : 'px-1.5 py-[1px] text-xs leading-tight tracking-[0.04em]';

  const variantClasses =
    variant === 'solid'
      ? 'bg-[var(--seal-fill)] text-[var(--ink-on-fill)] border-[var(--seal-fill)]'
      : 'bg-[var(--seal-soft)] text-[var(--seal-text)] border-[var(--seal)]';

  return (
    <span
      className={`inline-flex items-center justify-center font-songti font-semibold rounded-[3px] border -rotate-3 select-none whitespace-nowrap ${sizeClasses} ${variantClasses} ${
        animate ? 'seal-stamp-animate' : ''
      } ${className}`}
    >
      {label}
    </span>
  );
}
