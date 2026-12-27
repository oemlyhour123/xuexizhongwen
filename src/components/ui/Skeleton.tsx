import type { HTMLAttributes } from 'react';

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  /** Render as a circle (avatars, seal medallions) instead of a rounded rectangle. */
  circle?: boolean;
}

export function Skeleton({ circle = false, className = '', ...rest }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`skeleton-shimmer ${
        circle ? 'rounded-full' : 'rounded-[var(--radius-sm)]'
      } ${className}`}
      {...rest}
    />
  );
}
