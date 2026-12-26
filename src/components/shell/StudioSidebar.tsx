import { Check, PanelLeftClose, PanelLeftOpen, Settings } from 'lucide-react';
import type { MouseEvent } from 'react';
import { buildAppPath, type AppTab } from '../../lib/router.ts';
import { STUDIO_NAV_ITEMS, type SyncPresentation } from './navConfig.ts';

export interface StudioSidebarProps {
  activeTab: AppTab;
  dueCount: number;
  collapsed: boolean;
  syncPres: SyncPresentation;
  syncDetailText: string;
  onToggleCollapsed: () => void;
  onNavClick: (tab: AppTab) => (e: MouseEvent<HTMLAnchorElement>) => void;
  onOpenSettings: (sectionId?: string) => void;
}

export function StudioSidebar({
  activeTab,
  dueCount,
  collapsed,
  syncPres,
  syncDetailText,
  onToggleCollapsed,
  onNavClick,
  onOpenSettings,
}: StudioSidebarProps) {
  const primaryItems = STUDIO_NAV_ITEMS.filter((i) => i.group === 'primary');
  const toolItems = STUDIO_NAV_ITEMS.filter((i) => i.group === 'tools');

  const renderItem = (item: (typeof STUDIO_NAV_ITEMS)[number], idx: number) => {
    const Icon = item.icon;
    const active = activeTab === item.id;
    const dueBadge = item.id === 'review' && dueCount > 0;
    const badgeLabel = dueCount > 99 ? '99+' : String(dueCount);

    return (
      <a
        key={item.id}
        href={buildAppPath({ tab: item.id, bookId: 'b5' })}
        onClick={onNavClick(item.id)}
        aria-current={active ? 'page' : undefined}
        aria-keyshortcuts={`Meta+${idx + 1}`}
        aria-label={`${item.label}${dueBadge ? ` (${dueCount} due)` : ''}`}
        title={collapsed ? item.label : undefined}
        className={`relative w-full min-h-[48px] flex items-center rounded-[10px] text-[0.9375rem] transition-[background-color,color] duration-[var(--dur-fast)] ${
          collapsed ? 'justify-center px-2' : 'justify-between px-3'
        } ${
          active
            ? 'bg-[var(--surface-selected)] text-[var(--accent-text)] font-semibold before:content-[""] before:absolute before:left-0 before:top-2.5 before:bottom-2.5 before:w-[3px] before:rounded-r-full before:bg-[var(--accent-fill)]'
            : 'text-[var(--ink-secondary-text)] hover:bg-[var(--ink)]/[0.04] hover:text-[var(--ink)] font-medium'
        }`}
      >
        {collapsed ? (
          <span className="relative inline-flex items-center justify-center">
            <Icon className="w-5 h-5 shrink-0" strokeWidth={active ? 2 : 1.6} aria-hidden="true" />
            {dueBadge && (
              <span
                className="absolute -top-2 -right-3 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--accent-fill)] text-[var(--ink-on-fill)] text-xs leading-none font-mono tabular-nums flex items-center justify-center"
                aria-hidden="true"
              >
                {badgeLabel}
              </span>
            )}
          </span>
        ) : (
          <>
            <span className="flex items-center gap-3 min-w-0">
              <Icon className="w-5 h-5 shrink-0" strokeWidth={active ? 2 : 1.6} aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </span>
            {dueBadge && (
              <span className="px-2 py-0.5 text-xs leading-none rounded-full bg-[var(--accent-fill)] text-[var(--ink-on-fill)] font-mono tabular-nums shrink-0">
                {badgeLabel}
              </span>
            )}
          </>
        )}
      </a>
    );
  };

  return (
    <aside
      id="studio-sidebar"
      aria-label="Studio navigation"
      className="hidden shell-desktop:flex shell-desktop:w-[var(--sidebar-w)] shell-desktop:flex-col shell-desktop:sticky shell-desktop:top-0 shell-desktop:h-[100dvh] shell-desktop:pl-[var(--safe-left)] shell-desktop:pt-[var(--safe-top)] shell-desktop:pb-[var(--safe-bottom)] border-r border-[var(--divider)] bg-[var(--surface-navigation)] shrink-0 overflow-hidden transition-[width] duration-200 ease-[var(--ease-in-out)] motion-reduce:transition-none"
    >
      {/* Brand Lockup & Collapse Trigger */}
      {collapsed ? (
        <div className="px-2 pt-3 pb-2.5 flex flex-col items-center gap-2 shrink-0">
          <div
            lang="zh-Hans"
            className="w-9 h-9 rounded-[4px] bg-[var(--seal-fill)] text-[var(--ink-on-fill)] flex items-center justify-center font-songti text-lg font-semibold leading-none select-none"
            aria-hidden="true"
          >
            文
          </div>
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label="Expand sidebar"
            aria-expanded={false}
            aria-controls="studio-sidebar"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-[10px] text-[var(--ink-muted)] hover:bg-[var(--ink)]/[0.05] hover:text-[var(--ink)] cursor-pointer"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              lang="zh-Hans"
              className="w-8 h-8 shrink-0 rounded-[4px] bg-[var(--seal-fill)] text-[var(--ink-on-fill)] flex items-center justify-center font-songti text-base font-semibold leading-none select-none"
              aria-hidden="true"
            >
              文
            </div>
            <div className="min-w-0 leading-tight">
              <div className="font-semibold text-[0.9375rem] text-[var(--ink)] truncate">
                Zhongwen
              </div>
              <div lang="zh-Hans" className="text-xs font-songti text-[var(--ink-muted)] truncate">
                第五册
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label="Collapse sidebar"
            aria-expanded={true}
            aria-controls="studio-sidebar"
            className="min-w-[44px] min-h-[44px] -mr-2 shrink-0 inline-flex items-center justify-center rounded-[10px] text-[var(--ink-muted)] hover:bg-[var(--ink)]/[0.05] hover:text-[var(--ink)] cursor-pointer"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Scrollable Center Navigation */}
      <nav
        aria-label="Primary studio navigation"
        className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${
          collapsed ? 'px-2 py-2 space-y-1' : 'px-3 py-2 space-y-6'
        }`}
      >
        <div className="space-y-0.5">
          {primaryItems.map((item, idx) => renderItem(item, idx))}
        </div>

        <div className={collapsed ? 'pt-2 border-t border-[var(--divider)] space-y-0.5' : 'space-y-1'}>
          {!collapsed && (
            <div className="px-3 text-xs font-medium text-[var(--ink-muted)]">Tools</div>
          )}
          <div className="space-y-0.5">
            {toolItems.map((item, idx) => renderItem(item, primaryItems.length + idx))}
          </div>
        </div>
      </nav>

      {/* Bottom Anchored Settings & Honest Storage Status */}
      <div
        className={`border-t border-[var(--divider)] shrink-0 ${
          collapsed ? 'px-2 py-2 flex flex-col items-center gap-1' : 'px-3 py-2.5 space-y-0.5'
        }`}
      >
        <button
          type="button"
          onClick={() => onOpenSettings()}
          aria-keyshortcuts="Meta+Comma"
          aria-label="Studio settings"
          title={collapsed ? 'Studio settings' : undefined}
          className={`min-w-[44px] min-h-[44px] flex items-center rounded-[10px] text-sm font-medium text-[var(--ink-secondary-text)] hover:bg-[var(--ink)]/[0.04] hover:text-[var(--ink)] transition-colors cursor-pointer ${
            collapsed ? 'justify-center px-2' : 'w-full px-3 gap-3'
          }`}
        >
          <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
          {!collapsed && <span className="truncate">Studio settings</span>}
        </button>

        <button
          type="button"
          onClick={() => onOpenSettings('settings-section-sync')}
          aria-label={`Storage and sync: ${syncPres.label}. ${syncDetailText}. Open settings`}
          title={syncDetailText}
          className={`min-w-[44px] min-h-[44px] flex items-center rounded-[10px] text-xs transition-colors cursor-pointer hover:bg-[var(--ink)]/[0.04] ${
            collapsed ? 'justify-center px-2' : 'w-full px-3 gap-2.5 text-left'
          }`}
        >
          {syncPres.status === 'local' ? (
            <Check className="w-3.5 h-3.5 shrink-0 text-[var(--jade-text)]" aria-hidden="true" />
          ) : (
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${syncPres.dotClass}`}
              aria-hidden="true"
            />
          )}
          {!collapsed && (
            <span className={`truncate ${syncPres.textClass}`}>{syncPres.label}</span>
          )}
        </button>
      </div>
    </aside>
  );
}
