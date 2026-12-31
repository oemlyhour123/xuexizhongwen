import { ArrowRight, Check, Mic, Square, Volume2 } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { VoiceGender } from '../../lib/audio.ts';
import type { GuidedPracticeItem } from '../../lib/guidedVocabularyPractice.ts';
import type { ReaderPart, ReaderPartItem } from '../../lib/readerParts.ts';
import { formatScript, type ScriptMode } from '../../lib/scriptConverter.ts';
import type { TextToken } from '../../types/curriculum.ts';
import { Button } from '../ui/index.ts';
import { ChoiceExercise } from './ChoiceExercise.tsx';
import { InteractiveSentence } from './InteractiveSentence.tsx';
import { SpeakingPractice } from './SpeakingPractice.tsx';

interface ReaderPartViewProps {
  parts: readonly ReaderPart[];
  part: ReaderPart;
  visibleItems: readonly ReaderPartItem[];
  completedIds: ReadonlySet<string>;
  lessonId: string;
  scriptMode: ScriptMode;
  voice: VoiceGender;
  textClass: string;
  readerView: 'book' | 'study';
  toneColors: boolean;
  hanziToneColors: boolean;
  showPinyin: (token: TextToken) => boolean;
  showTranslations: boolean;
  revealedIds: ReadonlySet<string>;
  activeId: string | null;
  selectedToken?: TextToken;
  spokenToken: { sentenceId: string; tokenIdx: number } | null;
  playingAll: boolean;
  lessonRead: boolean;
  markingRead: boolean;
  illustration?: ReactNode;
  recitation?: ReactNode;
  onToggleRecitation?: () => void;
  wordCheck?: GuidedPracticeItem;
  renderItemActions: (item: ReaderPartItem) => ReactNode;
  registerItem: (id: string, element: HTMLElement | null) => void;
  onTapToken: (item: ReaderPartItem, token: TextToken) => void;
  onSelectItem: (id: string) => void;
  onToggleTranslation: (id: string) => void;
  onSelectPart: (id: string) => void;
  onNextPart: (nextId: string) => void;
  canMarkRead: boolean;
  onCompleteSection: () => void;
  onMarkLessonRead: () => void;
  onListenPart: () => void;
  interruptReaderMedia: () => void;
  interruptSpeakingRef: RefObject<(() => void) | null>;
  onBeforeAuxiliaryAudio: () => void;
  onRefreshData: () => void;
}

