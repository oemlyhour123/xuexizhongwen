import { OriginalReading } from "./OriginalReading";
﻿import { useEffect, useState } from "react";
import {
  BookOpen,
  PenLine,
  Headphones,
  ListChecks,
  Volume2,
} from "lucide-react";
import { ALL_LESSONS, PREREQS_CATALOG } from "../data/curriculum";
import { getBook1To4Lesson } from "../data/zhongwenBridge";
import { ZHONGWEN_BOOK_VOLUMES } from "../data/bookCatalog";
import { playMandarinAudio, stopAllAudio } from "../lib/audio";
import { enrollLessonIntoFsrs } from "../lib/db";
import { StrokeQuizCanvas } from "./StrokeQuizCanvas";
import { pinyin } from "pinyin-pro";
import "./LessonStudio.css";

const modes = ["Reader", "Write", "Listen", "Quiz"];
const icons = [BookOpen, PenLine, Headphones, ListChecks];
function lesson(b: number, n: number) {
  const full = b === 5 ? ALL_LESSONS[n - 1] : undefined;
  const short = getBook1To4Lesson(b, n);
  const words: { char: string; pinyin: string; gloss: string }[] =
    full?.hanzi ??
    PREREQS_CATALOG.filter((x) => x.book === b && x.lesson === n);
  const lines =
    full?.mainText.map((s) => ({
      text: s.tokens.map((t) => t.text).join(""),
      en: s.translation,
      py: s.tokens
        .map((t) => t.pinyin)
        .filter(Boolean)
        .join(" "),
    })) ??
    (short?.keySentence
      ? [
          {
            text: short.keySentence,
            en: short.keySentenceEn,
            py: pinyin(short.keySentence),
          },
        ]
      : []);
  return {
    title: full?.title ?? short?.title,
    en: full?.titleEn ?? short?.titleEn,
    words,
    lines,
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
export function LessonStudio({
  theme,
}: {
  theme: "light" | "dark" | "system";
}) {
  const [b, book] = useState(1),
    [n, num] = useState(1),
    [m, mode] = useState(-1);
  const data = lesson(b, n);
  return (
    <section className="ls" aria-label="Lesson studio">
      <div className="ls-top">
        <strong>中文 · Lesson studio</strong>
        <small>UNIT {Math.ceil(n / 3)} / 4</small>
      </div>
      <div className="ls-books">
        {ZHONGWEN_BOOK_VOLUMES.map((v) => (
          <button
            key={v.book}
            aria-pressed={b === v.book}
            onClick={() => {
              book(v.book);
              num(1);
            }}
          >
            <span>{v.titleZh}</span>Book {v.book}
          </button>
        ))}
      </div>
      <select
        aria-label="Choose lesson"
        value={n}
        onChange={(e) => num(+e.target.value)}
      >
        {Array.from({ length: 12 }, (_, i) => {
          const l = lesson(b, i + 1);
          return (
            <option key={i} value={i + 1}>
              {i + 1}. {l.title} · {l.en}
            </option>
          );
        })}
      </select>
      <div className="ls-tabs">
        {modes.map((x, i) => {
          const Icon = icons[i];
          return (
            <button key={x} aria-pressed={m === i} onClick={() => mode(i)}>
              <Icon size={18} />
              {x}
            </button>
          );
        })}
      </div>
      {m >= 0 && (
        <Practice
          key={[b, n, m].join("-")}
          {...{ b, n, m, data, theme }}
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
  data,
  theme,
  close,
}: {
  b: number;
  n: number;
  m: number;
  data: ReturnType<typeof lesson>;
  theme: "light" | "dark" | "system";
  close: () => void;
}) {
  const { words, lines } = data;
  const [i, index] = useState(0),
    [py, toggle] = useState(true),
    [en, translate] = useState(false),
    [msg, status] = useState("");
  const [round, reset] = useState(() =>
    shuffle(words).map((w) => ({
      w,
      opts: shuffle([
        w,
        ...shuffle(
          words.filter(
            (x) =>
              x.char !== w.char && x.gloss !== w.gloss && x.pinyin !== w.pinyin,
          ),
        ).slice(0, 3),
      ]),
    })),
  );
  const [answer, pick] = useState(""),
    [score, count] = useState(0),
    [heard, listen] = useState(false);
  useEffect(() => () => stopAllAudio(), [i]);
  function play(text: string, rate = 1) {
    status("");
    void playMandarinAudio({
      text,
      lessonCharacter: words.some(word => word.char === text),
      rate,
      onStart: () => listen(true),
      onError: (code, s) => {
        if (code !== "interrupted") status(s);
      },
    });
  }
  const q = round[i],
    w = words[i];
  return (
    <div className="ls-body">
      {m === 0 && (
        <>
          {b < 5 && <OriginalReading book={b} lesson={n} />}
          <div className="ls-row">
            <small>
              {b === 5
                ? "Main text"
                : lines.length
                  ? "Key sentence"
                  : "Character primer"}
            </small>
            <button aria-pressed={py} onClick={() => toggle(!py)}>
              Pinyin
            </button>
            <button aria-pressed={en} onClick={() => translate(!en)}>
              English
            </button>
          </div>
          {lines.map((l, j) => (
            <button className="ls-line" key={j} onClick={() => play(l.text)}>
              <Volume2 size={17} />
              {py && <small>{l.py}</small>}
              <span lang="zh">{l.text}</span>
              {en && l.en}
            </button>
          ))}
          <div className="ls-words">
            {words.map((x) => (
              <button key={x.char} onClick={() => play(x.char)}>
                <span>{x.char}</span>
                {py && <small>{x.pinyin}</small>}
                {en && x.gloss}
              </button>
            ))}
          </div>
          {b === 5 && <a href={"/b5/lesson/" + n}>Open annotated reader →</a>}
        </>
      )}
      {m === 1 && (
        <>
          <div className="ls-row">
            <button
              onClick={() => index((i + words.length - 1) % words.length)}
            >
              ← Previous
            </button>
            {i + 1} / {words.length}
            <button onClick={() => index((i + 1) % words.length)}>
              Next →
            </button>
          </div>
          <p>
            {w.char} · {w.pinyin} · {w.gloss}
          </p>
          <StrokeQuizCanvas
            key={w.char}
            word={w.char}
            theme={theme}
            mode="guided"
          />
        </>
      )}
      {m >= 2 &&
        (q ? (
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
                <div className="ls-row">
                  <button onClick={() => play(q.w.char)}>▶ Play</button>
                  <button onClick={() => play(q.w.char, 0.65)}>Slow</button>
                </div>
              </>
            ) : (
              <>
                <p>Choose the meaning</p>
                <span>{q.w.char}</span>
              </>
            )}
            <div className="ls-options">
              {q.opts.map((x) => (
                <button
                  disabled={!!answer || (m === 2 && !heard)}
                  key={x.char}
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
                {answer === q.w.char ? "Correct" : "Review"} · {q.w.char}{" "}
                {q.w.pinyin} — {q.w.gloss}
              </p>
            )}
            {answer && (
              <button
                onClick={() => {
                  index(i + 1);
                  pick("");
                  listen(false);
                }}
              >
                Next →
              </button>
            )}
          </>
        ) : (
          <>
            <p>
              {score} / {round.length} correct
            </p>
            <button
              onClick={() => {
                reset(
                  shuffle(round).map((item) => ({
                    ...item,
                    opts: shuffle(item.opts),
                  })),
                );
                index(0);
                count(0);
              }}
            >
              Try again
            </button>
          </>
        ))}
      <p role="status">{msg}</p>
      <div className="ls-row">
        <button
          onClick={async () => {
            try {
              const added = await enrollLessonIntoFsrs(
                (b === 5 ? "" : "b" + b + "-") + "lesson-" + n,
              );
              status(added ? added + " added to review" : "Already in review");
            } catch {
              status("Could not save review items.");
            }
          }}
        >
          ＋ Add to review
        </button>
        <button onClick={close}>Close</button>
      </div>
    </div>
  );
}
