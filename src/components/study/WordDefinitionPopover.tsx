import { Bookmark, Check, PenTool, Plus, Volume2, X } from 'lucide-react';
import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { LEXEME_MAP, HANZI_BY_CHAR } from '../../data/curriculum.ts';
import type { SegmentedWord } from '../../lib/chineseSegmenter.ts';
import {
  canUseBundledCharacterClip,
  playMandarinAudio,
  type VoiceGender,
} from '../../lib/audio.ts';
import { enrollLexemeIfMissing } from '../../lib/db.ts';
import type { StudyRecord } from '../../lib/fsrs.ts';
import { formatScript, type ScriptMode } from '../../lib/scriptConverter.ts';
import { isFoundationBook } from '../../lib/studyContext.ts';
import type { BookId } from '../../types/curriculum.ts';
import { Sheet } from '../Sheet.tsx';
import { ToneColoredPinyin, ToneColoredWord } from '../ToneText.tsx';
import { Button, IconButton } from '../ui/index.ts';

export interface WordDefinitionPopoverProps {
  beforeAudio?: () => void;
  segment: SegmentedWord;
  scriptMode: ScriptMode;
  toneColors: boolean;
  voiceGender: VoiceGender;
  recordMap: Map<string, StudyRecord>;
  displayMode: 'inline' | 'floating' | 'sheet';
  anchorEl?: HTMLElement | null;
  onRefreshData: () => void;
  onOpenInHanziLab?: (char: string, lessonId: string) => void;
  activeBookId?: BookId;
  currentLessonId?: string;
  onClose: () => void;
}

const FLOAT_MARGIN = 12;
const FLOAT_GAP = 8;
const FLOAT_WIDTH = 340;

const PROVENANCE_LABEL: Partial<Record<SegmentedWord['source'], string>> = {
  'book5-vocab': 'Book 5 vocabulary',
  'book5-hanzi': 'Book 5 character',
  'book1-4': 'Books 1–4',
  'example-lexicon': 'Book 5 examples',
  'pre-tokenized': 'Lesson text',
};

function isRecordEnrolled(recordMap: Map<string, StudyRecord>, id: string): boolean {
  const record = recordMap.get(id);
  return Boolean(record && !record.quarantined);
}

function findHanziLabLink(text: string): { char: string; lessonId: string } | null {
  for (const ch of text) {
    if (!/\p{Script=Han}/u.test(ch)) continue;
    const item = HANZI_BY_CHAR.get(ch);
    if (item?.lessonId) return { char: ch, lessonId: item.lessonId };
  }
  return null;
}

function isFoundationLessonId(lessonId?: string): boolean {
  return typeof lessonId === 'string' && /^b[1-4]-lesson-\d+$/i.test(lessonId.trim());
}

function isBook5LessonId(lessonId?: string): boolean {
  return typeof lessonId === 'string' && /^lesson-\d+$/i.test(lessonId.trim());
}

/**
 * Contextual word definition card used by `InteractiveSentence`.
 *
 * - `inline`: docked card rendered directly below the sentence.
 * - `floating`: collision-aware fixed popover portalled above content.
 * - `sheet`: mobile bottom sheet via the shared `Sheet` primitive.
 *
 * FSRS enrollment only ever writes canonical `LEXEME_MAP` ids (direct word id
 * first, then verified per-character constituent ids). Unknown words never
 * produce orphan `studyRecords`.
 */
