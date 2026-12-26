import type { HTMLAttributes, ReactNode } from 'react';

export interface StudySurfaceProps extends HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
  elevated?: boolean;
  children: ReactNode;
}

const PADDING_CLASSES: Record<NonNullable<StudySurfaceProps['padding']>, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

/**
 * Primary opaque study sheet. Use selectively for active exercises, flashcards,
 * reading sheets, and primary cards — avoid nesting StudySurface inside StudySurface.
 */
export function StudySurface({
  padding = 'md',
  elevated = false,
  className = '',
  children,
  ...rest
}: StudySurfaceProps) {
  return (
    <div
      className={`rounded-[18px] bg-[var(--surface)] border border-[var(--border)] ${
        elevated ? 'editorial-sheet' : ''
      } ${PADDING_CLASSES[padding]} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
