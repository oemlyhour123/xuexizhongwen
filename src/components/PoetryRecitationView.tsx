import { useEffect, useMemo, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, RotateCcw, Volume2 } from 'lucide-react';
import { getLessonIllustrations } from '../data/lessonIllustrations.ts';
import { LESSON7_POEMS, POETRY_PARAPHRASES, type PoemMeta } from '../data/poetryParaphrases.ts';
import {
  shouldShowPinyin,
  splitMarkedSyllables,
  type AdaptiveVisibilityState,
  type PinyinMode,
} from '../lib/pinyinTools.ts';
import { convertTokensToScript, formatScript, type ScriptMode } from '../lib/scriptConverter.ts';
import type { LessonData, Sentence, TextToken, ToneNum } from '../types/curriculum.ts';
import { ToneColoredWord } from './ToneText.tsx';

export interface PoetryRecitationViewProps {
  lesson: LessonData;
  initialRegister: 'main' | 'reading';
  selectedPoemId?: PoemMeta['id'];
  onSelectedPoemChange?: (poemId: PoemMeta['id']) => void;
  scriptMode: ScriptMode;
  pinyinMode: PinyinMode;
  toneColors: boolean;
  toneColorScope?: 'pinyin-only' | 'hanzi';
  visibilityState: AdaptiveVisibilityState;
  playingSentenceId: string | null;
  onPlaySentence: (sentence: Sentence) => void;
  onTapToken: (token: TextToken) => void;
  onSwitchToStandardReader: () => void;
}

type RecitationMode = 'read' | 'hide-endings' | 'alternate-lines' | 'full-recite';

const RECITATION_MODES: ReadonlyArray<{ id: RecitationMode; label: string }> = [
  { id: 'read', label: 'Read' },
  { id: 'hide-endings', label: 'Hide Endings' },
  { id: 'alternate-lines', label: 'Alternate Lines' },
  { id: 'full-recite', label: 'Full Recite' },
];

const LINE_BREAK_PUNCT = /[，。？！；]/;
const HANZI_CHAR_RE = /\p{Script=Han}/u;

interface CharEntry {
  charKey: string;
  ch: string;
  displayChar: string;
  token: TextToken;
  charIndexInToken: number;
  pinyinSyllable: string;
  tone: ToneNum;
  isPunct: boolean;
}

interface ParsedLine {
  lineIdx: number;
  entries: CharEntry[];
  hiddenKeys: Set<string>;
}

interface ParsedStanza {
  sentence: Sentence;
  lines: ParsedLine[];
  allHiddenKeys: string[];
}

function buildStanzas(
  sentences: Sentence[],
  mode: RecitationMode,
  scriptMode: ScriptMode
): ParsedStanza[] {
  let globalLineIdx = 0;

  return sentences.map((sentence) => {
    const rawLines: CharEntry[][] = [];
    let currentLine: CharEntry[] = [];
    const convertedTokens = convertTokensToScript(sentence.tokens, scriptMode);

    sentence.tokens.forEach((token, tokIdx) => {
      const chars = Array.from(token.text);
      const displayChars = Array.from(convertedTokens[tokIdx] ?? token.text);
      const hanziCount = chars.filter((c) => HANZI_CHAR_RE.test(c)).length;
      const syllables =
        token.source === 'punct' ? [] : splitMarkedSyllables(token.pinyin, hanziCount);

      let hanziIdx = 0;
      chars.forEach((ch, charIdx) => {
        const isPunct = token.source === 'punct' || !HANZI_CHAR_RE.test(ch);
        const entry: CharEntry = {
          charKey: `${sentence.id}-${tokIdx}-${charIdx}`,
          ch,
          displayChar: displayChars[charIdx] ?? ch,
          token,
          charIndexInToken: charIdx,
          pinyinSyllable: isPunct ? '' : syllables[hanziIdx] ?? '',
          tone: isPunct ? 5 : token.tones[hanziIdx] ?? 5,
          isPunct,
        };
        if (!isPunct) hanziIdx += 1;
        currentLine.push(entry);

        if (LINE_BREAK_PUNCT.test(ch)) {
          rawLines.push(currentLine);
          currentLine = [];
        }
      });
    });

    if (currentLine.length > 0) {
      rawLines.push(currentLine);
    }

    const allHiddenKeys: string[] = [];
    const lines: ParsedLine[] = rawLines.map((entries) => {
      const lineIdx = globalLineIdx;
      globalLineIdx += 1;
      const hiddenKeys = new Set<string>();

      const hanziEntries = entries.filter((e) => !e.isPunct);
      if (mode === 'full-recite') {
        for (const e of hanziEntries) {
          hiddenKeys.add(e.charKey);
        }
      } else if (mode === 'alternate-lines') {
        if (lineIdx % 2 === 1) {
          for (const e of hanziEntries) {
            hiddenKeys.add(e.charKey);
          }
        }
      } else if (mode === 'hide-endings') {
        const tail = hanziEntries.slice(-2);
        for (const e of tail) {
          hiddenKeys.add(e.charKey);
        }
      }

      for (const k of hiddenKeys) {
        allHiddenKeys.push(k);
      }

      return { lineIdx, entries, hiddenKeys };
    });

    return { sentence, lines, allHiddenKeys };
  });
}