export function WordDefinitionPopover({
  segment,
  scriptMode,
  toneColors,
  voiceGender,
  recordMap,
  displayMode,
  anchorEl,
  onRefreshData,
  onOpenInHanziLab,
  activeBookId,
  currentLessonId,
  onClose,
  beforeAudio,
}: WordDefinitionPopoverProps) {
  const sheetTitleId = useId();
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [floatStyle, setFloatStyle] = useState<CSSProperties | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const displayText = formatScript(segment.text, scriptMode);
  const traditionalSource = segment.traditional?.trim() || segment.text;
  const traditionalText = formatScript(traditionalSource, 'traditional');
  const showTraditional = traditionalText !== displayText;

  const kmText = segment.km?.trim();
  const contextText = segment.contextualMeaning?.trim();
  const showContext = Boolean(contextText && contextText !== segment.en.trim());
  const provenanceLabel = PROVENANCE_LABEL[segment.source];
  const hanziLink = findHanziLabLink(segment.text);
  const inFoundationContext =
    Boolean(activeBookId && isFoundationBook(activeBookId)) ||
    isFoundationLessonId(currentLessonId);
  const isCrossBookHanziJump = Boolean(
    hanziLink && inFoundationContext && isBook5LessonId(hanziLink.lessonId)
  );

  const directId =
    segment.lexemeId && LEXEME_MAP.has(segment.lexemeId) ? segment.lexemeId : undefined;
  const targetIds = directId
    ? [directId]
    : segment.constituentLexemeIds.filter(
        (id, index, list) => LEXEME_MAP.has(id) && list.indexOf(id) === index
      );
  const missingTargetIds = targetIds.filter((id) => !isRecordEnrolled(recordMap, id));
  const hasTargets = targetIds.length > 0;
  const allEnrolled = hasTargets && missingTargetIds.length === 0;
  const missingTargetChars = missingTargetIds.map((id) => LEXEME_MAP.get(id)?.word ?? id);
  const enrollLabel = directId
    ? 'Add to review'
    : missingTargetChars.length > 0
      ? `Add ${missingTargetChars.join(' · ')} to review`
      : 'Add to review';

  const handlePlay = useCallback(() => {
    setNotice(null);
    beforeAudio?.();
    void playMandarinAudio({
      text: segment.text,
      voice: voiceGender,
      expectedPinyin: segment.pinyin,
      lessonCharacter: canUseBundledCharacterClip(segment.text, {
        lessonCharacter: true,
        expectedPinyin: segment.pinyin,
      }),
    }).catch(() => {
      setNotice('Pronunciation audio is unavailable right now.');
    });
  }, [beforeAudio, segment.pinyin, segment.text, voiceGender]);

  const handleEnroll = useCallback(async () => {
    if (busy || missingTargetIds.length === 0) return;
    setBusy(true);
    setNotice(null);
    let failed = false;
    try {
      for (const id of missingTargetIds) {
        if (!LEXEME_MAP.has(id)) continue;
        const result = await enrollLexemeIfMissing(id, { requestReview: true });
        if (!result.lexemeId) failed = true;
      }
    } catch {
      failed = true;
    } finally {
      setBusy(false);
      if (failed) setNotice('Could not add this word to review. Please try again.');
      onRefreshData();
    }
  }, [busy, missingTargetIds, onRefreshData]);

  // Collision-aware floating placement, clamped inside the visual viewport.
  useLayoutEffect(() => {
    if (displayMode !== 'floating' || !anchorEl) return;

    const update = () => {
      const surface = surfaceRef.current;
      if (!surface) return;
      const anchorRect = anchorEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(FLOAT_WIDTH, Math.max(180, vw - FLOAT_MARGIN * 2));
      const popW = surface.offsetWidth || width;
      const popH = surface.offsetHeight || 260;

      let left = anchorRect.left + anchorRect.width / 2 - popW / 2;
      left = Math.max(FLOAT_MARGIN, Math.min(left, vw - popW - FLOAT_MARGIN));

      let top = anchorRect.bottom + FLOAT_GAP;
      if (top + popH > vh - FLOAT_MARGIN) {
        const above = anchorRect.top - popH - FLOAT_GAP;
        top = above >= FLOAT_MARGIN ? above : Math.max(FLOAT_MARGIN, vh - popH - FLOAT_MARGIN);
      }

      setFloatStyle({
        position: 'fixed',
        left: Math.round(left),
        top: Math.round(top),
        width,
        visibility: 'visible',
      });
    };

    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && surfaceRef.current) {
      observer = new ResizeObserver(update);
      observer.observe(surfaceRef.current);
    }
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      observer?.disconnect();
    };
  }, [displayMode, anchorEl, segment.key]);

  const renderContent = (showCloseButton: boolean): ReactNode => (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="font-hanzi text-2xl font-semibold leading-tight text-[var(--ink)]">
            <ToneColoredWord text={displayText} tones={segment.tones} enabled={toneColors} />
          </div>
          {showTraditional && (
            <div className="text-xs text-[var(--ink-muted)]">
              Traditional:{' '}
              <span className="font-hanzi text-sm text-[var(--ink-secondary-text)]">
                {traditionalText}
              </span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <ToneColoredPinyin
              pinyin={segment.pinyin}
              tones={segment.tones}
              text={segment.text}
              enabled={toneColors}
              className="text-[0.9375rem]"
            />
            <span
              className="inline-flex items-center rounded-[var(--radius-xs)] bg-[var(--surface-muted)] px-2 py-0.5 text-xs font-medium text-[var(--ink-muted)]"
              aria-label={`Part of speech: ${segment.pos}`}
            >
              {segment.pos}
            </span>
            {provenanceLabel && (
              <span className="text-xs text-[var(--ink-muted)]">{provenanceLabel}</span>
            )}
          </div>
          {segment.sandhi && (
            <div className="text-xs text-[var(--ink-muted)]">
              Tone sandhi:{' '}
              <span className="font-pinyin text-[var(--ink-secondary-text)]">
                {segment.pinyin} → {segment.sandhi}
              </span>
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <IconButton
            label={`Listen to ${segment.text}`}
            variant="secondary"
            onClick={handlePlay}
          >
            <Volume2 className="h-4 w-4" aria-hidden="true" />
          </IconButton>
          {showCloseButton && (
            <IconButton label="Close word definition" variant="quiet" onClick={onClose}>
              <X className="h-4 w-4" aria-hidden="true" />
            </IconButton>
          )}
        </div>
      </div>

      <div className="space-y-1">
        <div className="text-xs font-semibold text-[var(--ink-muted)]">English</div>
        <p className="text-sm leading-relaxed text-[var(--ink)]">{segment.en}</p>
      </div>

      {kmText && (
        <div className="space-y-1">
          <div className="text-xs font-semibold text-[var(--ink-muted)]">Khmer</div>
          <p lang="km" className="text-sm leading-relaxed text-[var(--ink)]">
            {kmText}
          </p>
        </div>
      )}

      {showContext && (
        <div className="space-y-1 rounded-[var(--radius-sm)] border border-[var(--divider)] bg-[var(--bg)] px-3 py-2">
          <div className="text-xs font-semibold text-[var(--ink-muted)]">In this sentence</div>
          <p className="text-sm leading-relaxed text-[var(--ink)]">{contextText}</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        {hanziLink && onOpenInHanziLab && (
          <Button
            variant="quiet"
            size="sm"
            leadingIcon={<PenTool className="h-4 w-4" aria-hidden="true" />}
            onClick={() => onOpenInHanziLab(hanziLink.char, hanziLink.lessonId)}
          >
            {isCrossBookHanziJump ? 'Practice in Book 5 Hanzi Lab' : 'Open in Hanzi Lab'}
          </Button>
        )}
        {hasTargets ? (
          <Button
            variant={allEnrolled ? 'secondary' : 'primary'}
            size="sm"
            busy={busy}
            busyLabel="Adding…"
            disabled={allEnrolled}
            leadingIcon={
              allEnrolled ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Plus className="h-4 w-4" aria-hidden="true" />
              )
            }
            onClick={() => void handleEnroll()}
          >
            {allEnrolled ? 'In Review' : enrollLabel}
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            disabled
            leadingIcon={<Bookmark className="h-4 w-4" aria-hidden="true" />}
          >
            Not in Book 5 review bank
          </Button>
        )}
      </div>

      {notice && (
        <p role="status" className="text-xs leading-snug text-[var(--danger-text)]">
          {notice}
        </p>
      )}
    </div>
  );

  const dialogLabel = `Definition of ${segment.text}`;

  if (displayMode === 'floating') {
    const style: CSSProperties = floatStyle ?? {
      position: 'fixed',
      left: 0,
      top: 0,
      width: Math.min(FLOAT_WIDTH, 320),
      visibility: 'hidden',
    };
    if (typeof document === 'undefined') return null;
    return createPortal(
      <div
        ref={surfaceRef}
        role="dialog"
        aria-label={dialogLabel}
        data-word-popover-surface="true"
        data-word-popover-mode="floating"
        style={style}
        className="z-[var(--z-popover)] max-h-[min(70dvh,460px)] overflow-y-auto overscroll-contain rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--ink)] shadow-[var(--shadow-popover)]"
      >
        {renderContent(true)}
      </div>,
      document.body
    );
  }

  if (displayMode === 'inline') {
    return (
      <div
        ref={surfaceRef}
        role="dialog"
        aria-label={dialogLabel}
        data-word-popover-surface="true"
        data-word-popover-mode="inline"
        className="relative z-[var(--z-inline-highlight)] mt-2 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--ink)] shadow-[var(--shadow-card)]"
      >
        {renderContent(true)}
      </div>
    );
  }

  return (
    <Sheet
      open
      onClose={onClose}
      titleId={sheetTitleId}
      backdropLabel="Close word definition"
      variant="bottom-sheet"
      surfaceClassName="bg-[var(--surface)]"
      header={
        <div className="flex items-center justify-between gap-3 border-b border-[var(--divider)] px-5 pb-2.5 pt-1">
          <h2 id={sheetTitleId} className="text-base font-semibold text-[var(--ink)]">
            Word definition
          </h2>
          <IconButton label="Close word definition" variant="quiet" onClick={onClose}>
            <X className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>
      }
    >
      <div
        data-word-popover-surface="true"
        data-word-popover-mode="sheet"
        className="px-5 py-4 pb-[calc(1.5rem+var(--safe-bottom))]"
      >
        {renderContent(false)}
      </div>
    </Sheet>
  );
}
