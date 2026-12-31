import { useEffect, useRef } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

const FOREGROUND_UPDATE_INTERVAL_MS = 60_000;

interface PwaUpdateBannerProps {
  /** Lift the banner above the Reader's floating audio pill so neither covers the other. */
  hasBottomPill?: boolean;
}

export function PwaUpdateBanner({ hasBottomPill = false }: PwaUpdateBannerProps) {
  const registrationRef = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const lastUpdateAt = useRef<number | null>(null);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      registrationRef.current = registration;
    },
  });

  useEffect(() => {
    const checkForUpdate = () => {
      const registration = registrationRef.current;
      if (!registration) return;
      const now = Date.now();
      if (lastUpdateAt.current !== null && now - lastUpdateAt.current < FOREGROUND_UPDATE_INTERVAL_MS) {
        return;
      }
      lastUpdateAt.current = now;
      void registration.update().catch(() => {});
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkForUpdate();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', checkForUpdate);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', checkForUpdate);
    };
  }, []);

  if (!needRefresh) return null;

  // Stack cleanly above any measured active study dock or floating accessory.
  // Never double-stack 5.25rem on top of an already-measured --floating-accessory-h.
  const bottomPosition = hasBottomPill
    ? 'bottom-[calc(var(--bottom-clearance)+var(--study-dock-h,0px)+max(var(--floating-accessory-h,0px),5.25rem)+var(--dock-gap))]'
    : 'bottom-[calc(var(--bottom-clearance)+var(--study-dock-h,0px)+var(--floating-accessory-h,0px)+var(--dock-gap))]';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed ${bottomPosition} right-[calc(var(--page-gutter)+var(--safe-right))] left-[calc(var(--main-left-offset)+var(--page-gutter))] sm:left-auto w-auto sm:w-full max-w-[min(24rem,calc(100vw-var(--main-left-offset)-var(--safe-right)-2rem))] z-[var(--z-notice)] rounded-[16px] bg-[var(--surface-raised)] text-[var(--ink)] shadow-[var(--shadow-popover)] border border-[var(--border)] px-4 py-3 flex items-center gap-3 text-[0.8125rem] kb-open:hidden immersive:hidden toast-enter`}
    >
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-[var(--ink)]">Update available</div>
        <div className="text-xs text-[var(--ink-muted)] mt-0.5 leading-snug">
          Reload when ready to use the latest offline build.
        </div>
      </div>
      <button
        type="button"
        onClick={() => void updateServiceWorker(true)}
        className="min-h-[44px] px-3.5 inline-flex items-center gap-1.5 rounded-[10px] bg-[var(--accent-fill)] text-[var(--ink-on-fill)] hover:bg-[var(--accent-hover)] text-xs font-semibold shrink-0 cursor-pointer"
      >
        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
        Update
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        className="min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center rounded-[10px] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] shrink-0 cursor-pointer"
        aria-label="Dismiss update notification"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
