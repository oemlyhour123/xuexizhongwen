import { BookOpen, Check, ChevronDown } from 'lucide-react';
import { useMemo, useState, type CSSProperties } from 'react';
import { getBookNumberFromId, getBookVolumeMeta } from '../../data/bookCatalog.ts';
import type { VoiceGender } from '../../lib/audio.ts';
import { recordVocabularyPractice } from '../../lib/db.ts';
import type { StudyRecord } from '../../lib/fsrs.ts';
import { computeHanziMastery } from '../../lib/hanziGuidedPractice.ts';
import { getLessonVocabulary, getUnitVocabulary, type CharacterTileEntry } from '../../lib/lessonVocabulary.ts';
import { formatScript, type ScriptMode } from '../../lib/scriptConverter.ts';
import { getCanonicalLessonId } from '../../lib/studyContext.ts';
import type { BookId } from '../../types/curriculum.ts';
import { Button } from '../ui/index.ts';
import { CharacterDetailSheet } from './CharacterDetailSheet.tsx';
import { GuidedPracticeModal } from './GuidedPracticeModal.tsx';

interface LessonVocabularyGridProps {
  bookId: BookId;
  lessonNumber: number;
  allowUnitScope?: boolean;
  records: readonly StudyRecord[];
  scriptMode: ScriptMode;
  voice: VoiceGender;
  onPracticeWriting: (entry: CharacterTileEntry) => void;
  onRefreshData?: () => void | Promise<void>;
}

interface CharacterProgressTileProps {
  entry: CharacterTileEntry;
  record?: StudyRecord;
  scriptMode: ScriptMode;
  onOpen: () => void;
}

function CharacterProgressTile({ entry, record, scriptMode, onOpen }: CharacterProgressTileProps) {
  const { progress, tier } = computeHanziMastery(record);
  const mastered = tier === 'mastered';
  const char = formatScript(entry.char, scriptMode);
  return (
    <button
      type="button"
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true });
        onOpen();
      }}
      aria-label={`Open ${char}, ${entry.pinyin} · ${mastered ? 'Mastered' : tier === 'learning' ? 'Learning' : 'Not started'}`}
      className={`group relative grid min-h-[72px] min-w-[44px] place-items-center overflow-hidden rounded-[12px] border bg-[var(--surface)] px-1 pt-1 pb-2 shadow-[var(--shadow-subtle)] transition-[background-color,border-color,box-shadow] hover:bg-[var(--surface-selected)] hover:shadow-[var(--shadow-card)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${mastered
        ? 'border-[var(--jade)] ring-1 ring-inset ring-[var(--jade-soft)]'
        : 'border-[var(--border)] hover:border-[var(--step-accent)]'}`}
    >
      <span lang={scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans'} className="font-kaiti text-4xl font-semibold leading-none text-[var(--ink)]">{char}</span>
      {mastered && <Check className="absolute top-1.5 right-1.5 size-3.5 text-[var(--jade-text)]" aria-hidden="true" />}
      <span aria-hidden="true" className="absolute inset-x-2 bottom-2 h-1 overflow-hidden rounded-full bg-[var(--divider)]">
        <span
          className={`block h-full rounded-full ${mastered ? 'bg-[var(--jade)]' : 'bg-[var(--step-accent)]'}`}
          style={{ width: `${progress * 100}%` }}
        />
      </span>
    </button>
  );
}

