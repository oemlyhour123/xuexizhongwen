import { AlertTriangle, ArrowRight, Check, Plus, Volume2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { LexemeEntry } from '../../data/curriculum.ts';
import { lookupLexiconEntry } from '../../data/wordLexicon.ts';
import type {
  getPolyphoneEvolution,
  getTokenProvenance,
  TokenProvenanceKind,
} from '../../data/zhongwenBridge.ts';
import type { VoiceGender } from '../../lib/audio.ts';
import type { StudyRecord } from '../../lib/fsrs.ts';
import { formatScript, type ScriptMode } from '../../lib/scriptConverter.ts';
import type { HanziItem, TextToken } from '../../types/curriculum.ts';
import { Sheet } from '../Sheet.tsx';
import { ToneColoredWord } from '../ToneText.tsx';
import { Button, IconButton } from '../ui/index.ts';
import { InteractiveSentence } from './InteractiveSentence.tsx';

export interface ReaderTokenSelection {
  token: TextToken;
  lexemeId?: string;
  tapNotice?: string;
}

export interface WordInspectorContentProps {
  selected: ReaderTokenSelection;
  tokenProvenance: ReturnType<typeof getTokenProvenance>;
  tokenPolyEvolution: ReturnType<typeof getPolyphoneEvolution>;
  scriptMode: ScriptMode;
  toneColors: boolean;
  selectedAlternateScript: { label: string; text: string } | null;
  tokenHanziInfos: HanziItem[];
  matchedHanzi?: HanziItem;
  matchedLexeme?: LexemeEntry;
  isSelectedLearning: boolean;
  isSelectedMastered: boolean;
  expandedOriginChar: string | null;
  onToggleOriginChar: (char: string) => void;
  onSpeak: (text: string) => void;
  onTrackForReview: (token: TextToken, lexemeId?: string) => void;
  onMarkKnown: (token: TextToken, lexemeId?: string) => void;
  onOpenInHanziLab: (char: string, lessonId: string) => void;
  onClose: () => void;
  /** Hide duplicate close button when wrapped inside Sheet with its own header. */
  showCloseButton?: boolean;
  /** Optional hooks for the interactive example sentence's word definition popover. */
  records?: StudyRecord[];
  onRefreshData?: () => void;
  voiceGender?: VoiceGender;
  lessonId?: string;
}

function provenanceBadgeClass(kind: TokenProvenanceKind): string {
  switch (kind) {
    case 'book1-4':
      return 'bg-[var(--jade-soft)] text-[var(--jade-text)]';
    case 'book5-current':
      return 'bg-[var(--seal-soft)] text-[var(--seal-text)]';
    case 'book5-upcoming':
    case 'extension':
      return 'bg-[var(--amber-soft)] text-[var(--amber-text)]';
    default:
      return 'bg-[var(--surface-muted)] text-[var(--ink-muted)]';
  }
}

const XL_MEDIA_QUERY = '(min-width: 1280px)';

export function useIsXlDesktop(): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(XL_MEDIA_QUERY).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia(XL_MEDIA_QUERY);
    const update = () => setMatches(mq.matches);
    update();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);

  return matches;
}

/**
 * Shared inspector body ordered per spec Section 7.8:
 * 1. Selected Hanzi
 * 2. Pinyin + pronunciation button
 * 3. English definition
 * 4. Tone sandhi
 * 5. Add to review / learning state
 * 6. Mark known (when eligible)
 * 7. Open Hanzi Lab
 * 8. Provenance, Books 1-4 origins, polyphone evolution, radical/components, example
 */
