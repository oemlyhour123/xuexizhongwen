import { Languages } from 'lucide-react';
import { type ReactNode, type RefObject } from 'react';
import { handleRovingTabKeyDown } from '../AccessibleTabs.tsx';
import { formatScript, type ScriptMode } from '../../lib/scriptConverter.ts';

export type RegisterTab = 'main' | 'dialogue' | 'reading' | 'adult';

export interface ReaderToolbarProps {
  register: RegisterTab;
  onSelectRegister: (register: RegisterTab) => void;
  readerView: 'book' | 'study';
  onChangeReaderView: (view: 'book' | 'study') => void;
  scriptMode: ScriptMode;
  onChangeScriptMode: (mode: ScriptMode) => void;
  showAllTranslations: boolean;
  onToggleTranslations: () => void;
  aaOpen: boolean;
  onToggleAa: () => void;
  aaTriggerRef: RefObject<HTMLButtonElement | null>;
  optionsPanel?: ReactNode;
}

const REGISTER_TABS: ReadonlyArray<{ id: RegisterTab; zh: string; suffix: string }> = [
  { id: 'main', zh: '课文', suffix: 'Text' },
  { id: 'dialogue', zh: '对话', suffix: 'Dialogue' },
  { id: 'reading', zh: '阅读', suffix: 'Reading' },
  { id: 'adult', zh: '成人对话', suffix: 'Adult' },
];

export function ReaderToolbar({
  register,
  onSelectRegister,
  readerView,
  onChangeReaderView,
  scriptMode,
  onChangeScriptMode,
  showAllTranslations,
  onToggleTranslations,
  aaOpen,
  onToggleAa,
  aaTriggerRef,
  optionsPanel,
}: ReaderToolbarProps) {
  const registerIds = REGISTER_TABS.map((t) => t.id);

  return (
    <div
      className={`sticky top-[var(--mobile-header-h)] shell-desktop:top-[var(--safe-top)] ${
        aaOpen ? 'z-[var(--z-popover)]' : 'z-[var(--z-sticky)]'
      } -mx-[var(--page-gutter)] px-[var(--page-gutter)] border-b border-[var(--divider)] bg-[var(--bg)]/94 backdrop-blur-md`}
    >
      <div className="max-w-[1080px] mx-auto flex items-center justify-between gap-2 sm:gap-4 min-h-[52px]">
        {/* Register navigation — single horizontal underline row */}
        <div
          role="tablist"
          aria-label="Reading registers"
          onKeyDown={(e) =>
            handleRovingTabKeyDown(e, registerIds, register, (id) =>
              onSelectRegister(id as RegisterTab)
            )
          }
          className="min-w-0 flex-1 flex items-center gap-0.5 sm:gap-1 overflow-x-auto scrollbar-none -mb-px"
        >
          {REGISTER_TABS.map((tab) => {
            const active = register === tab.id;
            const zhLabel = formatScript(tab.zh, scriptMode);
            const fullLabel = `${zhLabel} ${tab.suffix}`;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-tab-id={tab.id}
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                aria-label={fullLabel}
                onClick={() => onSelectRegister(tab.id)}
                className={`min-h-[48px] px-2.5 sm:px-3 border-b-2 text-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-[border-color,color] duration-[var(--dur-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] ${
                  active
                    ? 'border-[var(--accent-fill)] text-[var(--ink)] font-semibold'
                    : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] font-medium'
                }`}
              >
                <span className="font-hanzi">{zhLabel}</span>
                <span className="hidden lg:inline text-xs font-sans opacity-80">{tab.suffix}</span>
              </button>
            );
          })}
        </div>

        {/* Right utility controls */}
        <div className="flex items-center gap-1.5 shrink-0 py-1 relative">
          {/* Book / Study mode switch (mirrored in Aa on narrow phones) */}
          <div
            role="group"
            aria-label="Reader layout"
            className="hidden sm:inline-flex items-center rounded-[10px] bg-[var(--surface-muted)] p-0.5"
          >
            <button
              type="button"
              aria-pressed={readerView === 'book'}
              aria-label="Book layout"
              onClick={() => onChangeReaderView('book')}
              className={`min-h-[44px] px-2.5 rounded-[8px] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-[background-color,color] duration-[var(--dur-fast)] ${
                readerView === 'book'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <span>Book</span>
            </button>
            <button
              type="button"
              aria-pressed={readerView === 'study'}
              aria-label="Study layout"
              onClick={() => onChangeReaderView('study')}
              className={`min-h-[44px] px-2.5 rounded-[8px] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-[background-color,color] duration-[var(--dur-fast)] ${
                readerView === 'study'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <span>Study</span>
            </button>
          </div>

          {/* Script toggle (mirrored in Aa on narrow phones) */}
          <div
            role="group"
            aria-label="Chinese script"
            className="hidden md:inline-flex items-center rounded-[10px] bg-[var(--surface-muted)] p-0.5"
          >
            <button
              type="button"
              aria-pressed={scriptMode === 'simplified'}
              aria-label="Simplified Chinese"
              onClick={() => onChangeScriptMode('simplified')}
              className={`min-h-[44px] min-w-[44px] px-2 rounded-[8px] text-xs font-hanzi cursor-pointer transition-[background-color,color] duration-[var(--dur-fast)] ${
                scriptMode === 'simplified'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              简
            </button>
            <button
              type="button"
              aria-pressed={scriptMode === 'traditional'}
              aria-label="Traditional Chinese"
              onClick={() => onChangeScriptMode('traditional')}
              className={`min-h-[44px] min-w-[44px] px-2 rounded-[8px] text-xs font-hanzi cursor-pointer transition-[background-color,color] duration-[var(--dur-fast)] ${
                scriptMode === 'traditional'
                  ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              繁
            </button>
          </div>

          {/* English translations toggle */}
          <button
            type="button"
            aria-pressed={showAllTranslations}
            aria-label="Toggle English translations"
            onClick={onToggleTranslations}
            className={`min-h-[44px] min-w-[44px] px-2.5 rounded-[10px] inline-flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer border transition-[background-color,border-color,color] duration-[var(--dur-fast)] ${
              showAllTranslations
                ? 'border-[var(--accent-fill)]/35 bg-[var(--surface-selected)] text-[var(--accent-text)] font-semibold'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)]'
            }`}
          >
            <Languages className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden xl:inline">English</span>
          </button>

          {/* Aa options trigger + anchored popover / mobile sheet */}
          <div className="relative">
            <button
              ref={aaTriggerRef}
              type="button"
              aria-expanded={aaOpen}
              aria-haspopup="dialog"
              aria-label="Typography and reading options"
              onClick={onToggleAa}
              className={`min-h-[44px] min-w-[44px] px-3 rounded-[10px] border text-sm font-semibold font-songti cursor-pointer inline-flex items-center justify-center transition-[background-color,border-color,color] duration-[var(--dur-fast)] ${
                aaOpen
                  ? 'border-[var(--accent-fill)]/35 bg-[var(--surface-selected)] text-[var(--accent-text)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)]'
              }`}
            >
              Aa
            </button>
            {optionsPanel}
          </div>
        </div>
      </div>
    </div>
  );
}
