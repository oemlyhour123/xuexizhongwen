import { Lock, PenLine, RotateCcw, Volume2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { getBookNumberFromId } from '../../data/bookCatalog.ts';
import { playMandarinAudio, stopAllAudio, type VoiceGender } from '../../lib/audio.ts';
import { loadHanziData } from '../../lib/hanziLoader.ts';
import { createHanziWriterHost, type HanziWriterHost } from '../../lib/hanziWriterHost.ts';
import { getRelatedWordsForChar, type CharacterTileEntry, type CurriculumLocation, type RelatedWordEntry } from '../../lib/lessonVocabulary.ts';
import { formatScript, type ScriptMode } from '../../lib/scriptConverter.ts';
import { Sheet } from '../Sheet.tsx';
import { Button, IconButton } from '../ui/index.ts';

interface CharacterDetailSheetProps {
  open: boolean;
  entry: CharacterTileEntry | null;
  currentBookId: CurriculumLocation['bookId'];
  currentLessonNumber: number;
  scriptMode: ScriptMode;
  voice: VoiceGender;
  onPracticeWriting: (entry: CharacterTileEntry) => void;
  onClose: () => void;
}

const previewSize = 126;
const reducedMotion = '(prefers-reduced-motion: reduce)';

function StrokeOrderPreview({ char, displayChar, open, lang }: {
  char: string;
  displayChar: string;
  open: boolean;
  lang: string;
}) {
  const canvasRef = useRef<HTMLSpanElement>(null);
  const hostRef = useRef<HanziWriterHost | null>(null);
  const [previewChar, setPreviewChar] = useState<string>();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!open || !canvas) return;
    let closed = false;
    const motion = window.matchMedia(reducedMotion);
    const renderStatic = () => {
      if (motion.matches) void hostRef.current?.getWriter()?.showCharacter({ duration: 0 });
    };
    setPreviewChar(undefined);
    const loadPreview = async () => {
      try {
        return { glyph: displayChar, data: await loadHanziData(displayChar) };
      } catch (error) {
        if (closed || displayChar === char) throw error;
        return { glyph: char, data: await loadHanziData(char) };
      }
    };
    void loadPreview().then(({ glyph, data }) => {
      if (closed) return;
      const host = createHanziWriterHost(canvas);
      hostRef.current = host;
      const styles = getComputedStyle(canvas);
      const writer = host.ensure(glyph, {
        width: previewSize,
        height: previewSize,
        padding: 12,
        showOutline: true,
        showCharacter: motion.matches,
        strokeColor: styles.getPropertyValue('--ink').trim(),
        outlineColor: styles.getPropertyValue('--border-strong').trim(),
        charDataLoader: (_, onLoad) => onLoad(data),
      });
      setPreviewChar(glyph);
      if (!motion.matches) void writer.animateCharacter();
    }).catch(() => {
      if (!closed) setPreviewChar(undefined);
    });
    motion.addEventListener('change', renderStatic);
    return () => {
      closed = true;
      motion.removeEventListener('change', renderStatic);
      const host = hostRef.current;
      hostRef.current = null;
      void host?.getWriter()?.showCharacter({ duration: 0 }).catch(() => {});
      host?.dispose();
    };
  }, [char, displayChar, open]);

  return (
    <div className="shrink-0">
      <button
        type="button"
        aria-label={previewChar ? `Replay stroke order for ${previewChar}` : `Stroke preview for ${displayChar}`}
        disabled={!previewChar}
        className="relative grid size-[132px] place-items-center rounded-[14px] border border-[var(--border)] bg-[var(--bg)] enabled:cursor-pointer enabled:hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        onClick={() => {
          const writer = hostRef.current?.getWriter();
          if (window.matchMedia(reducedMotion).matches) void writer?.showCharacter({ duration: 0 });
          else void writer?.animateCharacter();
        }}
      >
        <span ref={canvasRef} aria-hidden="true" className="pointer-events-none col-start-1 row-start-1" />
        {!previewChar && <span lang={lang} aria-hidden="true" className="col-start-1 row-start-1 font-kaiti text-7xl">{displayChar}</span>}
        {previewChar && <RotateCcw className="absolute right-1.5 bottom-1.5 size-4 text-[var(--ink-muted)]" aria-hidden="true" />}
      </button>
      {previewChar && previewChar !== displayChar && (
        <p className="mt-1.5 text-center text-xs text-[var(--ink-muted)]">Simplified stroke order</p>
      )}
    </div>
  );
}

function groupByLesson(words: RelatedWordEntry[]) {
  const groups = new Map<string, RelatedWordEntry[]>();
  for (const word of words) {
    const key = `${word.bookId}:${word.lessonNumber}`;
    const group = groups.get(key);
    if (group) group.push(word);
    else groups.set(key, [word]);
  }
  return [...groups.values()];
}

