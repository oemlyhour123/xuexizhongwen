import { MoreHorizontal } from 'lucide-react';
import type { MouseEvent, RefObject } from 'react';
import { buildAppPath, type AppTab } from '../../lib/router.ts';
import type { BookId } from '../../types/curriculum.ts';
import { PRIMARY_MOBILE_TABS } from './navConfig.ts';

export interface MobileTabBarProps {
  navRef: RefObject<HTMLElement | null>;
  activeTab: AppTab;
  activeBookId: BookId;
  activeLessonId?: string;
  dueCount: number;
  moreOpen: boolean;
  isMoreActive: boolean;
  onNavClick: (tab: AppTab) => (e: MouseEvent<HTMLAnchorElement>) => void;
  onCloseMore: () => void;
  onToggleMore: () => void;
}

export function MobileTabBar({
  navRef,
  activeTab,
  activeBookId,
  activeLessonId,
  dueCount,
  moreOpen,
  isMoreActive,
  onNavClick,
  onCloseMore,
  onToggleMore,
}: MobileTabBarProps) {
  const badgeLabel = dueCount > 99 ? '99+' : String(dueCount);

  return (
    <nav
      ref={navRef}
      aria-label="Primary mobile navigation"
      className="shell-desktop:hidden kb-open:hidden fixed bottom-0 inset-x-0 z-[var(--z-shell)] pb-safe pl-[var(--safe-left)] pr-[var(--safe-right)] studio-glass border-t border-[var(--divider)] grid grid-cols-5"
    >
      {PRIMARY_MOBILE_TABS.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.tab;
        const showDueBadge = item.tab === 'review' && dueCount > 0;

        return (
          <a
            key={item.tab}
            href={buildAppPath({
              tab: item.tab,
              bookId: activeBookId,
              ...(activeLessonId && (item.tab === 'reader' || item.tab === 'hanzi')
                ? { lessonId: activeLessonId }
                : {}),
            })}
            onClick={(e) => {
              onCloseMore();
              onNavClick(item.tab)(e);
            }}
            aria-label={`${item.label} · ${item.zh}${showDueBadge ? ` (${dueCount} due)` : ''}`}
            aria-current={active ? 'page' : undefined}
            className={`relative flex flex-col items-center justify-center gap-1 py-1.5 min-h-[52px] text-xs leading-none transition-colors ${
              active
                ? 'text-[var(--accent-text)] font-semibold'
                : 'text-[var(--ink-muted)] font-medium'
            }`}
          >
            {active && (
              <span
                aria-hidden="true"
                className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[3px] rounded-b-full bg-[var(--accent)]"
              />
            )}
            <span className="relative inline-flex items-center justify-center">
              <Icon
                className="w-[21px] h-[21px]"
                strokeWidth={active ? 2.1 : 1.6}
                aria-hidden="true"
              />
              {showDueBadge && (
                <span
                  className="absolute -top-1.5 -right-3 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent)] text-xs leading-none font-mono tabular-nums flex items-center justify-center"
                  aria-hidden="true"
                >
                  {badgeLabel}
                </span>
              )}
            </span>
            <span>{item.label}</span>
          </a>
        );
      })}

      <button
        type="button"
        onClick={onToggleMore}
        aria-label="More · 更多"
        aria-expanded={moreOpen}
        className={`relative flex flex-col items-center justify-center gap-1 py-1.5 min-h-[52px] text-xs leading-none transition-colors cursor-pointer ${
          isMoreActive
            ? 'text-[var(--accent-text)] font-semibold'
            : 'text-[var(--ink-muted)] font-medium'
        }`}
      >
        {isMoreActive && (
          <span
            aria-hidden="true"
            className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[3px] rounded-b-full bg-[var(--accent)]"
          />
        )}
        <MoreHorizontal
          className="w-[21px] h-[21px]"
          strokeWidth={isMoreActive ? 2.1 : 1.6}
          aria-hidden="true"
        />
        <span>More</span>
      </button>
    </nav>
  );
}
