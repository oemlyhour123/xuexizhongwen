import { ArrowLeftRight, Check, PanelLeftClose, PanelLeftOpen, Settings, User } from 'lucide-react';
import type { MouseEvent } from 'react';
import { getBookNumberFromId, getBookVolumeMeta } from '../../data/bookCatalog.ts';
import type { AccountProfile } from '../../lib/accountProfile.ts';
import { buildAppPath, type AppTab } from '../../lib/router.ts';
import { formatScript, type ScriptMode } from '../../lib/scriptConverter.ts';
import type { BookId } from '../../types/curriculum.ts';
import { AccountAvatar } from '../account/index.ts';
import { STUDIO_NAV_ITEMS, type SyncPresentation } from './navConfig.ts';

const VOLUME_NUMERALS = ['一', '二', '三', '四', '五'] as const;

export interface StudioSidebarProps {
  activeTab: AppTab;
  activeBookId: BookId;
  activeLessonId?: string;
  showActiveBookBadge?: boolean;
  scriptMode?: ScriptMode;
  dueCount: number;
  collapsed: boolean;
  syncPres: SyncPresentation;
  syncDetailText: string;
  onToggleCollapsed: () => void;
  onOpenBookChooser: () => void;
  onNavClick: (tab: AppTab) => (e: MouseEvent<HTMLAnchorElement>) => void;
  onOpenSettings: (sectionId?: string) => void;
  /** Optional account profile; when omitted the sidebar shows a guest sign-in entry if `onOpenAccount` is set. */
  accountProfile?: AccountProfile | null;
  /** Opens Settings at "Account & Study Data". */
  onOpenAccount?: () => void;
}