function PartWordCheck({ item, scriptMode, voice, beforeAudio }: {
  item: GuidedPracticeItem;
  scriptMode: ScriptMode;
  voice: VoiceGender;
  beforeAudio: () => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  return (
    <div className="space-y-3 border-t border-[var(--divider)] pt-3">
      <Button ref={triggerRef} variant="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>Quick word check</Button>
      {open && (
        <ChoiceExercise item={item} selected={selected} phase={checked ? 'checked' : 'choosing'}
          voice={voice} scriptMode={scriptMode} beforeAudio={beforeAudio}
          onSelect={setSelected} onCheck={() => setChecked(true)} onSkip={close} onContinue={close} />
      )}
    </div>
  );
}

export function ReaderPartView({
  parts, part, visibleItems, completedIds, lessonId, scriptMode, voice, textClass, readerView, toneColors,
  hanziToneColors, showPinyin, showTranslations, revealedIds, activeId, selectedToken, spokenToken, playingAll,
  lessonRead, markingRead, illustration, recitation, onToggleRecitation, wordCheck,
  renderItemActions, registerItem, onTapToken, onSelectItem, onToggleTranslation, onSelectPart, onNextPart,
  canMarkRead, onCompleteSection, onMarkLessonRead, onListenPart, interruptReaderMedia, interruptSpeakingRef, onBeforeAuxiliaryAudio, onRefreshData,
}: ReaderPartViewProps) {
  const index = parts.findIndex(({ id }) => id === part.id);
  const nextPart = parts[index + 1];
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [repeatPartId, setRepeatPartId] = useState<string | null>(null);
  const repeatOpen = repeatPartId === part.id;
  const repeatTriggerRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => setRepeatPartId(null), [part.id]);
  const candidates = visibleItems.map((item) => {
    const text = item.tokens.map(({ text }) => text).join('');
    return { item, text, length: (text.match(/\p{Script=Han}/gu) ?? []).length };
  });
  const repeat = candidates.find(({ length, item }) => !item.isFragment && length >= 5 && length <= 24)
    ?? candidates.find(({ length }) => length >= 5 && length <= 24)
    ?? candidates.find(({ length }) => length >= 1 && length <= 4);
  const selectPart = (id: string) => {
    if (id === part.id) return;
    setRepeatPartId(null);
    onSelectPart(id);
  };
  const closeRepeat = () => {
    interruptSpeakingRef.current?.();
    setRepeatPartId(null);
    repeatTriggerRef.current?.focus();
  };

  return (
    <section aria-label="Guided reading" className="space-y-4">
      <nav aria-label="Reader parts" className="flex gap-2 overflow-x-auto px-1 py-1">
        {parts.map((entry, partIndex) => (
          <button key={entry.id} type="button" aria-current={entry.id === part.id ? 'step' : undefined}
            onClick={() => selectPart(entry.id)}
            className={'inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ' +
              (entry.id === part.id ? 'border-[var(--accent)] bg-[var(--surface-selected)] text-[var(--accent-text)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]')}>
            Part {partIndex + 1}
            {(completedIds.has(entry.id) || (lessonRead && partIndex === parts.length - 1)) && (
              <>
                <Check className="size-4 text-[var(--jade-text)]" aria-hidden="true" />
                <span className="sr-only">Complete</span>
              </>
            )}
          </button>
        ))}
      </nav>

      <div className={'space-y-5 rounded-[18px] border border-[var(--border)] bg-[var(--surface)] px-4 py-5 ' + (readerView === 'book' ? 'sm:px-8 sm:py-7' : 'sm:p-5')}>
        <header className="space-y-1 border-b border-[var(--divider)] pb-4">
          <p aria-live="polite" className="text-sm font-semibold text-[var(--accent-text)]">Part {index + 1} of {parts.length}</p>
          <h2 ref={headingRef} tabIndex={-1} className="font-songti text-2xl font-semibold text-[var(--ink)]">
            {formatScript(part.title, scriptMode)}
          </h2>
          <p className="text-sm text-[var(--ink-muted)]">{part.objective}</p>
        </header>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={onListenPart}
            leadingIcon={playingAll ? <Square className="size-4" aria-hidden="true" /> : <Volume2 className="size-4" aria-hidden="true" />}>
            {playingAll ? 'Stop listening to this part' : 'Listen to this part'}
          </Button>
          {onToggleRecitation && !recitation && <Button variant="secondary" onClick={onToggleRecitation}>Poetry Mode</Button>}
        </div>

        {recitation ?? (
          <>
            {illustration}
            <div className={readerView === 'study' ? 'divide-y divide-[var(--divider)]' : undefined}>
              {visibleItems.map((item, itemIndex) => {
                const translated = showTranslations || revealedIds.has(item.id);
                return (
                  <article key={item.id} ref={(element) => registerItem(item.id, element)} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="quiet" size="sm" aria-pressed={activeId === item.id}
                        onClick={() => onSelectItem(item.id)} aria-label={'Focus line ' + (itemIndex + 1)}>
                        {itemIndex + 1}
                      </Button>
                      {item.speaker && <span className="font-hanzi text-sm text-[var(--ink-muted)]">{formatScript(item.speaker, scriptMode)}</span>}
                    </div>
                    <InteractiveSentence sentence={item.tokens.map(({ text }) => text).join('')}
                      preTokens={item.tokens} scriptMode={scriptMode} toneColors={toneColors}
                      translation={translated && item.isFinalFragment ? (item.isFragment ? 'Full sentence translation · ' : '') + item.translation : undefined}
                      readerTokens={{
                        textClass,
                        hanziToneColors,
                        verse: Boolean(part.poemId),
                        onTap: (token) => onTapToken(item, token),
                        selected: selectedToken,
                        showPinyin,
                        spokenIndex: spokenToken?.sentenceId === item.id ? spokenToken.tokenIdx : undefined,
                      }} />
                    {activeId === item.id && renderItemActions(item)}
                    {!showTranslations && item.isFinalFragment && (activeId === item.id || translated) && (
                      <Button variant="quiet" size="sm" aria-pressed={translated} onClick={() => onToggleTranslation(item.id)}>
                        {translated ? 'Hide English' : 'Translate'}
                      </Button>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}

        {recitation && visibleItems.filter(({ id }) => id === activeId).map((item) => <div key={item.id}>{renderItemActions(item)}</div>)}

        {repeat && (
          <div className="space-y-3 border-t border-[var(--divider)] pt-3">
            <Button ref={repeatTriggerRef} variant="secondary" aria-expanded={repeatOpen}
              leadingIcon={<Mic className="size-4" aria-hidden="true" />}
              onClick={() => {
                if (repeatOpen) closeRepeat();
                else setRepeatPartId(part.id);
              }}>
              Repeat aloud
            </Button>
            {repeatOpen && (
              <SpeakingPractice key={part.id} targetZh={repeat.text} heading="Listen and repeat" lessonId={lessonId}
                targetPinyin={repeat.item.tokens.map((token) => token.sandhi || token.pinyin).filter(Boolean).join(' ')}
                translation={showTranslations && !repeat.item.isFragment ? repeat.item.translation : undefined}
                scriptMode={scriptMode} voice={voice} beforeMedia={interruptReaderMedia}
                interruptRef={interruptSpeakingRef} onContinue={closeRepeat} onSkip={closeRepeat} onRefreshData={onRefreshData} />
            )}
          </div>
        )}
        {wordCheck && <PartWordCheck key={part.id} item={wordCheck} scriptMode={scriptMode} voice={voice} beforeAudio={onBeforeAuxiliaryAudio} />}

        <div className="flex justify-end border-t border-[var(--divider)] pt-4">
          {nextPart ? (
            <Button variant="primary" onClick={() => {
              setRepeatPartId(null);
              onNextPart(nextPart.id);
              requestAnimationFrame(() => headingRef.current?.focus());
            }} trailingIcon={<ArrowRight className="size-4" aria-hidden="true" />}>Next part</Button>
          ) : canMarkRead ? (
            <Button variant="primary" disabled={lessonRead} busy={markingRead} onClick={onMarkLessonRead}
              leadingIcon={<Check className="size-4" aria-hidden="true" />}>
              {lessonRead ? 'Lesson marked read' : 'Mark lesson read'}
            </Button>
          ) : completedIds.has(part.id) ? (
            <span role="status" className="text-sm text-[var(--ink-muted)]">Section complete</span>
          ) : (
            <Button variant="primary" onClick={onCompleteSection}
              leadingIcon={<Check className="size-4" aria-hidden="true" />}>
              Mark section complete
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