export function PoetryRecitationView({
  lesson,
  initialRegister,
  selectedPoemId,
  onSelectedPoemChange,
  scriptMode,
  pinyinMode,
  toneColors,
  toneColorScope = 'pinyin-only',
  visibilityState,
  playingSentenceId,
  onPlaySentence,
  onTapToken,
  onSwitchToStandardReader,
}: PoetryRecitationViewProps) {
  const defaultPoemId: PoemMeta['id'] = initialRegister === 'reading' ? 'chilege' : 'youziyin';
  const [internalPoemId, setInternalPoemId] = useState<PoemMeta['id']>(selectedPoemId ?? defaultPoemId);
  const activePoemId = selectedPoemId ?? internalPoemId;
  const setActivePoemId = (id: PoemMeta['id']) => {
    setInternalPoemId(id);
    onSelectedPoemChange?.(id);
  };
  const [mode, setMode] = useState<RecitationMode>('read');
  const [revealedChars, setRevealedChars] = useState<Set<string>>(() => new Set());
  const [showNotes, setShowNotes] = useState(false);

  useEffect(() => {
    if (selectedPoemId) {
      setInternalPoemId(selectedPoemId);
    } else {
      const next = initialRegister === 'reading' ? 'chilege' : 'youziyin';
      setInternalPoemId(next);
      onSelectedPoemChange?.(next);
    }
  }, [initialRegister, selectedPoemId, onSelectedPoemChange]);

  useEffect(() => {
    setRevealedChars(new Set());
  }, [mode, activePoemId]);

  useEffect(() => {
    if (!showNotes) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowNotes(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showNotes]);

  const activePoem = useMemo(
    () => LESSON7_POEMS.find((p) => p.id === activePoemId) ?? LESSON7_POEMS[0],
    [activePoemId]
  );

  const activeIllustration = useMemo(() => {
    const plates = getLessonIllustrations(lesson.id, activePoem.register);
    const idx =
      activePoem.id === 'jiangxue' || activePoem.id === 'zashi' ? 1 : 0;
    return plates[idx] ?? null;
  }, [lesson.id, activePoem.id, activePoem.register]);

  const sentenceMap = useMemo(() => {
    const map = new Map<string, Sentence>();
    for (const s of [...lesson.mainText, ...lesson.readingText]) {
      map.set(s.id, s);
    }
    return map;
  }, [lesson.mainText, lesson.readingText]);

  const poemSentences = useMemo(
    () =>
      activePoem.sentenceIds
        .map((id) => sentenceMap.get(id))
        .filter((s): s is Sentence => Boolean(s)),
    [activePoem, sentenceMap]
  );

  const stanzas = useMemo(
    () => buildStanzas(poemSentences, mode, scriptMode),
    [poemSentences, mode, scriptMode]
  );

  const revealChar = (charKey: string) => {
    setRevealedChars((prev) => {
      if (prev.has(charKey)) return prev;
      const next = new Set(prev);
      next.add(charKey);
      return next;
    });
  };

  const revealStanza = (keys: string[]) => {
    setRevealedChars((prev) => {
      const next = new Set(prev);
      for (const k of keys) next.add(k);
      return next;
    });
  };

  const metaLine = activePoem.dynasty.includes('民歌')
    ? formatScript(activePoem.dynasty, scriptMode)
    : `[${formatScript(activePoem.dynasty, scriptMode)}] ${formatScript(activePoem.poet, scriptMode)}`;

  return (
    <div className="max-w-[680px] mx-auto space-y-4">
      {/* Top 4-poem selector row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Lesson 7 poems"
          className="bg-[var(--surface-muted)] p-1 rounded-xl inline-flex flex-wrap gap-0.5 border border-[var(--border)]"
        >
          {LESSON7_POEMS.map((poem) => {
            const active = poem.id === activePoem.id;
            return (
              <button
                key={poem.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActivePoemId(poem.id)}
                className={`min-h-[44px] px-3 rounded-lg text-xs font-hanzi transition-colors ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                }`}
              >
                {formatScript(poem.title, scriptMode)}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onSwitchToStandardReader}
          className="min-h-[44px] px-2.5 text-xs font-medium text-[var(--accent-text)] hover:underline inline-flex items-center gap-1"
        >
          Prose view
        </button>
      </div>

      {/* Recitation mode control bar */}
      <div className="space-y-2">
        <div
          role="radiogroup"
          aria-label="Poetry memorization mode"
          className="bg-[var(--surface-muted)] p-1 rounded-xl grid grid-cols-2 sm:grid-cols-4 gap-1 border border-[var(--border)]"
        >
          {RECITATION_MODES.map((opt) => {
            const active = mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setMode(opt.id)}
                className={`min-h-[44px] rounded-lg text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {revealedChars.size > 0 && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setRevealedChars(new Set())}
              className="min-h-[44px] px-3 rounded-lg text-xs font-medium text-[var(--accent-text)] hover:bg-[var(--accent-soft)] inline-flex items-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset Blur
            </button>
          </div>
        )}
      </div>

      {/* Minimalist literary sheet */}
      <article className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] px-6 sm:px-10 py-8 sm:py-10 reader-page-enter editorial-sheet" key={activePoem.id}>
        <header className="text-center mb-6">
          <h2 className="font-songti text-2xl sm:text-3xl font-semibold text-[var(--ink)]">
            {formatScript(activePoem.title, scriptMode)}
          </h2>
          <p className="text-sm text-[var(--ink-muted)] mt-1.5 font-hanzi">{metaLine}</p>
        </header>

        {activeIllustration && (
          <figure className="max-w-[460px] mx-auto mb-7 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2">
            <img
              src={activeIllustration.src}
              alt={activeIllustration.alt}
              width={activeIllustration.width}
              height={activeIllustration.height}
              loading="lazy"
              className="w-full h-auto rounded-lg object-contain dark:brightness-90 dark:contrast-105"
            />
            <figcaption className="mt-1.5 text-center text-[0.6875rem] text-[var(--ink-muted)] font-hanzi">
              {formatScript(activeIllustration.captionZh, scriptMode)} · {activeIllustration.captionEn}
            </figcaption>
          </figure>
        )}

        <div className="space-y-6">
          {stanzas.map((stanza) => {
            const isPlaying = playingSentenceId === stanza.sentence.id;
            const hasUnrevealed = stanza.allHiddenKeys.some((k) => !revealedChars.has(k));

            return (
              <section key={stanza.sentence.id} className="space-y-2.5">
                <div className="space-y-2.5">
                  {stanza.lines.map((line) => (
                    <div
                      key={line.lineIdx}
                      className="font-songti text-[28px] leading-[1.9] tracking-[0.06em] flex flex-wrap items-end justify-center gap-y-2"
                    >
                      {line.entries.map((entry) => {
                        const displayChar = entry.displayChar;

                        if (entry.isPunct) {
                          return (
                            <span
                              key={entry.charKey}
                              className="inline-flex items-end min-h-[44px] text-[var(--ink-muted)] select-none"
                              aria-hidden="true"
                            >
                              {displayChar}
                            </span>
                          );
                        }

                        const isHidden =
                          line.hiddenKeys.has(entry.charKey) && !revealedChars.has(entry.charKey);
                        const showRuby = shouldShowPinyin(pinyinMode, entry.token, visibilityState);

                        return (
                          <button
                            key={entry.charKey}
                            type="button"
                            onClick={() =>
                              isHidden ? revealChar(entry.charKey) : onTapToken(entry.token)
                            }
                            aria-label={isHidden ? 'Reveal hidden character' : undefined}
                            className={`inline-flex flex-col items-center min-w-[32px] min-h-[44px] px-0.5 rounded-md transition-colors ${
                              isHidden
                                ? 'justify-center mx-0.5 poetry-frosted-pill'
                                : 'justify-end hover:bg-[var(--surface-muted)]'
                            }`}
                          >
                            {!isHidden && showRuby && entry.pinyinSyllable && (
                              <span
                                key="ruby"
                                className={`text-[0.6875rem] font-mono leading-none mb-0.5 tracking-normal ${
                                  toneColors
                                    ? `tone-${entry.tone}`
                                    : 'text-[var(--ink-muted)]'
                                }`}
                              >
                                {entry.pinyinSyllable}
                              </span>
                            )}
                            <span key="char" className={isHidden ? 'poetry-frosted-mask' : 'poetry-revealed-char'}>
                              <ToneColoredWord
                                text={displayChar}
                                tones={[entry.tone]}
                                enabled={!isHidden && toneColors && toneColorScope === 'hanzi'}
                                className="leading-[1.35]"
                              />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>

                {/* Subtle per-stanza controls */}
                <div className="mt-2 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPlaySentence(stanza.sentence)}
                    aria-label={`Play audio for ${formatScript(activePoem.title, scriptMode)} couplet`}
                    className={`min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center transition-colors border ${
                      isPlaying
                        ? 'text-[var(--accent-text)] bg-[var(--accent-soft)] border-[var(--border)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] border-transparent'
                    }`}
                  >
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                  </button>

                  {hasUnrevealed && (
                    <button
                      type="button"
                      onClick={() => revealStanza(stanza.allHiddenKeys)}
                      className="min-h-[44px] px-3 rounded-xl text-xs font-medium text-[var(--accent-text)] hover:bg-[var(--accent-soft)] transition-colors"
                    >
                      Reveal line
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </article>

      {/* Bottom drawer toggle for paraphrase & English translation */}
      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => setShowNotes((open) => !open)}
          aria-expanded={showNotes}
          className="min-h-[44px] px-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] shadow-[var(--shadow-subtle)] inline-flex items-center gap-1.5 transition-colors font-hanzi"
        >
          <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Paraphrase &amp; Translation · {formatScript('白话译文', scriptMode)}</span>
          {showNotes ? (
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {showNotes && (
        <div className="panel-reveal rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] divide-y divide-[var(--border)] overflow-hidden">
          {poemSentences.map((sentence) => {
            const classicalLine = sentence.tokens.map((tok) => tok.text).join('');
            const paraphrase = POETRY_PARAPHRASES[sentence.id] ?? '';
            return (
              <div key={sentence.id} className="px-5 py-4 space-y-1.5">
                <p className="font-songti text-sm text-[var(--ink-muted)]">
                  {formatScript(classicalLine, scriptMode)}
                </p>
                <p className="font-hanzi text-sm text-[var(--ink)] leading-relaxed">
                  {formatScript(paraphrase, scriptMode)}
                </p>
                <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                  {sentence.translation}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
