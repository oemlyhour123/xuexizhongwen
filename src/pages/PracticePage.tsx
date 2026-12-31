import { ArrowRight, BookOpen, ChevronRight, CircleCheck, Headphones, Layers, Mic, RotateCcw } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type CSSProperties } from 'react';
import { ChoiceExercise } from '../components/study/ChoiceExercise.tsx';
import { LessonVocabularyGrid } from '../components/study/LessonVocabularyGrid.tsx';
import { SpeakingPractice } from '../components/study/SpeakingPractice.tsx';
import { Button } from '../components/ui/index.ts';
import { getBookNumberFromId, getBookVolumeMeta } from '../data/bookCatalog.ts';
import { stopAllAudio } from '../lib/audio.ts';
import type { AppSettings } from '../lib/db.ts';
import type { StudyRecord } from '../lib/fsrs.ts';
import {
  advancePracticeRound, checkPracticeAnswer, selectPracticeOption, startPracticeRound, type GuidedPracticeItem,
} from '../lib/guidedVocabularyPractice.ts';
import type { CharacterTileEntry } from '../lib/lessonVocabulary.ts';
import { buildListeningPractice, buildMistakePractice, getPracticeSpeakingPrompts } from '../lib/practiceDrills.ts';
import { buildPracticeMistakesSummary } from '../lib/practiceMistakes.ts';
import type { QuizAttemptRecord } from '../lib/quizEngine.ts';
import { buildAppPath, type AppRouteState } from '../lib/router.ts';
import { formatScript } from '../lib/scriptConverter.ts';
import { getBookUnitSummaries, getLessonStudyContext, isFoundationBook, type LessonStudyContext } from '../lib/studyContext.ts';
import type { BookId } from '../types/curriculum.ts';

type PracticeTarget = AppRouteState & { bookId: BookId };

interface PracticePageProps {
  bookId: BookId;
  lessonNumber: number;
  initialSkill?: AppRouteState['practiceSkill'];
  records: StudyRecord[];
  quizAttempts: QuizAttemptRecord[];
  dueCount: number;
  nowMs: number;
  settings: AppSettings;
  onNavigate: (tab: PracticeTarget['tab'], options?: Omit<PracticeTarget, 'tab'>) => void;
  onPracticeWriting: (entry: CharacterTileEntry) => void;
  onRefreshData: () => void;
}

const skills = [
  { id: 'mistakes', title: 'Mistakes', detail: 'Try missed questions and lapsed cards again.', icon: RotateCcw },
  { id: 'listen', title: 'Listen', detail: 'Hear a word and pick the tones.', icon: Headphones },
  { id: 'speak', title: 'Speak', detail: 'Repeat short prompts and get feedback.', icon: Mic },
  { id: 'words', title: 'Words & Hanzi', detail: 'Explore characters or practice a few words.', icon: Layers },
] as const;

const rowClass = 'grid min-h-[64px] w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-left shadow-[var(--shadow-subtle)] transition-colors hover:border-[var(--step-accent)] hover:bg-[var(--surface-selected)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]';
const iconClass = 'grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-selected)] text-[var(--step-accent-text)]';
const panelClass = 'space-y-3 rounded-[16px] border border-[var(--border)] bg-[var(--bg)] p-4 text-[var(--ink)] sm:p-5';

export function PracticePage(props: PracticePageProps) {
  return <PracticeWorkspace key={props.initialSkill ?? 'overview'} {...props} />;
}

