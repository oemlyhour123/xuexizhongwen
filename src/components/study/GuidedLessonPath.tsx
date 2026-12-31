import { ArrowRight, BookOpen, Check, ChevronRight, Layers, ListChecks, Mic, PenLine } from 'lucide-react';
import { useId, type CSSProperties, type ReactNode } from 'react';
import type { BookVolumeMeta } from '../../data/bookCatalog.ts';
import type { LessonIllustration } from '../../data/lessonIllustrations.ts';
import type { GuidedNodeId, GuidedPathTarget, buildGuidedLessonPath } from '../../lib/guidedPath.ts';
import { formatScript, type ScriptMode } from '../../lib/scriptConverter.ts';
import type { LessonStudyContext } from '../../lib/studyContext.ts';
import { Button } from '../ui/index.ts';

const icons = { words: Layers, read: BookOpen, write: PenLine, speak: Mic, quiz: ListChecks };
const offsets: Record<GuidedNodeId, string> = { words: '50%', read: '71%', write: '50%', speak: '29%', quiz: '50%' };

interface GuidedLessonPathProps {
  path: ReturnType<typeof buildGuidedLessonPath>;
  context: LessonStudyContext;
  volume: BookVolumeMeta;
  illustration?: LessonIllustration | null;
  scriptMode: ScriptMode;
  editorialRing: ReactNode;
  onNavigate: (target: GuidedPathTarget) => void;
}

