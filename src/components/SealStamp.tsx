export interface SealStampProps {
  label: string;
  size?: 'sm' | 'md';
  animate?: boolean;
  variant?: 'solid' | 'outline';
  className?: string;
}

/**
 * Traditional cinnabar 印章 (chop) badge for mastered lessons, milestones, and
 * editorial book accents.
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
      ? 'px-2 py-0.5 text-xs tracking-[0.08em]'
      : 'px-1.5 py-[1px] text-[0.6875rem] leading-tight tracking-[0.06em]';

  const variantClasses =
    variant === 'solid'
      ? 'bg-[var(--seal-fill)] text-white border-[var(--seal-fill)] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.38)]'
      : 'bg-[var(--seal-soft)] text-[var(--seal-text)] border-[var(--seal)] shadow-[inset_0_0_0_1px_rgba(184,59,40,0.18)]';

  return (
    <span
      className={`inline-flex items-center justify-center font-songti font-semibold rounded-[3px] border -rotate-2 select-none whitespace-nowrap ${sizeClasses} ${variantClasses} ${
        animate ? 'seal-stamp-animate' : ''
      } ${className}`}
    >
      {label}
    </span>
  );
}