function PracticeWorkspace({
  bookId, lessonNumber, initialSkill, records, quizAttempts, dueCount, nowMs, settings, onNavigate, onPracticeWriting, onRefreshData,
}: PracticePageProps) {
  const [skill, setSkill] = useState<(typeof skills)[number]['id'] | undefined>(initialSkill);
  const panelId = useId();
  const lessonSelectId = useId();
  const bookNumber = getBookNumberFromId(bookId);
  const volume = getBookVolumeMeta(bookNumber);
  const units = useMemo(() => getBookUnitSummaries(bookId), [bookId]);
  const context = useMemo(() => getLessonStudyContext(bookId, lessonNumber), [bookId, lessonNumber]);
  const mistakes = useMemo(() => buildPracticeMistakesSummary({
    bookId, records, quizAttempts, now: new Date(nowMs),
  }), [bookId, records, quizAttempts, nowMs]);
  const lang = settings.scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans';
  const navigate = ({ tab, ...target }: PracticeTarget) => onNavigate(tab, target);
  const accentStyle = {
    '--step-accent': `var(${volume.accentVar})`,
    '--step-accent-text': `var(${volume.textVar})`,
  } as CSSProperties;
  const readerTarget: PracticeTarget = {
    tab: 'reader',
    bookId,
    lessonId: context.canonicalLessonId,
    lessonMode: isFoundationBook(bookId) ? 'read' : 'parts',
  };
  const collections = [
    { label: 'Lesson Stories', detail: 'Read the selected lesson in parts.', icon: BookOpen, target: readerTarget },
    { label: 'Audio Listening', detail: 'Listen along with the selected lesson.', icon: Headphones, target: { ...readerTarget, lessonMode: 'listen' } as const },
  ];

  return (
    <div style={accentStyle} className="mx-auto max-w-[970px] space-y-6 pb-6 text-[var(--ink)]">
      <header className="flex flex-wrap items-end justify-between gap-4 rounded-[20px] border border-t-4 border-[var(--border)] border-t-[var(--step-accent)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] sm:p-6">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-[var(--step-accent-text)]">
            {volume.titleEn} · <span lang={lang} className="font-songti">{formatScript(volume.titleZh, settings.scriptMode)}</span>
          </p>
          <h1 className="font-songti text-3xl font-semibold">Practice</h1>
          <p className="text-sm text-[var(--ink-muted)]">Choose a lesson and try a short exercise.</p>
        </div>
        <div className="w-full space-y-1 sm:w-auto sm:max-w-[52%]">
          <label htmlFor={lessonSelectId} className="block text-xs font-semibold text-[var(--ink-secondary-text)]">Lesson</label>
          <select id={lessonSelectId} value={lessonNumber}
            className="min-h-[44px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            onChange={(event) => onNavigate('practice', {
              bookId,
              lessonId: event.currentTarget.value,
              ...(initialSkill ? { practiceSkill: initialSkill } : {}),
            })}>
            {units.map((unit) => (
              <optgroup key={unit.unitNumber} label={`Unit ${unit.unitNumber}`}>
                {unit.lessons.map((lesson) => (
                  <option key={lesson.canonicalLessonId} value={lesson.lessonNumber}>
                    {lesson.lessonNumber}. {formatScript(lesson.titleZh, settings.scriptMode)} · {lesson.titleEn}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      </header>

      <section aria-label="Skill Practice" className="space-y-3">
        <h2 className="font-songti text-xl font-semibold">Skill Practice</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {skills.map(({ id, title, detail, icon: Icon }) => (
            <button key={id} type="button" aria-expanded={skill === id}
              aria-controls={skill === id ? panelId : undefined} onClick={() => setSkill(skill === id ? undefined : id)}
              className={`${rowClass} ${skill === id ? 'border-[var(--step-accent)] bg-[var(--surface-selected)]' : ''}`}>
              <span className={iconClass}><Icon className="size-5" aria-hidden="true" /></span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{title}</span>
                <span className="block text-xs leading-snug text-[var(--ink-muted)]">{detail}</span>
              </span>
              {id === 'mistakes'
                ? <span aria-label={`${mistakes.totalUnresolved} unresolved mistakes`} className="rounded-full bg-[var(--surface-selected)] px-2 py-1 text-xs font-semibold tabular-nums text-[var(--accent-text)]">{mistakes.totalUnresolved}</span>
                : <ChevronRight className="size-4 text-[var(--ink-muted)]" aria-hidden="true" />}
            </button>
          ))}
        </div>
        {skill && (
          <div id={panelId} key={`${context.canonicalLessonId}:${skill}`}>
            {skill === 'mistakes' && <MistakeRound summary={mistakes} settings={settings} onListen={() => setSkill('listen')} />}
            {skill === 'listen' && <ChoiceRound title="Listen" items={buildListeningPractice(context)} settings={settings}
              empty="There are no listening questions for this lesson yet. Try another lesson or open Audio Listening below." />}
            {skill === 'speak' && <SpeakingRound context={context} settings={settings} onRefreshData={onRefreshData} />}
            {skill === 'words' && <LessonVocabularyGrid bookId={bookId} lessonNumber={lessonNumber} allowUnitScope
              records={records} scriptMode={settings.scriptMode} voice={settings.voiceGender}
              onPracticeWriting={onPracticeWriting} onRefreshData={onRefreshData} />}
          </div>
        )}
      </section>

      <section aria-label="Spaced Review">
        <PracticeLink target={{ tab: 'review', bookId }} navigate={navigate} className={rowClass}>
          <span className={iconClass}><RotateCcw className="size-5" aria-hidden="true" /></span>
          <span>
            <span className="block font-semibold">Spaced Review</span>
            <span className="block text-xs text-[var(--ink-muted)]">{dueCount > 0 ? 'Review due cards across your books.' : 'You’re caught up on due cards.'}</span>
          </span>
          <span className="flex items-center gap-2 text-sm font-semibold tabular-nums text-[var(--accent-text)]">
            {dueCount} due <ArrowRight className="size-4" aria-hidden="true" />
          </span>
        </PracticeLink>
      </section>

      <section aria-label="Collections" className="space-y-3">
        <h2 className="font-songti text-xl font-semibold">Collections</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {collections.map(({ label, detail, icon: Icon, target }) => (
            <PracticeLink key={label} target={target} navigate={navigate} className={rowClass}>
              <span className={iconClass}><Icon className="size-5" aria-hidden="true" /></span>
              <span>
                <span className="block text-sm font-semibold">{label}</span>
                <span className="block text-xs text-[var(--ink-muted)]">{detail}</span>
              </span>
              <ChevronRight className="size-4 text-[var(--ink-muted)]" aria-hidden="true" />
            </PracticeLink>
          ))}
        </div>
      </section>
    </div>
  );
}

function PracticeLink({ target, navigate, className, children }: {
  target: PracticeTarget;
  navigate: (target: PracticeTarget) => void;
  className: string;
  children: React.ReactNode;
}) {
  return <a href={buildAppPath(target)} className={className} onClick={(event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    navigate(target);
  }}>{children}</a>;
}

function MistakeRound({ summary, settings, onListen }: {
  summary: ReturnType<typeof buildPracticeMistakesSummary>;
  settings: AppSettings;
  onListen: () => void;
}) {
  if (!summary.totalUnresolved) return (
    <div className={panelClass}>
      <h3 className="font-songti text-lg font-semibold">You’re caught up on mistakes</h3>
      <p className="text-sm text-[var(--ink-muted)]">Try a short listening round while the lesson is fresh.</p>
      <Button variant="secondary" onClick={onListen}>Practice listening</Button>
    </div>
  );
  return <ChoiceRound title="Mistakes" items={buildMistakePractice(summary)} settings={settings} />;
}

function ChoiceRound({ title, items, settings, empty }: {
  title: string;
  items: GuidedPracticeItem[];
  settings: AppSettings;
  empty?: string;
}) {
  const [offset, setOffset] = useState(0);
  const [round, setRound] = useState(() => startPracticeRound(items.slice(0, 6)));
  const turn = round.queue[0];
  useEffect(() => stopAllAudio, [turn]);
  return (
    <div className={panelClass}>
      <h3 className="font-songti text-lg font-semibold">{title}</h3>
      {round.phase !== 'complete' && turn ? (
        <>
          <p aria-live="polite" className="text-sm text-[var(--ink-muted)]">
            {turn.retry ? 'Give this one another try' : `Item ${round.itemCount - round.queue.filter(({ retry }) => retry === 0).length + 1} of ${round.itemCount}`}
          </p>
          <ChoiceExercise key={turn.item.id} item={turn.item} phase={round.phase} selected={round.selected}
            scriptMode={settings.scriptMode} voice={settings.voiceGender}
            onSelect={(option) => setRound((value) => selectPracticeOption(value, option))}
            onCheck={() => setRound((value) => checkPracticeAnswer(value))}
            onSkip={() => setRound((value) => checkPracticeAnswer(value, true))}
            onContinue={() => {
              stopAllAudio();
              setRound(advancePracticeRound);
            }} />
        </>
      ) : round.itemCount ? (
        <>
          <p role="status" className="flex items-center gap-2 text-sm text-[var(--jade-text)]"><CircleCheck className="size-5" aria-hidden="true" /> Round complete</p>
          <Button variant="secondary" onClick={() => {
            const next = offset + 6 < items.length ? offset + 6 : 0;
            setOffset(next);
            setRound(startPracticeRound(items.slice(next, next + 6)));
          }}>{offset + 6 < items.length ? 'Practice more' : 'Practice again'}</Button>
        </>
      ) : <p className="text-sm text-[var(--ink-muted)]">{empty}</p>}
    </div>
  );
}

function SpeakingRound({ context, settings, onRefreshData }: {
  context: LessonStudyContext;
  settings: AppSettings;
  onRefreshData: () => void;
}) {
  const prompts = useMemo(() => getPracticeSpeakingPrompts(context), [context]);
  const [index, setIndex] = useState(0);
  const prompt = prompts[index];
  const next = () => setIndex((value) => value + 1);
  return (
    <div className={panelClass}>
      <h3 className="font-songti text-lg font-semibold">Speak</h3>
      {prompt ? (
        <>
          <p className="text-sm text-[var(--ink-muted)]" aria-live="polite">Prompt {index + 1} of {prompts.length}</p>
          <SpeakingPractice key={index} targetZh={prompt.text} targetPinyin={prompt.pinyin} translation={prompt.translation}
            lessonId={context.canonicalLessonId} scriptMode={settings.scriptMode} voice={settings.voiceGender}
            onContinue={next} onSkip={next} onRefreshData={onRefreshData} />
        </>
      ) : prompts.length ? (
        <>
          <p role="status" className="text-sm text-[var(--jade-text)]">Speaking round complete.</p>
          <Button variant="secondary" onClick={() => setIndex(0)}>Practice again</Button>
        </>
      ) : <p className="text-sm text-[var(--ink-muted)]">Choose another lesson to try a speaking prompt.</p>}
    </div>
  );
}
