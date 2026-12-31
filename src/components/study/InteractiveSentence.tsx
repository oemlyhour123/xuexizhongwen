import { Volume2 } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { segmentSentence, type SegmentedWord } from '../../lib/chineseSegmenter.ts';
import { playMandarinAudio, type VoiceGender } from '../../lib/audio.ts';
import type { StudyRecord } from '../../lib/fsrs.ts';
import { convertTokensToScript, formatScript, type ScriptMode } from '../../lib/scriptConverter.ts';
import type { BookId, TextToken } from '../../types/curriculum.ts';
import { ToneColoredPinyin, ToneColoredWord } from '../ToneText.tsx';
import { IconButton } from '../ui/index.ts';
import { WordDefinitionPopover } from './WordDefinitionPopover.tsx';

export interface InteractiveSentenceProps {
  sentence: string;
  targetWord?: string;
  preTokens?: TextToken[];
  lessonId?: string;
  scriptMode?: ScriptMode;
  toneColors?: boolean;
  voiceGender?: VoiceGender;
  records?: StudyRecord[];
  onRefreshData?: () => void;
  popoverMode?: 'inline' | 'floating';
  showPinyin?: boolean;
  sentencePinyin?: string;
  translation?: string;
  showAudioButton?: boolean;
  beforeAudio?: () => void;
  onOpenInHanziLab?: (char: string, lessonId: string) => void;
  activeBookId?: BookId;
  currentLessonId?: string;
  className?: string;
  readerTokens?: {
    onTap: (token: TextToken) => void;
    showPinyin: (token: TextToken) => boolean;
    selected?: TextToken;
    spokenIndex?: number;
    textClass: string;
    hanziToneColors: boolean;
    verse?: boolean;
  };
}

const EMPTY_RECORDS: StudyRecord[] = [];
const NOOP = () => {};

const MOBILE_SHEET_QUERY = '(max-width: 639px)';

function useMobileSheetBreakpoint(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(MOBILE_SHEET_QUERY).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(MOBILE_SHEET_QUERY);
    const update = () => setIsMobile(mql.matches);
    update();
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', update);
      return () => mql.removeEventListener('change', update);
    }
    mql.addListener?.(update);
    return () => mql.removeListener?.(update);
  }, []);

  return isMobile;
}

interface ActiveSelection {
  key: string;
  anchorEl: HTMLElement | null;
}

/**
 * Renders a Chinese sentence as clickable words using the deterministic
 * `segmentSentence` FMM segmenter. Clicking a word highlights it in-place and
 * shows `WordDefinitionPopover` (inline docked card, collision-aware floating
 * popover on desktop, or bottom sheet below 640px). Clicking another word
 * swaps the active definition seamlessly; clicking the active word, pressing
 * Escape, or clicking outside dismisses it.
 */
