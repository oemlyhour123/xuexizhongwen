import { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Headphones, ListChecks, PenLine, Plus } from 'lucide-react';
import { pinyin } from 'pinyin-pro';
import { ALL_LESSONS, PREREQS_CATALOG } from '../data/curriculum.ts';
import { getBook1To4Lesson } from '../data/zhongwenBridge.ts';
import { ZHONGWEN_BOOK_VOLUMES, type ZhongwenBookNumber } from '../data/bookCatalog.ts';
import { playMandarinAudio, stopAllAudio } from '../lib/audio.ts';
import { enrollLessonIntoFsrs, type AppSettings } from '../lib/db.ts';
import type { StudyRecord } from '../lib/fsrs.ts';
import type { TextToken } from '../types/curriculum.ts';
import { BookCoverImage } from './BookCoverImage.tsx';
import { OriginalReading } from './OriginalReading.tsx';
import { StrokeQuizCanvas } from './StrokeQuizCanvas.tsx';
import { InteractiveSentence } from './study/InteractiveSentence.tsx';
import { Button } from './ui/index.ts';
import './LessonStudio.css';

const MODES = ['Reader', 'Write', 'Listen', 'Quiz'] as const;
const MODE_ICONS = [BookOpen, PenLine, Headphones, ListChecks];

interface StudioWord {
  char: string;
  pinyin: string;
  gloss: string;
}

interface StudioLine {
  text: string;
  en: string;
  py: string;
  tokens?: TextToken[];
  targetWord?: string;
  lessonId: string;
}

export interface LessonStudioProps {
  theme?: 'light' | 'dark' | 'system';
  settings: AppSettings;
  records?: StudyRecord[];
  onRefreshData?: () => void;
  onOpenReader?: (lessonId: string) => void;
  onOpenInHanziLab?: (char: string, lessonId: string) => void;
  onOpenQuiz?: (lessonId: string) => void;
}

function lessonIdFor(book: number, num: number): string {
  return (book === 5 ? '' : `b${book}-`) + `lesson-${num}`;
}

function buildLessonData(b: number, n: number) {
  const full = b === 5 ? ALL_LESSONS[n - 1] : undefined;
  const short = getBook1To4Lesson(b, n);
  const words: StudioWord[] =
    full?.hanzi ??
    PREREQS_CATALOG.filter((x) => x.book === b && x.lesson === n).map((x) => ({
      char: x.char,
      pinyin: x.pinyin,
      gloss: x.gloss,
    }));
  const lessonId = full?.id ?? lessonIdFor(b, n);
  const lines: StudioLine[] = full
    ? full.mainText.map((s) => {
        const text = s.tokens.map((t) => t.text).join('');
        const targetWord =
          full.vocab.find((v) => text.includes(v.word))?.word ??
          full.hanzi.find((h) => text.includes(h.char))?.char;
        return {
          text,
          en: s.translation,
          py: s.tokens
            .map((t) => t.pinyin)
            .filter(Boolean)
            .join(' '),
          tokens: s.tokens,
          targetWord,
          lessonId,
        };
      })
    : short?.keySentence
      ? [
          {
            text: short.keySentence,
            en: short.keySentenceEn ?? '',
            py: pinyin(short.keySentence),
            lessonId,
          },
        ]
      : [];
  return {
    title: full?.title ?? short?.title ?? '',
    en: full?.titleEn ?? short?.titleEn ?? '',
    words,
    lines,
    lessonId,
  };
}

function shuffle<T>(items: T[]) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Token-unified Books 1–5 quick-practice studio. Rendered inside the Dashboard
 * `Books 1–5 Studio` panel; uses semantic design tokens, authentic cover
 * thumbnails for the volume selector, and `InteractiveSentence` for reading
 * lines so every example word can be inspected and saved safely.
 */