export function LessonVocabularyGrid({
  bookId, lessonNumber, allowUnitScope, records, scriptMode, voice, onPracticeWriting, onRefreshData,
}: LessonVocabularyGridProps) {
  const [scope, setScope] = useState<'lesson' | 'unit'>('lesson');
  const [activeCharacter, setActiveCharacter] = useState<CharacterTileEntry | null>(null);
  const [dialog, setDialog] = useState<'character' | 'practice' | null>(null);
  const [sessionId, setSessionId] = useState(0);
  const [saveFailed, setSaveFailed] = useState(false);
  const recordMap = useMemo(() => new Map(records.map((record) => [record.lexemeId, record])), [records]);
  const lesson = getLessonVocabulary(bookId, lessonNumber);
  if (!lesson) return null;

  const vocabulary = allowUnitScope && scope === 'unit'
    ? getUnitVocabulary(bookId, lesson.unitNumber) ?? lesson
    : lesson;
  const unitScope = vocabulary.scope === 'unit';
  const volume = getBookVolumeMeta(getBookNumberFromId(bookId));
  const accentStyle = {
    '--step-accent': `var(${volume.accentVar})`,
    '--step-accent-text': `var(${volume.textVar})`,
  } as CSSProperties;
  const close = () => setDialog(null);

  const tiles = (entries: readonly CharacterTileEntry[]) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(62px,1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(74px,1fr))] sm:gap-3">
      {entries.map((entry) => (
        <CharacterProgressTile
          key={entry.char}
          entry={entry}
          record={entry.lexemeId ? recordMap.get(entry.lexemeId) : undefined}
          scriptMode={scriptMode}
          onOpen={() => {
            setActiveCharacter(entry);
            setDialog('character');
          }}
        />
      ))}
    </div>
  );

  return (
    <section aria-label="Words and Hanzi" style={accentStyle} className="space-y-5 rounded-[20px] border border-[var(--border)] bg-[var(--bg)] p-4 text-[var(--ink)] shadow-[var(--shadow-card)] sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--divider)] pb-4">
        <h2 className="font-songti text-2xl font-semibold leading-tight">
          <span className="text-[var(--step-accent-text)]">{unitScope ? `UNIT ${vocabulary.unitNumber}` : `Lesson ${lessonNumber}`}</span>
          {' · '}{formatScript(vocabulary.title, scriptMode)}
        </h2>
        {allowUnitScope && (
          <div role="group" aria-label="Vocabulary scope" className="inline-flex rounded-[12px] border border-[var(--border)] bg-[var(--surface-muted)] p-1">
            {(['lesson', 'unit'] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={scope === option}
                onClick={() => setScope(option)}
                className={`min-h-[44px] rounded-[8px] px-4 text-sm font-semibold capitalize transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] ${scope === option
                  ? 'bg-[var(--surface-selected)] text-[var(--step-accent-text)] shadow-[var(--shadow-subtle)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'}`}
              >
                {option}
              </button>
            ))}
          </div>
        )}
      </header>
      <div>
        <Button
          size="lg"
          variant="primary"
          leadingIcon={<BookOpen className="size-5" />}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            setSaveFailed(false);
            setSessionId((id) => id + 1);
            setDialog('practice');
          }}
        >
          Practice these words
        </Button>
        {saveFailed && <p role="status" className="mt-2 text-sm text-[var(--danger-text)]">Couldn’t save this round. Practice again to retry.</p>}
      </div>
      <div className="space-y-2">
        <h3 className="font-songti text-lg font-semibold">Introduced in this {vocabulary.scope}</h3>
        {vocabulary.introduced.length ? tiles(vocabulary.introduced) : (
          <p className="text-sm text-[var(--ink-muted)]">No new core characters in this {vocabulary.scope}.</p>
        )}
      </div>
      {vocabulary.reused.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-songti text-lg font-semibold">Used in new words</h3>
          {tiles(vocabulary.reused)}
        </div>
      )}
      {vocabulary.supplementary.length > 0 && (
        <details key={vocabulary.scope} className="group border-t border-[var(--divider)]">
          <summary className="flex min-h-[44px] list-none items-center justify-between gap-2 rounded-[8px] py-2 font-songti text-lg font-semibold cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] [&::-webkit-details-marker]:hidden">
            Reading characters
            <ChevronDown className="size-5 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <div className="pt-1">{tiles(vocabulary.supplementary)}</div>
        </details>
      )}
      <CharacterDetailSheet
        open={dialog === 'character'}
        entry={activeCharacter}
        currentBookId={bookId}
        currentLessonNumber={lessonNumber}
        scriptMode={scriptMode}
        voice={voice}
        onPracticeWriting={onPracticeWriting}
        onClose={close}
      />
      <GuidedPracticeModal
        open={dialog === 'practice'}
        scope={vocabulary}
        sessionId={sessionId}
        scriptMode={scriptMode}
        voice={voice}
        onClose={close}
        onComplete={unitScope ? undefined : () => {
          void recordVocabularyPractice(getCanonicalLessonId(bookId, lessonNumber))
            .then(() => onRefreshData?.())
            .catch(() => setSaveFailed(true));
        }}
      />
    </section>
  );
}