export function InteractiveSentence({
  sentence,
  targetWord,
  preTokens,
  lessonId,
  scriptMode = 'simplified',
  toneColors = true,
  voiceGender = 'female',
  records = EMPTY_RECORDS,
  onRefreshData = NOOP,
  popoverMode = 'inline',
  showPinyin = false,
  sentencePinyin,
  translation,
  showAudioButton = false,
  beforeAudio,
  onOpenInHanziLab,
  activeBookId,
  currentLessonId,
  className = '',
  readerTokens,
}: InteractiveSentenceProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [active, setActive] = useState<ActiveSelection | null>(null);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const isMobile = useMobileSheetBreakpoint();

  const controlledTokens = Boolean(readerTokens);
  const segments = useMemo(
    () => controlledTokens ? [] : segmentSentence(sentence, { targetWord, preTokens, lessonId }),
    [sentence, targetWord, preTokens, lessonId, controlledTokens]
  );
  const tokenSegments = useMemo(() => segments.filter((seg) => !seg.isPunct), [segments]);
  const activeSegment = active ? segments.find((seg) => seg.key === active.key) ?? null : null;

  const recordMap = useMemo(() => {
    const map = new Map<string, StudyRecord>();
    for (const rec of records) {
      if (rec && typeof rec.lexemeId === 'string') map.set(rec.lexemeId, rec);
    }
    return map;
  }, [records]);

  const displayMode: 'inline' | 'floating' | 'sheet' = isMobile ? 'sheet' : popoverMode === 'floating' && active?.anchorEl?.closest('[aria-modal="true"]')
    ? 'inline' : popoverMode;

  // Reset selection when the sentence itself changes.
  const sentenceIdentity = `${sentence}\u0000${targetWord ?? ''}\u0000${preTokens?.length ?? 0}`;
  useEffect(() => {
    setActive(null);
    setAudioNotice(null);
  }, [sentenceIdentity]);

  // Drop stale selection if re-segmentation removed the active key.
  useEffect(() => {
    if (active && !segments.some((seg) => seg.key === active.key)) setActive(null);
  }, [active, segments]);

  const closePopover = useCallback(() => {
    active?.anchorEl?.focus({ preventScroll: true });
    setActive(null);
  }, [active]);

  // Dismiss on outside pointer/click or Escape while a word is active.
  useEffect(() => {
    if (!active || displayMode === 'sheet') return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (rootRef.current && rootRef.current.contains(target)) return;
      const element = target instanceof Element ? target : target.parentElement;
      if (element?.closest('[data-word-popover-surface]')) return;
      setActive(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const modal = (event.target instanceof Element && event.target.closest('[aria-modal="true"]')) || null;
      if (modal !== active.anchorEl?.closest('[aria-modal="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      closePopover();
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [active, displayMode, closePopover]);

  const handleTokenClick = useCallback(
    (seg: SegmentedWord, button: HTMLButtonElement) => {
      if (seg.isPunct) return;
      setActive((prev) =>
        prev && prev.key === seg.key ? null : { key: seg.key, anchorEl: button }
      );
    },
    []
  );

  const handleTokenKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>, seg: SegmentedWord) => {
      const { key } = event;
      if (key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'Home' && key !== 'End') return;
      const index = tokenSegments.findIndex((item) => item.key === seg.key);
      if (index < 0) return;
      let nextIndex = index;
      if (key === 'ArrowRight') nextIndex = Math.min(tokenSegments.length - 1, index + 1);
      else if (key === 'ArrowLeft') nextIndex = Math.max(0, index - 1);
      else if (key === 'Home') nextIndex = 0;
      else nextIndex = tokenSegments.length - 1;
      if (nextIndex === index) return;
      event.preventDefault();
      const nextSeg = tokenSegments[nextIndex];
      const nextButton = buttonRefs.current.get(nextSeg.key);
      nextButton?.focus();
      if (active) {
        setActive({ key: nextSeg.key, anchorEl: nextButton ?? null });
      }
    },
    [active, tokenSegments]
  );

  const handlePlaySentence = useCallback(() => {
    beforeAudio?.();
    setAudioNotice(null);
    void playMandarinAudio({ text: sentence, voice: voiceGender }).catch(() => {
      setAudioNotice('Sentence audio is unavailable right now.');
    });
  }, [beforeAudio, sentence, voiceGender]);

  const pinyinLine =
    sentencePinyin?.trim() ||
    segments
      .filter((seg) => !seg.isPunct && seg.pinyin.trim().length > 0)
      .map((seg) => seg.pinyin)
      .join(' ');
  const translationText = translation?.trim();
  const readerDisplay = readerTokens && preTokens ? convertTokensToScript(preTokens, scriptMode) : null;

  if (readerTokens && preTokens && readerDisplay) {
    return (
      <div className={className}>
        <p lang={scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans'}
          className={'break-words font-editorial-zh leading-[2.1] text-[var(--ink)] ' + readerTokens.textClass}>
          {preTokens.map((token, index) => {
            const text = readerDisplay[index];
            if (token.source === 'punct') {
              return <span key={index}>{text}{readerTokens.verse && index + 1 < preTokens.length && /[，。？！；]$/u.test(text) && <br />}</span>;
            }
            const selected = readerTokens.selected === token;
            const spoken = readerTokens.spokenIndex === index;
            return (
              <button key={index} type="button" onClick={() => readerTokens.onTap(token)}
                aria-pressed={selected}
                aria-current={spoken ? 'true' : undefined}
                aria-label={[text, token.pinyin, token.sandhi ? 'spoken ' + token.sandhi : ''].filter(Boolean).join(', ')}
                className={'inline-flex min-h-[44px] min-w-[44px] cursor-pointer flex-col items-center justify-end rounded-md px-1 align-bottom ' +
                  (selected ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]' : spoken ? 'bg-[var(--surface-selected)]' : 'hover:bg-[var(--surface-muted)]')}>
                {(selected || readerTokens.showPinyin(token)) && (
                  <ToneColoredPinyin pinyin={token.pinyin} tones={token.tones} text={token.text}
                    enabled={toneColors} className="font-pinyin text-xs leading-none" />
                )}
                <span className={token.sandhi ? 'underline decoration-dotted decoration-[var(--accent-fill)] underline-offset-4' : undefined}>
                  <ToneColoredWord text={text} tones={token.tones} enabled={readerTokens.hanziToneColors} />
                </span>
              </button>
            );
          })}
        </p>
        {translationText && <p className="mt-2 text-sm text-[var(--ink-secondary-text)]">{translationText}</p>}
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      data-word-popover-root="true"
      className={`relative ${className}`}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {showPinyin && pinyinLine && (
            <p
              lang="zh-Latn"
              className="mb-1 font-pinyin text-xs leading-relaxed text-[var(--ink-muted)] sm:text-sm"
            >
              {pinyinLine}
            </p>
          )}
          <p className="whitespace-normal break-words font-hanzi text-[1.0625rem] leading-[1.9] tracking-normal text-[var(--ink)]">
            {segments.map((seg) => {
              if (seg.isPunct) {
                return (
                  <span key={seg.key} className="select-text">
                    {seg.text}
                  </span>
                );
              }
              const isActive = active?.key === seg.key;
              return (
                <button
                  key={seg.key}
                  ref={(el) => {
                    if (el) buttonRefs.current.set(seg.key, el);
                    else buttonRefs.current.delete(seg.key);
                  }}
                  type="button"
                  className="interactive-word-token font-hanzi text-[1.0625rem] leading-[1.9] tracking-normal text-[var(--ink)]"
                  data-seg-key={seg.key}
                  data-target={seg.isTarget ? 'true' : undefined}
                  aria-pressed={isActive}
                  aria-haspopup="dialog"
                  aria-expanded={isActive}
                  onClick={(event) => handleTokenClick(seg, event.currentTarget)}
                  onKeyDown={(event) => handleTokenKeyDown(event, seg)}
                >
                  <ToneColoredWord
                    text={formatScript(seg.text, scriptMode)}
                    tones={seg.tones}
                    enabled={toneColors}
                  />
                </button>
              );
            })}
          </p>
          {translationText && (
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-secondary-text)] sm:text-sm">
              {translationText}
            </p>
          )}
          {audioNotice && (
            <p role="status" className="mt-1 text-xs leading-snug text-[var(--danger-text)]">
              {audioNotice}
            </p>
          )}
        </div>
        {showAudioButton && (
          <IconButton
            label="Listen to sentence"
            variant="secondary"
            className="mt-0.5"
            onClick={handlePlaySentence}
          >
            <Volume2 className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        )}
      </div>

      {active && activeSegment && (
        <WordDefinitionPopover
          key={`${activeSegment.key}:${displayMode}`}
          segment={activeSegment}
          scriptMode={scriptMode}
          toneColors={toneColors}
          voiceGender={voiceGender}
          recordMap={recordMap}
          displayMode={displayMode}
          anchorEl={active.anchorEl}
          onRefreshData={onRefreshData}
          beforeAudio={beforeAudio}
          onOpenInHanziLab={onOpenInHanziLab}
          activeBookId={activeBookId}
          currentLessonId={currentLessonId ?? lessonId}
          onClose={closePopover}
        />
      )}
    </div>
  );
}
