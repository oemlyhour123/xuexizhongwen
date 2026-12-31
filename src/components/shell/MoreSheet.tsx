import {
  ArrowLeftRight,
  BookMarked,
  ChevronRight,
  Compass,
  Dumbbell,
  ListChecks,
  Moon,
  PenTool,
  Sun,
  User,
  Volume2,
  X,
} from 'lucide-react';
import type { MouseEvent } from 'react';
import { getBookNumberFromId, getBookVolumeMeta } from '../../data/bookCatalog.ts';
import { extractInitials, type AccountProfile } from '../../lib/accountProfile.ts';
import type { AppSettings } from '../../lib/db.ts';
import { buildAppPath, type AppTab } from '../../lib/router.ts';
import { formatScript, type ScriptMode } from '../../lib/scriptConverter.ts';
import type { BookId } from '../../types/curriculum.ts';
import { AccountAvatar } from '../account/index.ts';
import { Sheet } from '../Sheet.tsx';
import type { SyncPresentation } from './navConfig.ts';

export type MoreNavOpts = {
  workshopTab?: 'grammar' | 'zaoju' | 'speaking' | 'reviews';
  reviewId?: 'review-1' | 'review-2' | 'review-3' | 'review-4' | 'final-review';
  scrollToId?: string;
};

export interface MoreSheetProps {
  open: boolean;
  onClose: () => void;
  activeTab: AppTab;
  activeBookId: BookId;
  activeLessonId?: string;
  scriptMode?: ScriptMode;
  settings: AppSettings;
  isDark: boolean;
  cloudEmail: string | null;
  storagePersisted: boolean;
  syncPres: SyncPresentation;
  onOpenBookChooser: () => void;
  onLinkClick: (tab: AppTab, opts?: MoreNavOpts) => (e: MouseEvent<HTMLAnchorElement>) => void;
  onOpenSettingsAt: (sectionId: string) => void;
  /** Optional normalized account profile for the Account & Study Data row. */
  accountProfile?: AccountProfile | null;
  /** Opens Settings at "Account & Study Data". */
  onOpenAccount?: () => void;
}

