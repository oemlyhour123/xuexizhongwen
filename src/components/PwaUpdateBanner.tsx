import { RefreshCw, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

export function PwaUpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-5 right-4 z-50 max-w-sm rounded-2xl bg-[var(--ink)] text-[var(--bg)] shadow-[var(--shadow-popover)] border border-[var(--border)] px-4 py-3 flex items-center gap-3 text-xs"
    >
      <div className="flex-1">
        <div className="font-semibold">Update ready for offline cache</div>
        <div className="opacity-80 mt-0.5">Reload to get the latest study studio build.</div>
      </div>
      <button
        type="button"
        onClick={() => void updateServiceWorker(true)}
        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--seal-fill)] text-white font-semibold shrink-0"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        Update
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        className="p-1.5 rounded-lg opacity-75 hover:opacity-100"
        aria-label="Dismiss update notification"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