export function CharacterDetailSheet({
  open, entry, currentBookId, currentLessonNumber, scriptMode, voice, onPracticeWriting, onClose,
}: CharacterDetailSheetProps) {
  const titleId = useId();
  const lang = scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans';
  const displayChar = entry ? formatScript(entry.char, scriptMode) : '';
  const groups = useMemo(
    () => entry ? groupByLesson(getRelatedWordsForChar(entry.char, currentBookId, currentLessonNumber)) : [],
    [entry, currentBookId, currentLessonNumber]
  );
  useEffect(() => {
    if (!open) return;
    return stopAllAudio;
  }, [open]);

  const speak = (text: string, expectedPinyin: string, tones: readonly number[], lexemeId?: string) => {
    void playMandarinAudio({ text, expectedPinyin, tones, lexemeId, voice, preferNeural: true, strictCompleteWord: true });
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      variant="bottom-sheet"
      panelClassName="sm:max-w-[580px]"
      titleId={titleId}
      backdropLabel="Close character details"
      header={(
        <h2 id={titleId} className="px-5 pt-1 pb-2 font-songti text-lg font-semibold text-[var(--ink)]">
          Character details {entry && <span lang={lang} className="ml-1 font-kaiti">{displayChar}</span>}
        </h2>
      )}
    >
      {entry && (
        <>
          <div className="space-y-5 px-5 pt-2 pb-5">
            <div className="flex items-center gap-4 rounded-[16px] border border-[var(--divider)] bg-[var(--surface-selected)] p-3 sm:gap-5">
              <StrokeOrderPreview char={entry.char} displayChar={displayChar} open={open} lang={lang} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2">
                  <p className="text-xl font-semibold text-[var(--ink)]">{entry.pinyin}</p>
                  <IconButton label={`Hear ${displayChar}`} onClick={() => speak(entry.char, entry.pinyin, [entry.tone], entry.lexemeId)}>
                    <Volume2 className="size-5" aria-hidden="true" />
                  </IconButton>
                </div>
                {entry.en && <p className="text-sm leading-relaxed text-[var(--ink-secondary-text)]">{entry.en}</p>}
              </div>
            </div>
            <section className="space-y-4">
              <h3 className="font-songti text-lg font-semibold text-[var(--ink)]">Related words in lessons</h3>
              {groups.length === 0 && <p className="text-sm text-[var(--ink-muted)]">No related words are listed for this character.</p>}
              {groups.map((words) => {
                const { bookId, lessonNumber, unitNumber } = words[0];
                const book = getBookNumberFromId(bookId);
                return (
                  <div key={`${bookId}:${lessonNumber}`}>
                    <h4 className="border-b border-[var(--divider)] pb-2 text-xs font-semibold tracking-wide text-[var(--ink-muted)]">
                      BOOK {book} · UNIT {unitNumber} · LESSON {lessonNumber}
                    </h4>
                    <ul className="divide-y divide-[var(--divider)]">
                      {words.map((word) => {
                        const displayWord = formatScript(word.word, scriptMode);
                        return (
                          <li key={word.word}>
                            {word.locked ? (
                              <div className="flex min-h-[56px] items-center gap-3 px-2 py-2 text-[var(--ink-muted)]">
                                <Lock className="size-4 shrink-0" aria-hidden="true" />
                                <span lang={lang} className="font-kaiti text-xl font-semibold">{displayWord}</span>
                                <span className="ml-auto text-right text-xs">
                                  Unlocks in Book {getBookNumberFromId(word.unlocksAt.bookId)}, Lesson {word.unlocksAt.lessonNumber}
                                </span>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => speak(word.word, word.pinyin, word.tones, word.lexemeId)}
                                className="grid min-h-[56px] w-full grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 rounded-[8px] px-2 py-2 text-left transition-colors hover:bg-[var(--surface-selected)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
                              >
                                <Volume2 className="size-4 text-[var(--accent-text)]" aria-hidden="true" />
                                <span className="min-w-0">
                                  <span className="block text-sm text-[var(--ink-secondary-text)]">{word.pinyin}</span>
                                  <span lang={lang} className="block font-kaiti text-xl font-bold text-[var(--ink)]">{displayWord}</span>
                                </span>
                                <span className="text-right text-sm text-[var(--ink)]">{word.en}</span>
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </section>
          </div>
          <div className="sticky bottom-0 flex gap-2 border-t border-[var(--divider)] bg-[var(--surface)] px-5 pt-3 pb-[max(0.75rem,var(--safe-bottom))]">
            <Button variant="primary" fullWidth onClick={() => { onClose(); onPracticeWriting(entry); }} leadingIcon={<PenLine className="size-4" />}>
              Practice writing
            </Button>
            <Button onClick={onClose}>Close</Button>
          </div>
        </>
      )}
    </Sheet>
  );
}