export function StudioSidebar({
  activeTab,
  activeBookId,
  activeLessonId,
  showActiveBookBadge = activeTab !== 'books',
  scriptMode = 'simplified',
  dueCount,
  collapsed,
  syncPres,
  syncDetailText,
  onToggleCollapsed,
  onOpenBookChooser,
  onNavClick,
  onOpenSettings,
  accountProfile = null,
  onOpenAccount,
}: StudioSidebarProps) {
  const accountLabel = accountProfile
    ? accountProfile.displayName.trim() || accountProfile.email.trim() || 'Account'
    : '';
  const accountSubLabel = accountProfile?.email.trim() || 'Account & Study Data';
  const showAccountTrigger = Boolean(accountProfile || onOpenAccount);
  const handleOpenAccount = onOpenAccount ?? (() => onOpenSettings('settings-section-sync'));
  const primaryItems = STUDIO_NAV_ITEMS.filter((i) => i.group === 'primary');
  const toolItems = STUDIO_NAV_ITEMS.filter((i) => i.group === 'tools');
  const bookNumber = getBookNumberFromId(activeBookId);
  const volumeMeta = getBookVolumeMeta(bookNumber);
  const numeral = VOLUME_NUMERALS[bookNumber - 1];
  const volumeTitleZh = formatScript(volumeMeta.titleZh, scriptMode);
  const brandSubZh = formatScript('中文书房', scriptMode);
  const zhLang = scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans';

  const renderItem = (item: (typeof STUDIO_NAV_ITEMS)[number], idx: number) => {
    const Icon = item.icon;
    const active = activeTab === item.id;
    const dueBadge = item.id === 'review' && dueCount > 0;
    const badgeLabel = dueCount > 99 ? '99+' : String(dueCount);
    const showWorkshopB5Tag = item.id === 'workshop' && activeBookId !== 'b5' && !collapsed;

    return (
      <a
        key={item.id}
        href={buildAppPath({
          tab: item.id,
          bookId: activeBookId,
          ...(activeLessonId &&
          (item.id === 'reader' || item.id === 'hanzi' || item.id === 'workshop')
            ? { lessonId: activeLessonId }
            : {}),
        })}
        onClick={onNavClick(item.id)}
        aria-current={active ? 'page' : undefined}
        aria-keyshortcuts={`Meta+${idx + 1}`}
        aria-label={`${item.label}${dueBadge ? ` (${dueCount} due)` : ''}${showWorkshopB5Tag ? ' (Book 5 only)' : ''}`}
        title={collapsed ? item.label : undefined}
        className={`relative w-full min-h-[48px] flex items-center rounded-[10px] text-[0.9375rem] transition-[background-color,color] duration-[var(--dur-fast)] ${
          collapsed ? 'justify-center px-2' : 'justify-between px-3'
        } ${
          active
            ? 'bg-[var(--surface-selected)] text-[var(--accent-text)] font-semibold before:content-[""] before:absolute before:left-0 before:top-2.5 before:bottom-2.5 before:w-[3px] before:rounded-r-full before:bg-[var(--accent)]'
            : 'text-[var(--ink-secondary-text)] hover:bg-[var(--ink)]/[0.04] hover:text-[var(--ink)] font-medium'
        }`}
      >
        {collapsed ? (
          <span className="relative inline-flex items-center justify-center">
            <Icon className="w-5 h-5 shrink-0" strokeWidth={active ? 2 : 1.6} aria-hidden="true" />
            {dueBadge && (
              <span
                className="absolute -top-2 -right-3 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent)] text-xs leading-none font-mono tabular-nums flex items-center justify-center"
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
              <span className="px-2 py-0.5 text-xs leading-none rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent)] font-mono tabular-nums shrink-0">
                {badgeLabel}
              </span>
            )}
            {showWorkshopB5Tag && (
              <span className="px-1.5 py-0.5 text-xs leading-none rounded-[4px] border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--ink-muted)] font-mono shrink-0">
                B5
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
            lang={zhLang}
            className="w-9 h-9 rounded-[4px] bg-[var(--seal-fill)] text-[var(--ink-on-fill)] flex items-center justify-center font-songti text-lg font-semibold leading-none select-none"
            aria-hidden="true"
          >
            文
          </div>
          {showActiveBookBadge && (
            <button
              type="button"
              onClick={onOpenBookChooser}
              aria-label={`Switch textbook (currently ${volumeMeta.titleEn})`}
              title={`${volumeMeta.titleEn} · Switch textbook`}
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center gap-1 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] font-songti text-base font-semibold leading-none cursor-pointer hover:border-[var(--border-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <span
                aria-hidden="true"
                className="w-1 h-4 rounded-full shrink-0"
                style={{ backgroundColor: `var(${volumeMeta.accentVar})` }}
              />
              <span lang={zhLang}>{numeral}</span>
            </button>
          )}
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
        <div className="px-4 pt-4 pb-3 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                lang={zhLang}
                className="w-8 h-8 shrink-0 rounded-[4px] bg-[var(--seal-fill)] text-[var(--ink-on-fill)] flex items-center justify-center font-songti text-base font-semibold leading-none select-none"
                aria-hidden="true"
              >
                文
              </div>
              <div className="min-w-0 leading-tight">
                <div className="font-semibold text-[0.9375rem] text-[var(--ink)] truncate">
                  Zhongwen
                </div>
                <div lang={zhLang} className="text-xs font-songti text-[var(--ink-muted)] truncate">
                  {brandSubZh}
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

          {showActiveBookBadge && (
            <button
              type="button"
              onClick={onOpenBookChooser}
              aria-label={`Switch book (currently ${volumeMeta.titleEn})`}
              className="w-full min-h-[44px] flex items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-left cursor-pointer hover:border-[var(--border-strong)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <span className="flex items-center gap-2 min-w-0">
                <span
                  aria-hidden="true"
                  className="w-1.5 h-6 rounded-full shrink-0"
                  style={{ backgroundColor: `var(${volumeMeta.accentVar})` }}
                />
                <span className="min-w-0 leading-tight">
                  <span
                    lang={zhLang}
                    className="block font-songti text-sm font-semibold truncate text-[var(--ink)]"
                  >
                    {volumeTitleZh}
                  </span>
                  <span className="block text-xs text-[var(--ink-muted)] truncate">
                    {volumeMeta.titleEn} · Switch book
                  </span>
                </span>
              </span>
              <ArrowLeftRight
                className="w-3.5 h-3.5 shrink-0 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
            </button>
          )}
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
        {showAccountTrigger && (
          <button
            type="button"
            onClick={handleOpenAccount}
            aria-label={
              accountProfile
                ? `Account & Study Data: ${accountLabel}${accountProfile.email ? ` (${accountProfile.email})` : ''}`
                : 'Sign in or open Account & Study Data'
            }
            title={
              collapsed
                ? accountProfile
                  ? accountLabel
                  : 'Sign in or account'
                : undefined
            }
            className={`min-w-[44px] min-h-[44px] flex items-center rounded-[10px] text-sm font-medium text-[var(--ink-secondary-text)] hover:bg-[var(--ink)]/[0.04] hover:text-[var(--ink)] transition-colors cursor-pointer ${
              collapsed ? 'justify-center px-2' : 'w-full px-3 gap-2.5 text-left'
            }`}
          >
            {accountProfile ? (
              <>
                <AccountAvatar
                  size="sm"
                  avatarUrl={accountProfile.avatarUrl}
                  initials={accountProfile.initials}
                  label={accountLabel}
                />
                {!collapsed && (
                  <span className="min-w-0 leading-tight">
                    <span className="block truncate text-sm font-medium text-[var(--ink)]">
                      {accountLabel}
                    </span>
                    <span className="block truncate text-xs text-[var(--ink-muted)]">
                      {accountSubLabel}
                    </span>
                  </span>
                )}
              </>
            ) : (
              <>
                <User className="w-4 h-4 shrink-0" aria-hidden="true" />
                {!collapsed && <span className="min-w-0 truncate">Sign in &amp; sync</span>}
              </>
            )}
          </button>
        )}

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