export function LessonStudio({
  settings,
  records = [],
  onRefreshData,
  onOpenReader,
  onOpenInHanziLab,
  onOpenQuiz,
}: LessonStudioProps) {
  const [b, book] = useState<ZhongwenBookNumber>(1);
  const [n, num] = useState(1);
  const [m, mode] = useState(-1);
  const data = buildLessonData(b, n);
  const theme = settings.theme;

  return (
    <section className="ls" aria-label="Lesson studio">
      <div className="ls-top">
        <strong>中文 · Lesson studio</strong>
        <small>UNIT {Math.ceil(n / 3)} / 4</small>
      </div>

      <div className="ls-books" role="group" aria-label="Choose textbook volume">
        {ZHONGWEN_BOOK_VOLUMES.map((v) => (
          <button
            key={v.book}
            type="button"
            aria-pressed={b === v.book}
            aria-label={`Book ${v.book} · ${v.titleEn}`}
            onClick={() => {
              book(v.book);
              num(1);
              mode(-1);
            }}
          >
            <span className="ls-book-cover">
              <BookCoverImage
                src={v.coverSrc}
                alt={v.coverAlt}
                titleZh={v.titleZh}
                titleEn={v.titleEn}
                hskBadge={v.hskBadge}
                accentVar={v.accentVar}
                softVar={v.softVar}
                textVar={v.textVar}
                size="thumb"
              />
            </span>
            <span className="ls-book-label">
              <span lang="zh-Hans">{v.shortZh}</span>
              <small>Book {v.book}</small>
            </span>
          </button>
        ))}
      </div>

      <select
        aria-label="Choose lesson"
        value={n}
        onChange={(e) => {
          num(Number(e.target.value));
          mode(-1);
        }}
      >
        {Array.from({ length: 12 }, (_, i) => {
          const l = buildLessonData(b, i + 1);
          return (
            <option key={i} value={i + 1}>
              {i + 1}. {l.title} · {l.en}
            </option>
          );
        })}
      </select>

      <div className="ls-tabs">
        {MODES.map((x, i) => {
          const Icon = MODE_ICONS[i];
          return (
            <button
              key={x}
              type="button"
              aria-pressed={m === i}
              onClick={() => mode(i)}
            >
              <Icon size={18} aria-hidden="true" />
              {x}
            </button>
          );
        })}
      </div>

      {m >= 0 && (
        <Practice
          key={[b, n, m].join('-')}
          b={b}
          n={n}
          m={m}
          lessonId={data.lessonId}
          data={data}
          theme={theme}
          settings={settings}
          records={records}
          onRefreshData={onRefreshData}
          onOpenReader={onOpenReader}
          onOpenInHanziLab={onOpenInHanziLab}
          onOpenQuiz={onOpenQuiz}
          close={() => mode(-1)}
        />
      )}
    </section>
  );
}

