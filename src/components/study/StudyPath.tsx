import type { ReactNode } from 'react';
import type { ScriptMode } from '../../lib/scriptConverter.ts';
import type { StepEvidence, StudyStep } from '../../lib/studyEvidence.ts';
import { SectionHeader, StudyExpression } from '../ui/index.ts';
import { StudyStepRow } from './StudyStepRow.tsx';

export interface StudyPathProps {
  /** Ordered step evidence produced by `buildLessonStudyPath()`. */
  steps: readonly StepEvidence[];
  /** Volume accent token base, e.g. `--book-1`..`--book-5`. */
  accentVar?: string;
  /** Script preference for headings, study expression, and step seals. */
  scriptMode?: ScriptMode;
  /** Called when the learner activates any supported step row. */
  onSelectStep: (step: StudyStep) => void;
  /** Optional right-aligned action or summary slot on the heading row. */
  action?: ReactNode;
  className?: string;
}

/**
 * Ordered, non-blocking lesson study path for Today (`循序渐进 · Your study path`).
 * Maps applicable `StepEvidence` items directly onto `StudyStepRow`.
 */
export function StudyPath({
  steps,
  accentVar = '--accent',
  scriptMode = 'simplified',
  onSelectStep,
  action,
  className = '',
}: StudyPathProps) {
  const visibleSteps = steps.filter((s) => s.status !== 'not-applicable');
  if (visibleSteps.length === 0) return null;

  const zhLang = scriptMode === 'traditional' ? 'zh-Hant' : 'zh-Hans';
  const headingZh = scriptMode === 'traditional' ? '循序漸進' : '循序渐进';

  return (
    <section
      aria-label="Your study path"
      className={`space-y-3.5 ${className}`}
    >
      <div className="space-y-1.5">
        <SectionHeader
          headingAs="h2"
          title={
            <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span lang={zhLang} className="font-songti tracking-normal">
                {headingZh}
              </span>
              <span className="text-[var(--ink-muted)] font-normal" aria-hidden="true">
                ·
              </span>
              <span>Your study path</span>
            </span>
          }
          action={action}
        />
        <StudyExpression
          context="study-path"
          scriptMode={scriptMode}
          compact
        />
      </div>

      <ol className="space-y-2.5">
        {visibleSteps.map((step, index) => (
          <li key={step.step}>
            <StudyStepRow
              evidence={step}
              stepNumber={index + 1}
              accentVar={accentVar}
              scriptMode={scriptMode}
              onSelect={onSelectStep}
            />
          </li>
        ))}
      </ol>
    </section>
  );
}
