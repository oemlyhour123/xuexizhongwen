import { useEffect, useRef, type ReactNode } from 'react';

export interface ActionDockProps {
  /** Accessible name for the floating dock landmark/region. */
  ariaLabel?: string;
  /** Render as sticky inside its container or fixed above bottom chrome. */
  position?: 'fixed' | 'sticky';
  /** Maximum inner width class (defaults to match workspace). */
  maxWidthClass?: string;
  /** Publish live rendered height to `--study-dock-h` so notices stack above it. */
  measureHeight?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Shared persistent study dock with safe-area, keyboard, and ResizeObserver
 * height measurement (`--study-dock-h`). Only one active ActionDock per page
 * should publish `--study-dock-h`.
 */
export function ActionDock({
  ariaLabel,
  position = 'fixed',
  maxWidthClass = 'max-w-[760px] xl:max-w-[1120px]',
  measureHeight = true,
  className = '',
  children,
}: ActionDockProps) {
  const dockRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!measureHeight || typeof document === 'undefined') return;
    const el = dockRef.current;
    const root = document.documentElement;
    if (!el) return;

    const sync = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) {
        root.style.setProperty('--study-dock-h', `${Math.ceil(h)}px`);
      } else {
        root.style.setProperty('--study-dock-h', '0px');
      }
    };

    sync();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(sync);
      observer.observe(el);
    }
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      root.style.removeProperty('--study-dock-h');
    };
  }, [measureHeight]);

  const positionClasses =
    position === 'fixed'
      ? 'fixed z-[var(--z-dock)] left-[calc(var(--main-left-offset)+var(--page-gutter))] right-[calc(var(--safe-right)+var(--page-gutter))] bottom-[calc(var(--bottom-clearance)+var(--dock-gap))] pointer-events-none flex justify-center'
      : 'sticky z-[var(--z-dock)] bottom-[calc(var(--bottom-clearance)+var(--dock-gap))] pointer-events-none flex justify-center';

  return (
    <div
      data-study-dock="true"
      role={ariaLabel ? 'region' : undefined}
      aria-label={ariaLabel}
      className={`${positionClasses} ${className}`}
    >
      <div
        ref={dockRef}
        className={`pointer-events-auto w-full ${maxWidthClass} rounded-[20px] studio-glass-pill border border-[var(--border)] px-3 py-2.5 sm:px-4 sm:py-3`}
      >
        {children}
      </div>
    </div>
  );
}