function Practice({
  b,
  n,
  m,
  lessonId,
  data,
  theme,
  settings,
  records,
  onRefreshData,
  onOpenReader,
  onOpenInHanziLab,
  onOpenQuiz,
  close,
}: {
  b: ZhongwenBookNumber;
  n: number;
  m: number;
  lessonId: string;
  data: ReturnType<typeof buildLessonData>;
  theme: 'light' | 'dark' | 'system';
  settings: AppSettings;
  records: StudyRecord[];
  onRefreshData?: () => void;
  onOpenReader?: (lessonId: string) => void;
  onOpenInHanziLab?: (char: string, lessonId: string) => void;
  onOpenQuiz?: (lessonId: string) => void;
  close: () => void;
}) {
  const { words, lines } = data;
  const [i, index] = useState(0);
  const [py, toggle] = useState(true);
  const [en, translate] = useState(false);
  const [msg, status] = useState('');
  const [round, reset] = useState(() =>
    shuffle(words).map((w) => ({
      w,
      opts: shuffle([
        w,
        ...shuffle(
          words.filter(
            (x) => x.char !== w.char && x.gloss !== w.gloss && x.pinyin !== w.pinyin
          )
        ).slice(0, 3),
      ]),
    }))
  );
  const [answer, pick] = useState('');
  const [score, count] = useState(0);
  const [heard, listen] = useState(false);
  const [enrolling, setEnrolling] = useState(false);

  useEffect(() => () => stopAllAudio(), [i]);

  function play(text: string, rate = 1) {
    status('');
    void playMandarinAudio({
      text,
      lessonCharacter: words.some((word) => word.char === text),
      rate,
      onStart: () => listen(true),
      onError: (code, s) => {
        if (code !== 'interrupted') status(s);
      },
    });
  }

  const q = round[i];
  const w = words[i] ?? words[0];

  return (
    <div className="ls-body">
      {m === 0 && (
        <>
          {b < 5 && <OriginalReading book={b} lesson={n} />}
          <div className="ls-row">
            <small>
              {b === 5 ? 'Main text' : lines.length ? 'Key sentence' : 'Character primer'}
            </small>
            <div className="ls-row-actions">
              <button type="button" aria-pressed={py} onClick={() => toggle(!py)}>
                Pinyin
              </button>
              <button type="button" aria-pressed={en} onClick={() => translate(!en)}>
                English
              </button>
            </div>
          </div>

          {lines.map((l, j) => (
            <div className="ls-line" key={j}>
              <InteractiveSentence
                sentence={l.text}
                targetWord={l.targetWord}
                preTokens={l.tokens}
                lessonId={l.lessonId}
                scriptMode={settings.scriptMode}
                toneColors={settings.toneColors}
                voiceGender={settings.voiceGender}
                records={records}
                onRefreshData={onRefreshData}
                popoverMode="inline"
                showPinyin={py}
                sentencePinyin={l.py}
                translation={en ? l.en : undefined}
                showAudioButton
                onOpenInHanziLab={onOpenInHanziLab}
              />
            </div>
          ))}

          {words.length > 0 && (
            <div className="ls-words">
              {words.map((x) => (
                <button
                  key={x.char}
                  type="button"
                  aria-label={`Play ${x.char}`}
                  onClick={() => play(x.char)}
                >
                  <span lang="zh-Hans">{x.char}</span>
                  {py && <small>{x.pinyin}</small>}
                  {en && <span className="ls-word-gloss">{x.gloss}</span>}
                </button>
              ))}
            </div>
          )}

          {b === 5 && (
            <div className="ls-quick-links">
              {onOpenReader && (
                <Button
                  variant="secondary"
                  size="sm"
                  trailingIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => onOpenReader(lessonId)}
                >
                  Open in Reader
                </Button>
              )}
              {onOpenInHanziLab && words[0] && (
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() => onOpenInHanziLab(words[0].char, lessonId)}
                >
                  Open in Hanzi Lab
                </Button>
              )}
              {onOpenQuiz && (
                <Button variant="quiet" size="sm" onClick={() => onOpenQuiz(lessonId)}>
                  Lesson Quiz
                </Button>
              )}
            </div>
          )}
        </>
      )}

      {m === 1 && (
        <>
          {w ? (
            <>
              <div className="ls-row">
                <button
                  type="button"
                  onClick={() => index((i + words.length - 1) % words.length)}
                >
                  ← Previous
                </button>
                <span className="ls-position">
                  {i + 1} / {words.length}
                </span>
                <button type="button" onClick={() => index((i + 1) % words.length)}>
                  Next →
                </button>
              </div>
              <p className="ls-word-heading">
                {w.char} · {w.pinyin} · {w.gloss}
              </p>
              <StrokeQuizCanvas key={w.char} word={w.char} theme={theme} mode="guided" />
            </>
          ) : (
            <p className="ls-empty">No characters listed for this lesson.</p>
          )}
        </>
      )}

      {m >= 2 &&
        (q && words.length > 0 ? (
          <>
            <div className="ls-row">
              <small>
                {i + 1} / {round.length}
              </small>
              <strong>{score} correct</strong>
            </div>
            {m === 2 ? (
              <>
                <p>Which character did you hear?</p>
                <div className="ls-row-actions ls-row-center">
                  <button type="button" onClick={() => play(q.w.char)}>
                    ▶ Play
                  </button>
                  <button type="button" onClick={() => play(q.w.char, 0.65)}>
                    Slow
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>Choose the meaning</p>
                <span className="ls-quiz-char">{q.w.char}</span>
              </>
            )}
            <div className="ls-options">
              {q.opts.map((x) => (
                <button
                  key={x.char}
                  type="button"
                  disabled={!!answer || (m === 2 && !heard)}
                  aria-pressed={!!answer && x.char === q.w.char}
                  onClick={() => {
                    pick(x.char);
                    if (x.char === q.w.char) count(score + 1);
                  }}
                >
                  {m === 2 ? x.char : x.gloss}
                </button>
              ))}
            </div>
            {answer && (
              <p role="status">
                {answer === q.w.char ? 'Correct' : 'Review'} · {q.w.char} {q.w.pinyin} —{' '}
                {q.w.gloss}
              </p>
            )}
            {answer && (
              <div className="ls-row ls-row-center">
                <button
                  type="button"
                  onClick={() => {
                    index(i + 1);
                    pick('');
                    listen(false);
                  }}
                >
                  Next →
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <p>
              {score} / {round.length} correct
            </p>
            <div className="ls-row ls-row-center">
              <button
                type="button"
                onClick={() => {
                  reset(
                    shuffle(round).map((item) => ({
                      ...item,
                      opts: shuffle(item.opts),
                    }))
                  );
                  index(0);
                  count(0);
                }}
              >
                Try again
              </button>
            </div>
          </>
        ))}

      <p role="status" className="ls-status">
        {msg}
      </p>

      <div className="ls-row ls-footer">
        <button
          type="button"
          disabled={enrolling}
          onClick={async () => {
            setEnrolling(true);
            try {
              const added = await enrollLessonIntoFsrs(lessonId);
              status(added ? added + ' added to review' : 'Already in review');
              onRefreshData?.();
            } catch {
              status('Could not save review items.');
            } finally {
              setEnrolling(false);
            }
          }}
        >
          <Plus size={16} aria-hidden="true" /> Add to review
        </button>
        <button type="button" onClick={close}>
          Close
        </button>
      </div>
    </div>
  );
}