export function MoreSheet({
  open,
  onClose,
  activeTab,
  activeBookId,
  activeLessonId,
  scriptMode = 'simplified',
  settings,
  isDark,
  cloudEmail,
  storagePersisted,
  syncPres,
  onOpenBookChooser,
  onLinkClick,
  onOpenSettingsAt,
  accountProfile = null,
  onOpenAccount,
}: MoreSheetProps) {
  const rowBase =
    'w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--surface-muted)] cursor-pointer';
  const bookNumber = getBookNumberFromId(activeBookId);
  const volumeMeta = getBookVolumeMeta(bookNumber);
  const isFoundation = activeBookId !== 'b5';
  const zhLang = scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans';
  const volumeTitleZh = formatScript(volumeMeta.titleZh, scriptMode);
  const fallbackEmail = (cloudEmail ?? '').trim();
  const accountEmail = accountProfile?.email.trim() || fallbackEmail;
  const isSignedIn = Boolean(accountProfile || accountEmail);
  const accountName =
    accountProfile?.displayName.trim() || accountEmail.split('@')[0] || accountEmail || 'Signed in';
  const accountInitials = accountProfile?.initials || extractInitials('', accountEmail);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      titleId="more-drawer-title"
      backdropLabel="Close menu"
      variant="bottom-sheet"
      zIndexClass="z-[var(--z-sheet)]"
      containerClassName="shell-desktop:hidden"
      surfaceClassName="bg-[var(--bg)]"
      header={
        <div className="pl-[calc(1.25rem+var(--safe-left))] pr-[calc(1rem+var(--safe-right))] pb-3 flex items-center justify-between border-b border-[var(--divider)]">
          <h2 id="more-drawer-title" className="text-base font-semibold text-[var(--ink)]">
            More
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[10px] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer"
            aria-label="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      }
    >
      <div className="pl-[var(--safe-left)] pr-[var(--safe-right)] pt-4 pb-[calc(1.5rem+var(--safe-bottom))] space-y-6">
        <div className="px-4 space-y-6">
          {/* Active Textbook */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--ink-muted)] px-1">Active Textbook</div>
            <div className="bg-[var(--surface)] rounded-[14px] border border-[var(--border)] overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBookChooser();
                }}
                className={rowBase}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-8 rounded-full shrink-0"
                    style={{ backgroundColor: `var(${volumeMeta.accentVar})` }}
                  />
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span
                        lang={zhLang}
                        className="font-songti text-base font-semibold"
                        style={{ color: `var(${volumeMeta.textVar})` }}
                      >
                        {volumeTitleZh}
                      </span>
                      <span className="text-sm font-medium text-[var(--ink)] truncate">
                        {volumeMeta.titleEn}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--ink-muted)] truncate">
                      {volumeMeta.tierLabel} · Switch textbook
                    </div>
                  </div>
                </div>
                <ArrowLeftRight
                  className="w-4 h-4 text-[var(--ink-muted)] shrink-0"
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          {/* Study Tools */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--ink-muted)] px-1">Study Tools</div>
            <div className="bg-[var(--surface)] rounded-[14px] border border-[var(--border)] divide-y divide-[var(--divider)] overflow-hidden">
              <a
                href={buildAppPath({ tab: 'practice', bookId: activeBookId })}
                onClick={onLinkClick('practice')}
                aria-current={activeTab === 'practice' ? 'page' : undefined}
                className={rowBase}
              >
                <div className="flex items-center gap-3">
                  <Dumbbell className="size-5 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
                  <div>
                    <div className="text-sm font-medium text-[var(--ink)]">Practice</div>
                    <div className="text-xs text-[var(--ink-muted)]">Mistakes, listening, speaking, and words</div>
                  </div>
                </div>
                <ChevronRight className="size-4 shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
              </a>
              <a
                href={buildAppPath({ tab: 'quiz', bookId: activeBookId })}
                onClick={onLinkClick('quiz')}
                aria-current={activeTab === 'quiz' ? 'page' : undefined}
                className={rowBase}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <ListChecks
                    className={`w-5 h-5 shrink-0 ${
                      activeTab === 'quiz' ? 'text-[var(--accent-text)]' : 'text-[var(--ink-muted)]'
                    }`}
                  />
                  <div className="min-w-0">
                    <div
                      className={`text-sm font-medium ${
                        activeTab === 'quiz' ? 'text-[var(--accent-text)]' : 'text-[var(--ink)]'
                      }`}
                    >
                      Assessments
                    </div>
                    <div className="text-xs text-[var(--ink-muted)] truncate">
                      {isFoundation
                        ? `Book ${bookNumber} lesson quizzes & unit reviews`
                        : 'Lesson quizzes & timed HSK mocks'}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
              </a>

              <a
                href={buildAppPath({
                  tab: 'workshop',
                  bookId: activeBookId,
                  workshopTab: 'zaoju',
                  ...(activeLessonId ? { lessonId: activeLessonId } : {}),
                })}
                onClick={onLinkClick('workshop', { workshopTab: 'zaoju' })}
                aria-current={activeTab === 'workshop' ? 'page' : undefined}
                className={rowBase}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <PenTool
                    className={`w-5 h-5 shrink-0 ${
                      activeTab === 'workshop'
                        ? 'text-[var(--accent-text)]'
                        : 'text-[var(--ink-muted)]'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-sm font-medium ${
                          activeTab === 'workshop' ? 'text-[var(--accent-text)]' : 'text-[var(--ink)]'
                        }`}
                      >
                        Workshop
                      </span>
                      {isFoundation && (
                        <span className="inline-flex items-center rounded-[4px] border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-xs font-medium leading-none text-[var(--ink-muted)]">
                          Book 5
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--ink-muted)] truncate">
                      Grammar, composition &amp; speaking
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
              </a>
            </div>
          </div>

          {/* Reference */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--ink-muted)] px-1">Reference</div>
            <div className="bg-[var(--surface)] rounded-[14px] border border-[var(--border)] divide-y divide-[var(--divider)] overflow-hidden">
              <a
                href={buildAppPath({ tab: 'diagnostic', bookId: activeBookId })}
                onClick={onLinkClick('diagnostic')}
                aria-current={activeTab === 'diagnostic' ? 'page' : undefined}
                className={rowBase}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Compass
                    className={`w-5 h-5 shrink-0 ${
                      activeTab === 'diagnostic'
                        ? 'text-[var(--accent-text)]'
                        : 'text-[var(--ink-muted)]'
                    }`}
                  />
                  <div className="min-w-0">
                    <div
                      className={`text-sm font-medium ${
                        activeTab === 'diagnostic'
                          ? 'text-[var(--accent-text)]'
                          : 'text-[var(--ink)]'
                      }`}
                    >
                      Foundations
                    </div>
                    <div className="text-xs text-[var(--ink-muted)] truncate">
                      Books 1–4 readiness &amp; placement
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
              </a>

              <a
                href={buildAppPath({ tab: 'workshop', bookId: activeBookId, workshopTab: 'grammar' })}
                onClick={onLinkClick('workshop', {
                  workshopTab: 'grammar',
                  scrollToId: 'measure-words-reference',
                })}
                className={rowBase}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <BookMarked className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[var(--ink)]">Measure words</span>
                      {isFoundation && (
                        <span className="inline-flex items-center rounded-[4px] border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-xs font-medium leading-none text-[var(--ink-muted)]">
                          Book 5
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--ink-muted)] truncate">
                      26 counters across Units 1–4
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
              </a>

              <a
                href={buildAppPath({
                  tab: 'workshop',
                  bookId: activeBookId,
                  workshopTab: 'reviews',
                  reviewId: 'review-1',
                })}
                onClick={onLinkClick('workshop', {
                  workshopTab: 'reviews',
                  reviewId: 'review-1',
                })}
                className={rowBase}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <ListChecks className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[var(--ink)]">
                        Unit &amp; final reviews
                      </span>
                      {isFoundation && (
                        <span className="inline-flex items-center rounded-[4px] border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-xs font-medium leading-none text-[var(--ink-muted)]">
                          Book 5
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--ink-muted)] truncate">
                      Dictation, cloze &amp; 总练习
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
              </a>
            </div>
          </div>

          {/* Settings */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--ink-muted)] px-1">Studio</div>
            <div className="bg-[var(--surface)] rounded-[14px] border border-[var(--border)] divide-y divide-[var(--divider)] overflow-hidden">
              <button
                type="button"
                onClick={onOpenAccount ?? (() => onOpenSettingsAt('settings-section-sync'))}
                aria-label={
                  isSignedIn
                    ? `Account & Study Data: ${accountName}${accountEmail ? ` (${accountEmail})` : ''}. ${syncPres.label}`
                    : 'Account & Study Data. Sign in with Google or email'
                }
                className={rowBase}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {isSignedIn ? (
                    <AccountAvatar
                      size="md"
                      avatarUrl={accountProfile?.avatarUrl ?? null}
                      initials={accountInitials}
                      label={accountName}
                    />
                  ) : (
                    <span
                      className="w-9 h-9 shrink-0 inline-flex items-center justify-center rounded-full bg-[var(--surface-muted)] text-[var(--ink-muted)]"
                      aria-hidden="true"
                    >
                      <User className="w-4 h-4" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--ink)] truncate">
                      {isSignedIn ? accountName : 'Account & Study Data'}
                    </div>
                    <div className="text-xs text-[var(--ink-muted)] truncate">
                      {isSignedIn
                        ? accountEmail || syncPres.label
                        : 'Sign in with Google or email'}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => onOpenSettingsAt('settings-section-audio')}
                className={rowBase}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Volume2 className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--ink)]">
                      Audio &amp; offline assets
                    </div>
                    <div className="text-xs text-[var(--ink-muted)] truncate">
                      {settings.voiceGender === 'female' ? 'Voice A' : 'Voice B'} ·{' '}
                      {storagePersisted ? 'Storage persisted' : 'Local storage'}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => onOpenSettingsAt('settings-section-appearance')}
                className={rowBase}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {isDark ? (
                    <Moon className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                  ) : (
                    <Sun className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--ink)]">
                      Appearance &amp; settings
                    </div>
                    <div className="text-xs text-[var(--ink-muted)] truncate">
                      {settings.theme === 'system'
                        ? 'System theme'
                        : settings.theme === 'dark'
                          ? 'Ink (Dark)'
                          : 'Paper (Light)'}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
