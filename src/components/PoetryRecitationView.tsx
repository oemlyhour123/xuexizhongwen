import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Volume2 } from 'lucide-react';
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
import { handleRovingTabKeyDown } from './AccessibleTabs.tsx';
import { ToneColoredWord } from './ToneText.tsx';
import { DisclosureRow, SegmentedControl } from './ui/index.ts';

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
  const [internalPoemId, setInternalPoemId] = useState<PoemMeta['id']>(
    selectedPoemId ?? defaultPoemId
  );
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
    const idx = activePoem.id === 'jiangxue' || activePoem.id === 'zashi' ? 1 : 0;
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

  const poemIds = LESSON7_POEMS.map((p) => p.id);

  return (
    <div className="max-w-[680px] mx-auto space-y-5">
      {/* Poem switcher + Prose fallback */}
      <div className="flex items-center justify-between gap-3 border-b border-[var(--divider)]">
        <div
          role="tablist"
          aria-label="Lesson 7 poems"
          onKeyDown={(e) =>
            handleRovingTabKeyDown(e, poemIds, activePoem.id, (id) =>
              setActivePoemId(id as PoemMeta['id'])
            )
          }
          className="flex items-center gap-1 overflow-x-auto scrollbar-none -mb-px min-w-0"
        >
          {LESSON7_POEMS.map((poem) => {
            const active = poem.id === activePoem.id;
            return (
              <button
                key={poem.id}
                type="button"
                role="tab"
                data-tab-id={poem.id}
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                onClick={() => setActivePoemId(poem.id)}
                className={`min-h-[44px] px-3 border-b-2 text-sm font-songti whitespace-nowrap shrink-0 cursor-pointer transition-[border-color,color] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] ${
                  active
                    ? 'border-[var(--accent-fill)] text-[var(--ink)] font-semibold'
                    : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] font-normal'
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
          className="min-h-[44px] px-2 text-xs font-semibold text-[var(--accent-text)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          Prose view
        </button>
      </div>

      {/* Recitation mode control bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          ariaLabel="Poetry memorization mode"
          mode="pill"
          semantics="radiogroup"
          value={mode}
          onChange={setMode}
          options={RECITATION_MODES}
          className="w-full sm:w-auto overflow-x-auto scrollbar-none"
        />

        {revealedChars.size > 0 && (
          <button
            type="button"
            onClick={() => setRevealedChars(new Set())}
            className="min-h-[44px] px-3 rounded-[10px] text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-soft)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset Blur</span>
          </button>
        )}
      </div>

      {/* Literary poetry sheet */}
      <article
        key={activePoem.id}
        className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] px-6 sm:px-12 py-10 sm:py-12 reader-page-enter editorial-sheet"
      >
        <header className="text-center mb-8 space-y-2">
          <div
            className="text-xs font-mono tracking-[0.06em] text-[var(--ink-muted)] uppercase"
            aria-hidden="true"
          >
            {formatScript(`第${lesson.number}课 · 古诗`, scriptMode)}
          </div>
          <h2
            lang={scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans'}
            className="font-songti text-[clamp(1.75rem,3.5vw,2.5rem)] font-semibold text-[var(--ink)] leading-tight"
          >
            {formatScript(activePoem.title, scriptMode)}
          </h2>
          <p className="text-sm text-[var(--ink-muted)] font-songti">{metaLine}</p>
        </header>

        {activeIllustration && (
          <figure className="max-w-[420px] mx-auto mb-9 space-y-2">
            <div className="rounded-[12px] border border-[var(--divider)] bg-[var(--bg)] p-2">
              <img
                src={activeIllustration.src}
                alt={activeIllustration.alt}
                width={activeIllustration.width}
                height={activeIllustration.height}
                loading="lazy"
                className="w-full h-auto rounded-[8px] object-contain dark:brightness-90 dark:contrast-105"
              />
            </div>
            <figcaption className="text-center text-xs text-[var(--ink-muted)] font-hanzi">
              {formatScript(activeIllustration.captionZh, scriptMode)} ·{' '}
              {activeIllustration.captionEn}
            </figcaption>
          </figure>
        )}

        <div className="space-y-7 max-w-[540px] mx-auto">
          {stanzas.map((stanza) => {
            const isPlaying = playingSentenceId === stanza.sentence.id;
            const hasUnrevealed = stanza.allHiddenKeys.some((k) => !revealedChars.has(k));

            return (
              <section
                key={stanza.sentence.id}
                className={`relative rounded-[14px] px-3 py-2 transition-colors ${
                  isPlaying ? 'bg-[var(--accent-soft)]/35' : ''
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                  <div className="flex-1 space-y-2.5 min-w-0">
                    {stanza.lines.map((line) => (
                      <div
                        key={line.lineIdx}
                        className="font-songti text-[26px] sm:text-[30px] leading-[1.95] tracking-[0.06em] flex flex-wrap items-end justify-center gap-y-2"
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
                          const showRuby = shouldShowPinyin(
                            pinyinMode,
                            entry.token,
                            visibilityState
                          );

                          return (
                            <button
                              key={entry.charKey}
                              type="button"
                              onClick={() =>
                                isHidden ? revealChar(entry.charKey) : onTapToken(entry.token)
                              }
                              aria-label={isHidden ? 'Reveal hidden character' : undefined}
                              className={`inline-flex flex-col items-center min-w-[32px] min-h-[44px] px-0.5 rounded-[8px] cursor-pointer transition-colors ${
                                isHidden
                                  ? 'justify-center mx-0.5 poetry-frosted-pill'
                                  : 'justify-end hover:bg-[var(--surface-muted)]'
                              }`}
                            >
                              {!isHidden && showRuby && entry.pinyinSyllable && (
                                <span
                                  key="ruby"
                                  lang="zh-Latn"
                                  className={`text-[0.6875rem] font-pinyin leading-none mb-0.5 tracking-normal ${
                                    toneColors
                                      ? `tone-${entry.tone}`
                                      : 'text-[var(--ink-muted)]'
                                  }`}
                                >
                                  {entry.pinyinSyllable}
                                </span>
                              )}
                              <span
                                key="char"
                                className={
                                  isHidden ? 'poetry-frosted-mask' : 'poetry-revealed-char'
                                }
                              >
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

                  {/* Audio button beside each couplet (bottom-centered on tiny screens) */}
                  <div className="flex sm:flex-col items-center justify-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPlaySentence(stanza.sentence)}
                      aria-label={`Play audio for ${formatScript(activePoem.title, scriptMode)} couplet`}
                      className={`min-w-[44px] min-h-[44px] rounded-full inline-flex items-center justify-center cursor-pointer border transition-colors ${
                        isPlaying
                          ? 'text-[var(--accent-text)] bg-[var(--surface-selected)] border-[var(--accent-fill)]/35'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] border-transparent'
                      }`}
                    >
                      <Volume2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {hasUnrevealed && (
                  <div className="mt-1.5 flex justify-center">
                    <button
                      type="button"
                      onClick={() => revealStanza(stanza.allHiddenKeys)}
                      className="min-h-[44px] px-3 rounded-[10px] text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-soft)] cursor-pointer transition-colors"
                    >
                      Reveal line
                    </button>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </article>

      {/* Single paraphrase & translation disclosure beneath the poem */}
      <DisclosureRow
        title={
          <span className="font-hanzi">
            Paraphrase &amp; Translation · {formatScript('白话译文', scriptMode)}
          </span>
        }
        subtitle="Plain-language modern Chinese paraphrase and English rendering"
        open={showNotes}
        onToggle={setShowNotes}
      >
        <div className="rounded-[14px] bg-[var(--surface)] border border-[var(--border)] divide-y divide-[var(--divider)] overflow-hidden">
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
      </DisclosureRow>
    </div>
  );
}
