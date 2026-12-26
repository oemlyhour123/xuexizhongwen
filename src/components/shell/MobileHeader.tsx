import { Settings } from 'lucide-react';
import type { RefObject } from 'react';
import type { AppTab } from '../../lib/router.ts';
import { getDestinationTitle } from './navConfig.ts';

export interface MobileHeaderProps {
  headerRef: RefObject<HTMLElement | null>;
  activeTab: AppTab;
  onOpenSettings: () => void;
}

export function MobileHeader({ headerRef, activeTab, onOpenSettings }: MobileHeaderProps) {
  const title = getDestinationTitle(activeTab);

  return (
    <header
      ref={headerRef}
      className="shell-desktop:hidden sticky top-0 z-[var(--z-shell)] pt-safe pb-2.5 pl-[calc(1rem+var(--safe-left))] pr-[calc(1rem+var(--safe-right))] bg-[var(--glass-bg-strong)] backdrop-blur-xl backdrop-saturate-[180%] border-b border-[var(--divider)] flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          lang="zh-Hans"
          aria-hidden="true"
          className="w-7 h-7 shrink-0 rounded-[4px] bg-[var(--seal-fill)] text-[var(--ink-on-fill)] flex items-center justify-center font-songti text-base font-semibold leading-none select-none"
        >
          文
        </div>
        <span className="text-[1.0625rem] font-semibold text-[var(--ink)] truncate">{title}</span>
      </div>
      <button
        type="button"
        onClick={onOpenSettings}
        className="min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center rounded-[10px] text-[var(--ink-secondary-text)] hover:bg-[var(--ink)]/[0.05] hover:text-[var(--ink)] shrink-0 cursor-pointer"
        aria-label="Open settings"
      >
        <Settings className="w-5 h-5" />
      </button>
    </header>
  );
}
