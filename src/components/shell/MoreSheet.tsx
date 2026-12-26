import {
  BookMarked,
  ChevronRight,
  Cloud,
  CloudOff,
  Compass,
  ListChecks,
  Moon,
  PenTool,
  Sun,
  Volume2,
  X,
} from 'lucide-react';
import type { MouseEvent } from 'react';
import type { AppSettings } from '../../lib/db.ts';
import { buildAppPath, type AppTab } from '../../lib/router.ts';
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
  settings: AppSettings;
  isDark: boolean;
  cloudEmail: string | null;
  storagePersisted: boolean;
  syncPres: SyncPresentation;
  onLinkClick: (tab: AppTab, opts?: MoreNavOpts) => (e: MouseEvent<HTMLAnchorElement>) => void;
  onOpenSettingsAt: (sectionId: string) => void;
}

export function MoreSheet({
  open,
  onClose,
  activeTab,
  settings,
  isDark,
  cloudEmail,
  storagePersisted,
  syncPres,
  onLinkClick,
  onOpenSettingsAt,
}: MoreSheetProps) {
  const rowBase =
    'w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--surface-muted)]/60 cursor-pointer';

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
          {/* Study Tools */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--ink-muted)] px-1">Study Tools</div>
            <div className="bg-[var(--surface)] rounded-[14px] border border-[var(--border)] divide-y divide-[var(--divider)] overflow-hidden">
              <a
                href={buildAppPath({ tab: 'quiz', bookId: 'b5' })}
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
                      Lesson quizzes &amp; timed HSK mocks
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
              </a>

              <a
                href={buildAppPath({ tab: 'workshop', bookId: 'b5', workshopTab: 'zaoju' })}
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
                    <div
                      className={`text-sm font-medium ${
                        activeTab === 'workshop' ? 'text-[var(--accent-text)]' : 'text-[var(--ink)]'
                      }`}
                    >
                      Workshop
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
                href={buildAppPath({ tab: 'diagnostic', bookId: 'b5' })}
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
                href={buildAppPath({ tab: 'workshop', bookId: 'b5', workshopTab: 'grammar' })}
                onClick={onLinkClick('workshop', {
                  workshopTab: 'grammar',
                  scrollToId: 'measure-words-reference',
                })}
                className={rowBase}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <BookMarked className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--ink)]">Measure words</div>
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
                  bookId: 'b5',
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
                    <div className="text-sm font-medium text-[var(--ink)]">
                      Unit &amp; final reviews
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
                onClick={() => onOpenSettingsAt('settings-section-sync')}
                className={rowBase}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {cloudEmail ? (
                    <Cloud className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                  ) : (
                    <CloudOff className="w-5 h-5 shrink-0 text-[var(--ink-muted)]" />
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--ink)]">Sync &amp; backup</div>
                    <div className={`text-xs truncate ${syncPres.textClass}`}>{syncPres.label}</div>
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
