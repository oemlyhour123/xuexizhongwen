import { Settings, User } from 'lucide-react';
import type { RefObject } from 'react';
import { getBookNumberFromId, getBookVolumeMeta } from '../../data/bookCatalog.ts';
import type { AccountProfile } from '../../lib/accountProfile.ts';
import type { AppTab } from '../../lib/router.ts';
import { formatScript, type ScriptMode } from '../../lib/scriptConverter.ts';
import type { BookId } from '../../types/curriculum.ts';
import { AccountAvatar } from '../account/index.ts';
import { getDestinationTitle } from './navConfig.ts';

export interface MobileHeaderProps {
  headerRef: RefObject<HTMLElement | null>;
  activeTab: AppTab;
  activeBookId: BookId;
  showActiveBookBadge?: boolean;
  scriptMode?: ScriptMode;
  onOpenBookChooser: () => void;
  onOpenSettings: () => void;
  /** Optional account profile; shows an avatar button when present. */
  accountProfile?: AccountProfile | null;
  /** Optional account entry point; shows a sign-in button when signed out. */
  onOpenAccount?: () => void;
}

export function MobileHeader({
  headerRef,
  activeTab,
  activeBookId,
  showActiveBookBadge = activeTab !== 'books',
  scriptMode = 'simplified',
  onOpenBookChooser,
  onOpenSettings,
  accountProfile = null,
  onOpenAccount,
}: MobileHeaderProps) {
  const title = getDestinationTitle(activeTab);
  const bookNumber = getBookNumberFromId(activeBookId);
  const volumeMeta = getBookVolumeMeta(bookNumber);
  const shortZh = formatScript(volumeMeta.shortZh, scriptMode);
  const zhLang = scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans';
  const accountLabel = accountProfile
    ? accountProfile.displayName.trim() || accountProfile.email.trim() || 'Account'
    : '';
  const showAccountTrigger = Boolean(accountProfile || onOpenAccount);

  return (
    <header
      ref={headerRef}
      className="shell-desktop:hidden sticky top-0 z-[var(--z-shell)] pt-safe pb-2.5 pl-[calc(1rem+var(--safe-left))] pr-[calc(1rem+var(--safe-right))] bg-[var(--glass-bg-strong)] backdrop-blur-xl backdrop-saturate-[180%] border-b border-[var(--divider)] flex items-center justify-between gap-2"
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <div
          lang={zhLang}
          aria-hidden="true"
          className="w-7 h-7 shrink-0 rounded-[4px] bg-[var(--seal-fill)] text-[var(--ink-on-fill)] flex items-center justify-center font-songti text-base font-semibold leading-none select-none"
        >
          文
        </div>
        <span className="text-[1.0625rem] font-semibold text-[var(--ink)] truncate">{title}</span>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {showActiveBookBadge && (
          <button
            type="button"
            onClick={onOpenBookChooser}
            aria-label={`Switch textbook (currently ${volumeMeta.titleEn})`}
            style={{
              borderColor: `var(${volumeMeta.accentVar})`,
              backgroundColor: `var(${volumeMeta.softVar})`,
              color: `var(${volumeMeta.textVar})`,
            }}
            className="min-h-[44px] px-2.5 inline-flex items-center gap-1.5 rounded-full border text-xs font-semibold leading-none whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <span
              aria-hidden="true"
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: `var(${volumeMeta.accentVar})` }}
            />
            <span lang={zhLang} className="font-songti text-xs tracking-normal">
              {shortZh}
            </span>
            <span className="hidden min-[380px]:inline font-mono tabular-nums text-[var(--ink-secondary-text)]">
              B{bookNumber}
            </span>
          </button>
        )}
        {showAccountTrigger && (
          <button
            type="button"
            onClick={onOpenAccount ?? onOpenSettings}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-[10px] text-[var(--ink-secondary-text)] hover:bg-[var(--ink)]/[0.05] hover:text-[var(--ink)] shrink-0 cursor-pointer"
            aria-label={
              accountProfile
                ? `Account & Study Data: ${accountLabel}`
                : 'Sign in or open Account & Study Data'
            }
          >
            {accountProfile ? (
              <AccountAvatar
                size="sm"
                avatarUrl={accountProfile.avatarUrl}
                initials={accountProfile.initials}
                label={accountLabel}
              />
            ) : (
              <User className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        )}
        <button
          type="button"
          onClick={onOpenSettings}
          className="min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center rounded-[10px] text-[var(--ink-secondary-text)] hover:bg-[var(--ink)]/[0.05] hover:text-[var(--ink)] shrink-0 cursor-pointer"
          aria-label="Open settings"
        >
          <Settings className="w-5 h-5" />
        </button>
      </div>
    </header>
  );
}