export function GuidedLessonPath({
  path, context, volume, illustration, scriptMode, editorialRing, onNavigate,
}: GuidedLessonPathProps) {
  const titleId = useId();
  const lang = scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans';
  const { nodes, nextStep, readinessBridge, isComplete } = path;
  const active = nodes.find((node) => node.recommended)!;
  const completeCount = nodes.filter((node) => node.progress === 100).length;
  const primary = isComplete ? nextStep : active;
  const accentStyle = {
    '--step-accent': `var(${volume.accentVar})`,
    '--step-accent-text': `var(${volume.textVar})`,
  } as CSSProperties;

  return (
    <section aria-labelledby={titleId} style={accentStyle} className="min-w-0 space-y-4">
      <header className="rounded-[20px] border border-t-4 border-[var(--border)] border-t-[var(--step-accent)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] sm:p-5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
          <div className="min-w-0 space-y-2">
            <p className="text-xs font-semibold text-[var(--step-accent-text)]">
              Book {context.bookNumber} · Unit {context.unitNumber} · Lesson {context.lessonNumber}
            </p>
            <h1 id={titleId} lang={lang} className="font-songti text-2xl font-semibold leading-tight text-[var(--ink)] sm:text-3xl">
              {formatScript(context.titleZh, scriptMode)}
            </h1>
            <p className="text-sm text-[var(--ink-secondary-text)]">{context.titleEn}</p>
          </div>
          <div className="relative grid min-w-[72px] justify-items-end self-start">
            {illustration && (
              <img src={illustration.src} alt={illustration.alt} width={illustration.width} height={illustration.height}
                className="h-20 w-24 rounded-lg border border-[var(--border)] object-cover sm:h-24 sm:w-32" />
            )}
            <div className={illustration ? '-mt-10 relative' : ''}>{editorialRing}</div>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <div role="progressbar" aria-label="Guided lesson steps" aria-valuemin={0} aria-valuemax={5} aria-valuenow={completeCount}
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--divider)]">
            <div className="h-full rounded-full bg-[var(--jade)]" style={{ width: `${20 * completeCount}%` }} />
          </div>
          <span className="shrink-0 text-xs tabular-nums text-[var(--ink-muted)]">{completeCount} of 5 complete</span>
        </div>
        <Button className="mt-4 min-h-[48px]" variant="primary" onClick={() => onNavigate(primary.target)}
          trailingIcon={<ArrowRight className="size-4" aria-hidden="true" />}>
          {primary.actionLabel}
        </Button>
      </header>

      <div className="rounded-[20px] border border-[var(--border)] bg-[var(--bg)] p-3 shadow-[var(--shadow-subtle)] sm:p-5">
        <div className="relative min-w-0">
          <svg viewBox="0 0 100 500" preserveAspectRatio="none"
            className="pointer-events-none absolute inset-y-0 left-0 h-full w-[132px] sm:w-[160px]" aria-hidden="true">
            <path d="M 50 50 C 50 95 71 105 71 150 S 50 205 50 250 S 29 305 29 350 S 50 405 50 450"
              fill="none" stroke="var(--step-accent)" strokeOpacity=".46" strokeWidth="2" strokeDasharray="3 5"
              strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <ol aria-label="Guided lesson path" className="relative">
            {nodes.map((node) => {
              const Icon = icons[node.id];
              const completed = node.progress === 100;
              const active = node.status === 'active' && !completed;
              return (
                <li key={node.id} className="h-[100px]">
                  <button type="button" aria-current={active ? 'step' : undefined}
                    aria-label={`${node.titleEn} · ${formatScript(node.titleZh, scriptMode)} · ${completed ? 'Complete' : `${node.progress}% complete`} · ${node.actionLabel}`}
                    onClick={() => onNavigate(node.target)}
                    className="group grid h-full w-full cursor-pointer grid-cols-[132px_minmax(0,1fr)] items-center rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] sm:grid-cols-[160px_minmax(0,1fr)]">
                    <span className="relative w-full">
                      <span style={{ left: offsets[node.id] }}
                        className={`relative grid size-[68px] -translate-x-1/2 place-items-center rounded-full border border-b-4 shadow-[var(--shadow-subtle)] transition-[background-color,border-color,translate] motion-reduce:transition-none group-active:border-b-2 motion-safe:group-active:translate-y-0.5 ${active
                          ? 'border-[var(--step-accent)] border-b-[var(--step-accent-text)] bg-[var(--accent-fill)] text-[var(--ink-on-fill)]'
                          : completed
                            ? 'border-[var(--jade)] border-b-[var(--jade-text)] bg-[var(--jade-soft)] text-[var(--jade-text)]'
                            : 'border-[var(--border)] border-b-[var(--border-strong)] bg-[var(--surface-muted)] text-[var(--ink-secondary-text)] group-hover:border-[var(--step-accent)] group-hover:bg-[var(--surface-selected)]'}`}>
                        {active && (
                          <>
                            <span className="absolute -top-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-[var(--seal-fill)] px-2 py-0.5 text-xs font-semibold text-[var(--ink-on-fill)]">
                              {node.progress > 0 ? 'CONTINUE' : node.id === 'words' ? 'START' : 'NEXT'}
                            </span>
                            <svg viewBox="0 0 64 64" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
                              <circle cx="32" cy="32" r="25" fill="none" stroke="currentColor" strokeOpacity=".34" strokeWidth="2" />
                              <circle cx="32" cy="32" r="25" fill="none" stroke="currentColor" strokeWidth="2.5" pathLength="100"
                                strokeDasharray="100" strokeDashoffset={100 - node.progress} className="transition-[stroke-dashoffset] motion-reduce:transition-none" />
                            </svg>
                          </>
                        )}
                        <Icon className="size-6" aria-hidden="true" />
                        {completed && <span className="absolute -right-1 -bottom-1 grid size-6 place-items-center rounded-full bg-[var(--jade-fill)] text-[var(--ink-on-fill)]">
                          <Check className="size-4" aria-hidden="true" />
                        </span>}
                      </span>
                    </span>
                    <span className="min-w-0 pr-1">
                      <span className="block text-sm font-semibold text-[var(--ink)] group-hover:text-[var(--accent-text)]">{node.titleEn}</span>
                      <span lang={lang} className="block font-songti text-sm text-[var(--step-accent-text)]">{formatScript(node.titleZh, scriptMode)}</span>
                      <span className="mt-0.5 block text-xs leading-snug text-[var(--ink-muted)]">{node.subtitle}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
        <button type="button" onClick={() => onNavigate(nextStep.target)}
          className="group flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-3 border-t border-[var(--divider)] px-2 pt-3 text-left focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]">
          <span>
            <span className="block text-sm font-semibold text-[var(--accent-text)]">{nextStep.title}</span>
            <span className="block text-xs text-[var(--ink-muted)]">{nextStep.detail}</span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
        </button>
      </div>

      {readinessBridge && (
        <aside aria-label="Readiness Bridge" className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[var(--ink)]">Readiness Bridge</h2>
            <p className="text-xs text-[var(--ink-muted)]">
              {readinessBridge.unknownCount + readinessBridge.needsReviewCount} of {readinessBridge.totalCount} foundation characters
              to check at your own pace.
              {readinessBridge.needsReviewCount > 0 && ` ${readinessBridge.needsReviewCount} marked for review.`}
            </p>
          </div>
          <Button variant="secondary" size="sm" className="min-h-[44px]" onClick={() => onNavigate(readinessBridge.target)}>Check foundations</Button>
        </aside>
      )}
    </section>
  );
}