export function renderWordInspectorContent({
  selected,
  tokenProvenance,
  tokenPolyEvolution,
  scriptMode,
  toneColors,
  selectedAlternateScript,
  tokenHanziInfos,
  matchedHanzi,
  matchedLexeme,
  isSelectedLearning,
  isSelectedMastered,
  expandedOriginChar,
  onToggleOriginChar,
  onSpeak,
  onTrackForReview,
  onMarkKnown,
  onOpenInHanziLab,
  onClose,
  showCloseButton = true,
  records,
  onRefreshData,
  voiceGender,
  lessonId,
}: WordInspectorContentProps) {
  const lexiconEntry = lookupLexiconEntry(selected.token.text);
  const posLabel = lexiconEntry?.pos?.trim();
  const kmDefinition = lexiconEntry?.km?.trim();
  const contextNote = lexiconEntry?.contextNote?.trim();
  const contextualMeaning =
    contextNote && contextNote !== selected.token.gloss && contextNote !== lexiconEntry?.en
      ? contextNote
      : undefined;
  const exampleSentence = matchedLexeme?.exampleSentence;
  const exampleTarget =
    matchedLexeme?.word && exampleSentence?.includes(matchedLexeme.word)
      ? matchedLexeme.word
      : selected.token.text;

  return (
    <div className="space-y-4">
      {/* 1. Selected Hanzi + optional close */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span
              lang={scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans'}
              className="font-songti text-[2.25rem] font-semibold leading-none text-[var(--ink)]"
            >
              <ToneColoredWord
                text={formatScript(selected.token.text, scriptMode)}
                tones={selected.token.tones}
                enabled={toneColors}
              />
            </span>
            {selectedAlternateScript && (
              <span className="text-xs font-hanzi text-[var(--ink-muted)]">
                {selectedAlternateScript.label} {selectedAlternateScript.text}
              </span>
            )}
          </div>

          {/* 2. Pinyin + pronunciation trigger */}
          <div className="flex flex-wrap items-center gap-2">
            {selected.token.pinyin && (
              <span
                lang="zh-Latn"
                className="font-pinyin text-base font-medium text-[var(--accent-text)]"
              >
                {selected.token.pinyin}
              </span>
            )}
            {posLabel && (
              <span className="px-2 py-0.5 rounded-[6px] bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink-secondary-text)]">
                {posLabel}
              </span>
            )}
            <button
              type="button"
              onClick={() => onSpeak(selected.token.text)}
              aria-label={`Listen to ${selected.token.text}`}
              className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink)] cursor-pointer transition-colors"
            >
              <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Listen</span>
            </button>
          </div>

          {/* 3. English definition */}
          <p className="text-[0.9375rem] font-medium text-[var(--ink)] leading-snug">
            {selected.token.gloss}
          </p>

          {/* Optional Khmer definition — rendered only when a verified gloss exists */}
          {kmDefinition && (
            <p lang="km" className="text-sm text-[var(--ink-secondary-text)] leading-snug">
              {kmDefinition}
            </p>
          )}

          {/* Contextual meaning when it differs from the dictionary gloss */}
          {contextualMeaning && (
            <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
              <span className="font-semibold text-[var(--ink-secondary-text)]">In context: </span>
              {contextualMeaning}
            </p>
          )}
        </div>

        {showCloseButton && (
          <IconButton label="Close word inspector" onClick={onClose} className="-mr-2 -mt-1">
            <X className="w-4 h-4" aria-hidden="true" />
          </IconButton>
        )}
      </div>

      {/* 4. Tone sandhi callout */}
      {selected.token.sandhi && (
        <div className="border-l-2 border-[var(--amber-fill)] bg-[var(--amber-soft)]/70 rounded-r-[10px] px-3 py-2 text-xs text-[var(--amber-text)]">
          <span className="font-semibold">Tone sandhi: </span>
          <span className="font-pinyin">
            {selected.token.pinyin} → {selected.token.sandhi}
          </span>
        </div>
      )}

      {selected.tapNotice && (
        <p className="text-xs text-[var(--amber-text)] font-medium">{selected.tapNotice}</p>
      )}

      {/* 5 & 6. Learning actions */}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <Button
          variant={isSelectedLearning || isSelectedMastered ? 'secondary' : 'primary'}
          size="sm"
          onClick={() => onTrackForReview(selected.token, selected.lexemeId)}
          leadingIcon={
            isSelectedLearning || isSelectedMastered ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Plus className="w-3.5 h-3.5" />
            )
          }
        >
          {isSelectedMastered
            ? 'Mastered'
            : isSelectedLearning
              ? 'In Review'
              : 'Add to review'}
        </Button>

        {!isSelectedMastered && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onMarkKnown(selected.token, selected.lexemeId)}
            leadingIcon={<Check className="w-3.5 h-3.5" />}
          >
            Mark known
          </Button>
        )}
      </div>

      {/* 7. Hanzi Lab route */}
      {matchedHanzi && (
        <div className="border-t border-[var(--divider)] pt-3">
          <button
            type="button"
            onClick={() => onOpenInHanziLab(matchedHanzi.char, matchedHanzi.lessonId)}
            className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
          >
            <span>Open Hanzi Lab</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 8. Components, provenance, earlier textbooks & polyphone evolution */}
      <div className="border-t border-[var(--divider)] pt-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-2 py-0.5 rounded-[6px] text-xs font-medium ${provenanceBadgeClass(
              tokenProvenance.kind
            )}`}
          >
            {tokenProvenance.badgeLabel || selected.token.source}
          </span>
        </div>

        {/* Radical & Component breakdown */}
        {tokenHanziInfos.length > 0 && (
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-[0.04em]">
              Components
            </div>
            <div className="space-y-2">
              {tokenHanziInfos.map((info) => (
                <div key={info.char} className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {tokenHanziInfos.length > 1 && (
                      <span className="font-hanzi text-sm font-semibold text-[var(--ink)]">
                        {formatScript(info.char, scriptMode)}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-[6px] bg-[var(--surface-muted)] text-xs text-[var(--ink)]">
                      Radical: {info.radical} ({info.radicalName})
                    </span>
                  </div>
                  {info.components.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {info.components.map((c, cIdx) => (
                        <span
                          key={cIdx}
                          className="px-2 py-0.5 rounded-[6px] bg-[var(--bg)] border border-[var(--divider)] text-xs text-[var(--ink-secondary-text)]"
                        >
                          {c.part} · {c.hint}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Earlier textbooks (Books 1-4) origin disclosures */}
        {tokenProvenance.kind === 'book1-4' &&
          (tokenProvenance.charOrigins.length > 1 ||
            tokenProvenance.glossaryWords.length > 0) && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--ink-muted)] uppercase tracking-[0.04em]">
                Earlier textbooks
              </div>
              {tokenProvenance.charOrigins.length > 1 && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {tokenProvenance.charOrigins.map((o) => {
                      const isExpanded = expandedOriginChar === o.char;
                      return (
                        <button
                          key={o.char}
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => onToggleOriginChar(o.char)}
                          className={`min-h-[44px] px-2.5 py-1 rounded-[8px] border text-xs font-hanzi cursor-pointer transition-colors ${
                            isExpanded
                              ? 'bg-[var(--surface-selected)] border-[var(--accent-fill)]/40 text-[var(--accent-text)] font-semibold'
                              : 'bg-[var(--bg)] border-[var(--border)] text-[var(--ink-secondary-text)] hover:bg-[var(--surface-muted)]'
                          }`}
                        >
                          {formatScript(o.char, scriptMode)} B{o.book}·L{o.lesson}
                        </button>
                      );
                    })}
                  </div>
                  {expandedOriginChar &&
                    (() => {
                      const origin = tokenProvenance.charOrigins.find(
                        (o) => o.char === expandedOriginChar
                      );
                      if (!origin) return null;
                      return (
                        <div className="rounded-[10px] bg-[var(--bg)] border border-[var(--divider)] px-3 py-2 text-xs text-[var(--ink)] leading-relaxed break-words">
                          Book {origin.book} · L{origin.lesson} 《{origin.lessonTitle}》 —{' '}
                          <span className="font-pinyin">{origin.pinyin}</span>: {origin.gloss}
                        </div>
                      );
                    })()}
                </div>
              )}
              {tokenProvenance.glossaryWords.length > 0 && (
                <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                  Books 1–4 例词:{' '}
                  <span className="font-hanzi text-[var(--ink)]">
                    {tokenProvenance.glossaryWords
                      .map((w) => formatScript(w, scriptMode))
                      .join(' · ')}
                  </span>
                </p>
              )}
            </div>
          )}

        {/* Polyphone evolution */}
        {tokenPolyEvolution && (
          <div className="border-l-2 border-[var(--amber-fill)] bg-[var(--amber-soft)]/60 rounded-r-[10px] px-3 py-2.5 text-xs text-[var(--amber-text)] flex items-start gap-2 leading-relaxed">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>多音字 Evolution:</strong> {tokenPolyEvolution.summary}
            </span>
          </div>
        )}

        {/* Example sentence — interactive word lookup */}
        {exampleSentence && (
          <div className="rounded-[10px] bg-[var(--bg)] border border-[var(--divider)] p-3 space-y-1.5">
            <div className="text-xs font-medium text-[var(--ink-muted)]">Example sentence</div>
            <InteractiveSentence
              sentence={exampleSentence}
              targetWord={exampleTarget}
              lessonId={lessonId ?? matchedLexeme?.lessonId}
              scriptMode={scriptMode}
              toneColors={toneColors}
              voiceGender={voiceGender}
              records={records}
              onRefreshData={onRefreshData}
              popoverMode="inline"
              translation={matchedLexeme?.exampleEnglish}
              onOpenInHanziLab={onOpenInHanziLab}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export interface WordInspectorSheetProps extends WordInspectorContentProps {
  open: boolean;
}

/**
 * Responsive mobile/tablet inspector sheet (below `xl`). Only mounted when `!isXlDesktop`
 * so there is never more than one active inspector representation at a time.
 */
export function WordInspectorSheet({ open, ...props }: WordInspectorSheetProps) {
  return (
    <Sheet
      open={open}
      onClose={props.onClose}
      titleId="reader-word-inspector-title"
      backdropLabel="Close word inspector"
      variant="bottom-sheet"
      surfaceClassName="bg-[var(--surface)]"
      header={
        <div className="flex items-center justify-between gap-3 px-5 pb-2.5 pt-1 border-b border-[var(--divider)]">
          <h2
            id="reader-word-inspector-title"
            className="text-sm font-semibold text-[var(--ink)]"
          >
            Word &amp; Hanzi
          </h2>
          <IconButton label="Close word inspector" onClick={props.onClose}>
            <X className="w-4 h-4" aria-hidden="true" />
          </IconButton>
        </div>
      }
    >
      <div className="px-5 py-4 pb-[calc(1.5rem+var(--safe-bottom))]">
        {renderWordInspectorContent({ ...props, showCloseButton: false })}
      </div>
    </Sheet>
  );
}
