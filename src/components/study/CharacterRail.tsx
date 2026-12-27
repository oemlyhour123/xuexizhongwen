import { Check, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Sparkles } from 'lucide-react';
import { getHanziLexemeId } from '../../data/curriculum.ts';
import type { StudyRecord } from '../../lib/fsrs.ts';
import { computeHanziMastery } from '../../lib/hanziGuidedPractice.ts';
import type { HanziItem } from '../../types/curriculum.ts';
import { Button, IconButton, ProgressLine } from '../ui/index.ts';

export interface CharacterRailProps {
  lessonNumber: number;
  mainHanzi: HanziItem[];
  readingHanzi: HanziItem[];
  selectedChar: string;
  recordMap: Map<string, StudyRecord>;
  drillStagesDone: Record<string, { trace?: boolean; ghost?: boolean; recall?: boolean }>;
  toneColors: boolean;
  masteredCount: number;
  totalCount: number;
  layout: 'mobile' | 'desktop';
  onSelectChar: (char: string) => void;
  onStepChar: (delta: number) => void;
  onStartGuidedPractice: () => void;
  scrollClassName?: string;
  /** Desktop-only compact rail state persisted by the workspace. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

const formatCount = (n: number) => new Intl.NumberFormat().format(n);

export function CharacterRail({
  lessonNumber,
  mainHanzi,
  readingHanzi,
  selectedChar,
  recordMap,
  drillStagesDone,
  toneColors,
  masteredCount,
  totalCount,
  layout,
  onSelectChar,
  onStepChar,
  onStartGuidedPractice,
  scrollClassName = '@[860px]:max-h-[calc(100dvh-9.5rem)] overflow-y-auto overscroll-contain pr-1 space-y-2',
  collapsed = false,
  onToggleCollapsed,
}: CharacterRailProps) {
  const renderTile = (h: HanziItem) => {
    const active = selectedChar === h.char;
    const lexId = getHanziLexemeId(h);
    const rec = recordMap.get(lexId);
    const readMastered = (rec?.fsrsCard.stability ?? 0) >= 2;
    const mastery = computeHanziMastery(rec, drillStagesDone[h.char]);
    const mastered = mastery.tier === 'mastered';
    const learning = mastery.tier === 'learning';

    const stateClasses = active
      ? 'border-[var(--accent)] bg-[var(--surface-selected)] shadow-[var(--shadow-subtle)]'
      : mastered
        ? 'border-[var(--mastery-gold-border)] bg-[var(--mastery-gold-soft)]/70 hover:bg-[var(--mastery-gold-soft)]'
        : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]/60';

    return (
      <button
        key={`${layout}-${lexId}`}
        type="button"
        onClick={() => onSelectChar(h.char)}
        aria-pressed={active}
        aria-label={`${h.char} ${h.pinyin}${
          mastered ? ', writing mastered' : learning ? ', in progress' : ''
        }${readMastered ? ', read mastered' : ''}`}
        className={`relative rounded-[10px] border text-center transition-[background-color,border-color,color] duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] flex flex-col items-center justify-between ${
          layout === 'mobile'
            ? 'min-w-[50px] min-h-[54px] px-2 pt-2 pb-1.5 shrink-0'
            : 'w-full min-h-[52px] px-1.5 pt-1.5 pb-1'
        } ${stateClasses}`}
      >
        {mastered && (
          <Check
            aria-hidden="true"
            className="w-3 h-3 absolute top-1 right-1 text-[var(--mastery-gold-text)]"
          />
        )}
        <span
          lang="zh-Hans"
          className={`font-hanzi text-2xl leading-none font-medium ${
            toneColors
              ? `tone-${h.tone}`
              : mastered
                ? 'text-[var(--mastery-gold-text)]'
                : 'text-[var(--ink)]'
          }`}
        >
          {h.char}
        </span>
        {layout === 'desktop' && (
          <span
            lang="zh-Latn"
            className="font-pinyin text-xs text-[var(--ink-muted)] mt-1 leading-none truncate max-w-full"
          >
            {h.pinyin}
          </span>
        )}
        <span
          aria-hidden="true"
          className="mt-1.5 block h-[3px] w-full rounded-full bg-[var(--divider)] overflow-hidden"
        >
          <span
            className={`block h-full w-full origin-left rounded-full transition-transform duration-[var(--dur-progress)] ease-[var(--ease-out)] motion-reduce:transition-none ${
              mastered
                ? 'bg-[var(--mastery-gold)]'
                : learning
                  ? 'bg-[var(--accent-fill)]'
                  : 'bg-transparent'
            }`}
            style={{
              transform: `scaleX(${mastery.progress > 0 ? Math.max(0.16, mastery.progress) : 0})`,
            }}
          />
        </span>
      </button>
    );
  };

  const renderCompactTile = (h: HanziItem) => {
    const active = selectedChar === h.char;
    const lexId = getHanziLexemeId(h);
    const rec = recordMap.get(lexId);
    const mastery = computeHanziMastery(rec, drillStagesDone[h.char]);
    const mastered = mastery.tier === 'mastered';
    return (
      <button
        key={`collapsed-${lexId}`}
        type="button"
        onClick={() => onSelectChar(h.char)}
        aria-pressed={active}
        aria-label={`${h.char} ${h.pinyin}${mastered ? ', writing mastered' : ''}`}
        title={`${h.char} · ${h.pinyin}`}
        className={`w-full min-h-[44px] rounded-[10px] border flex items-center justify-center cursor-pointer transition-[background-color,border-color,color] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
          active
            ? 'border-[var(--accent)] bg-[var(--surface-selected)] shadow-[var(--shadow-subtle)]'
            : mastered
              ? 'border-[var(--mastery-gold-border)] bg-[var(--mastery-gold-soft)]/70 hover:bg-[var(--mastery-gold-soft)]'
              : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]/60'
        }`}
      >
        <span
          lang="zh-Hans"
          className={`font-hanzi text-xl leading-none font-medium ${
            toneColors
              ? `tone-${h.tone}`
              : mastered
                ? 'text-[var(--mastery-gold-text)]'
                : 'text-[var(--ink)]'
          }`}
        >
          {h.char}
        </span>
      </button>
    );
  };

  if (layout === 'desktop' && collapsed) {
    const allItems = [...mainHanzi, ...readingHanzi];
    return (
      <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-2 flex flex-col items-center gap-2 min-h-0 @[860px]:max-h-full">
        <IconButton
          label="Expand character rail"
          variant="secondary"
          onClick={onToggleCollapsed}
        >
          <ChevronsRight className="w-4 h-4" aria-hidden="true" />
        </IconButton>
        <span className="text-xs font-semibold text-[var(--ink)] tabular-nums truncate">
          {formatCount(masteredCount)}/{formatCount(totalCount)}
        </span>
        <div
          className="@[860px]:max-h-[calc(100dvh-15rem)] overflow-y-auto overscroll-contain w-full flex flex-col gap-1.5 min-h-0 flex-1"
          aria-label={`Lesson ${lessonNumber} characters`}
        >
          {allItems.map(renderCompactTile)}
        </div>
      </div>
    );
  }

  if (layout === 'mobile') {
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-1.5">
          <IconButton
            label="Previous character"
            variant="secondary"
            onClick={() => onStepChar(-1)}
          >
            <ChevronLeft className="w-4 h-4" />
          </IconButton>
          <div className="flex-1 min-w-0 overflow-x-auto scrollbar-none">
            <div className="flex items-center gap-1.5 w-max px-0.5 py-0.5">
              {mainHanzi.map(renderTile)}
              {readingHanzi.length > 0 && (
                <>
                  <span
                    className="h-9 w-px bg-[var(--divider)] mx-0.5 shrink-0"
                    aria-hidden="true"
                  />
                  {readingHanzi.map(renderTile)}
                </>
              )}
            </div>
          </div>
          <IconButton
            label="Next character"
            variant="secondary"
            onClick={() => onStepChar(1)}
          >
            <ChevronRight className="w-4 h-4" />
          </IconButton>
        </div>
        <div className="flex items-center justify-between gap-3">
          <div className="flex-1 min-w-0 space-y-1">
            <span className="text-xs text-[var(--ink-muted)] font-medium tabular-nums">
              {formatCount(masteredCount)} / {formatCount(totalCount)} mastered
            </span>
            <ProgressLine
              value={masteredCount}
              max={totalCount || 1}
              label="Lesson Hanzi writing mastery"
              colorVar="--mastery-gold"
            />
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={onStartGuidedPractice}
            leadingIcon={<Sparkles className="w-3.5 h-3.5" />}
          >
            Guided
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-3 space-y-2.5 flex flex-col min-h-0 @[860px]:max-h-full">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[var(--ink)] truncate">
            Characters · 第{lessonNumber}课
          </div>
          <div className="text-xs text-[var(--ink-muted)] tabular-nums">
            {formatCount(masteredCount)} / {formatCount(totalCount)} mastered
          </div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {onToggleCollapsed && (
            <IconButton
              label="Collapse character rail"
              variant="quiet"
              onClick={onToggleCollapsed}
            >
              <ChevronsLeft className="w-4 h-4" aria-hidden="true" />
            </IconButton>
          )}
          <IconButton
            label="Previous character"
            variant="quiet"
            onClick={() => onStepChar(-1)}
          >
            <ChevronLeft className="w-4 h-4" />
          </IconButton>
          <IconButton
            label="Next character"
            variant="quiet"
            onClick={() => onStepChar(1)}
          >
            <ChevronRight className="w-4 h-4" />
          </IconButton>
        </div>
      </div>

      <ProgressLine
        value={masteredCount}
        max={totalCount || 1}
        label="Lesson Hanzi writing mastery"
        colorVar="--mastery-gold"
      />

      <Button
        variant="primary"
        size="sm"
        fullWidth
        onClick={onStartGuidedPractice}
        leadingIcon={<Sparkles className="w-3.5 h-3.5" />}
      >
        Guided Practice
      </Button>

      <div className={`${scrollClassName} min-h-0 flex-1`}>
        <div className="text-xs font-medium text-[var(--ink-muted)] px-0.5">
          Main 生字 ({formatCount(mainHanzi.length)})
        </div>
        <div className="grid grid-cols-2 gap-1.5">{mainHanzi.map(renderTile)}</div>
        {readingHanzi.length > 0 && (
          <div className="space-y-2 pt-2.5 border-t border-[var(--divider)]">
            <div className="text-xs font-medium text-[var(--ink-muted)] px-0.5">
              Reading 生字 ({formatCount(readingHanzi.length)})
            </div>
            <div className="grid grid-cols-2 gap-1.5">{readingHanzi.map(renderTile)}</div>
          </div>
        )}
      </div>
    </div>
  );
}
