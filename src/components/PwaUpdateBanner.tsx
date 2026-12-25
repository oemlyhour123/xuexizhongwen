import { RefreshCw, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

interface PwaUpdateBannerProps {
  /** Lift the banner above the Reader's floating audio pill so neither covers the other. */
  hasBottomPill?: boolean;
}

export function PwaUpdateBanner({ hasBottomPill = false }: PwaUpdateBannerProps) {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) return null;

  const bottomPosition = hasBottomPill
    ? 'bottom-[calc(var(--mobile-nav-h)+var(--floating-accessory-h,0px)+5.25rem)] shell-desktop:bottom-[calc(5.75rem+var(--floating-accessory-h,0px)+var(--safe-bottom))]'
    : 'bottom-[calc(var(--mobile-nav-h)+var(--floating-accessory-h,0px)+0.75rem)] shell-desktop:bottom-[calc(1.25rem+var(--floating-accessory-h,0px)+var(--safe-bottom))]';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed ${bottomPosition} right-[calc(1rem+var(--safe-right))] left-[calc(var(--main-left-offset)+1rem)] sm:left-auto max-w-[min(24rem,calc(100vw-var(--main-left-offset)-var(--safe-right)-2rem))] z-50 rounded-2xl bg-[var(--ink)] text-[var(--bg)] shadow-[var(--shadow-popover)] border border-[var(--border)] px-4 py-3 flex items-center gap-3 text-xs kb-open:hidden immersive:hidden toast-enter`}
    >
      <div className="flex-1">
        <div className="font-semibold">Update ready for offline cache</div>
        <div className="opacity-80 mt-0.5">Reload to get the latest study studio build.</div>
      </div>
      <button
        type="button"
        onClick={() => void updateServiceWorker(true)}
        className="min-h-[44px] px-3.5 inline-flex items-center gap-1 rounded-lg bg-[var(--seal-fill)] text-white font-semibold shrink-0"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        Update
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg opacity-75 hover:opacity-100 shrink-0"
        aria-label="Dismiss update notification"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
