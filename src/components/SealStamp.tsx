import { formatScript, type ScriptMode } from '../lib/scriptConverter.ts';

export interface SealStampProps {
  label: string;
  size?: 'sm' | 'md';
  animate?: boolean;
  variant?: 'solid' | 'outline';
  className?: string;
  /** Optional script preference; converts the displayed label when provided. */
  scriptMode?: ScriptMode;
  /** Optional plain-language label announced instead of the Chinese seal text. */
  ariaLabel?: string;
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
  scriptMode,
  ariaLabel,
}: SealStampProps) {
  const displayLabel = scriptMode ? formatScript(label, scriptMode) : label;
  const sizeClasses =
    size === 'md'
      ? 'px-2 py-0.5 text-xs tracking-normal'
      : 'px-1.5 py-[1px] text-xs leading-tight tracking-normal';

  const variantClasses =
    variant === 'solid'
      ? 'bg-[var(--seal-fill)] text-[var(--ink-on-fill)] border-[var(--seal-fill)]'
      : 'bg-[var(--seal-soft)] text-[var(--seal-text)] border-[var(--seal)]';

  return (
    <span
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
      lang={scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans'}
      className={`inline-flex items-center justify-center font-songti font-semibold rounded-[3px] border -rotate-3 select-none whitespace-nowrap tracking-normal ${sizeClasses} ${variantClasses} ${
        animate ? 'seal-stamp-animate motion-reduce:animate-none' : ''
      } ${className}`}
    >
      {displayLabel}
    </span>
  );
}
