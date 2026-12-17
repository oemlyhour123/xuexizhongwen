import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Eye,
  ListChecks,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { LessonPicker } from '../components/LessonPicker.tsx';
import { BOOK5_MEASURE_WORD_REFERENCE, BOOK5_REVIEWS } from '../data/book5Reviews.ts';
import { pinyinSyllables } from '../data/quizBank.ts';
import { getLessonById, LEXEME_MAP, resolveLexemeId } from '../data/curriculum.ts';
import { requestAiZaojuCoach } from '../lib/aiCoach.ts';
import { playMandarinAudio } from '../lib/audio.ts';
import {
  db,
  logStudyActivity,
  makeClientId,
  type AppSettings,
  type ZaojuEntry,
} from '../lib/db.ts';
import { createInitialRecord } from '../lib/fsrs.ts';
import { isAnswerCorrect, responseSimilarity } from '../lib/quizEngine.ts';
import { lintZaojuSentence, type LintIssue } from '../lib/zaojuLinter.ts';
import type { UnitReviewData } from '../types/curriculum.ts';

export type WorkshopTab = 'grammar' | 'zaoju' | 'reviews';

const REWRITE_RUBRIC = [
  'Uses the required structure or cue',
  'Keeps the original meaning intact',
  'Grammar and word choice sound natural',
];

interface WorkshopPageProps {
  initialLessonId?: string;
  initialSubTab?: WorkshopTab;
  initialReviewId?: UnitReviewData['id'];
  settings: AppSettings;
  zaojuEntries: ZaojuEntry[];
  onRefreshData: () => void;
  onOpenQuiz?: (reviewId: UnitReviewData['id']) => void;
  onStateChange?: (next: {
    lessonId?: string;
    subTab?: WorkshopTab;
    reviewId?: UnitReviewData['id'];
  }) => void;
}

export function WorkshopPage({
  initialLessonId = 'lesson-1',
  initialSubTab = 'zaoju',
  initialReviewId = 'review-1',
  settings,
  zaojuEntries,
  onRefreshData,
  onOpenQuiz,
  onStateChange,
}: WorkshopPageProps) {
  const [subTab, setSubTab] = useState<WorkshopTab>(initialSubTab);
  const [lessonId, setLessonId] = useState(initialLessonId);
  const [activeReviewId, setActiveReviewId] = useState<UnitReviewData['id']>(initialReviewId);

  // Grammar snowball & substitution states
  const [snowballStep, setSnowballStep] = useState<Record<string, number>>({});
  const [subSelections, setSubSelections] = useState<Record<string, number[]>>({});

  // Zaoju coach states
  const lesson = getLessonById(lessonId);
  const [selectedPromptIdx, setSelectedPromptIdx] = useState(0);
  const [sentenceInput, setSentenceInput] = useState('');
  const [showModels, setShowModels] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<{
    corrected: string;
    explanation: string;
    clozeTarget?: string;
  } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  // Reviews interactive states
  const [dictInputs, setDictInputs] = useState<Record<string, string>>({});
  const [dictRevealed, setDictRevealed] = useState<Record<string, boolean>>({});
  const [pronAnswers, setPronAnswers] = useState<Record<string, string>>({});
  const [compAnswers, setCompAnswers] = useState<Record<string, string>>({});
  const [collocSelections, setCollocSelections] = useState<Record<string, string>>({});
  const [typoInputs, setTypoInputs] = useState<Record<string, string[]>>({});
  const [typoHints, setTypoHints] = useState<Record<string, boolean>>({});
  const [mwAnswers, setMwAnswers] = useState<Record<string, string>>({});
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, string>>({});
  const [tfAnswers, setTfAnswers] = useState<Record<string, boolean>>({});
  const [correctionInputs, setCorrectionInputs] = useState<Record<string, string>>({});
  const [correctionRevealed, setCorrectionRevealed] = useState<Record<string, boolean>>({});
  const [rewriteInputs, setRewriteInputs] = useState<Record<string, string>>({});
  const [rewriteRevealed, setRewriteRevealed] = useState<Record<string, boolean>>({});
  const [rewriteRubric, setRewriteRubric] = useState<Record<string, boolean[]>>({});
  const [rewriteConfirmed, setRewriteConfirmed] = useState<Record<string, boolean>>({});
  const [scramblePicks, setScramblePicks] = useState<Record<string, number[]>>({});
  const [clozePassageAnswers, setClozePassageAnswers] = useState<Record<string, string>>({});

  useEffect(() => {
    setLessonId(initialLessonId);
    setSelectedPromptIdx(0);
  }, [initialLessonId]);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    setActiveReviewId(initialReviewId);
  }, [initialReviewId]);

  const activePrompt = lesson.zaojuPrompts[selectedPromptIdx] ?? lesson.zaojuPrompts[0];

  const liveIssues: LintIssue[] = useMemo(
    () => lintZaojuSentence(sentenceInput, activePrompt?.word),
    [sentenceInput, activePrompt?.word]
  );

  const activeReview: UnitReviewData = useMemo(
    () => BOOK5_REVIEWS.find((r) => r.id === activeReviewId) ?? BOOK5_REVIEWS[0],
    [activeReviewId]
  );

  const handleSaveZaoju = async () => {
    if (!sentenceInput.trim()) return;
    await db.zaojuEntries.add({
      clientId: makeClientId(),
      lessonId: lesson.id,
      targetWord: activePrompt?.word ?? '',
      input: sentenceInput.trim(),
      lintIssues: liveIssues,
      aiFeedback: aiResult
        ? { corrected: aiResult.corrected, explanation: aiResult.explanation }
        : undefined,
      createdAt: new Date().toISOString(),
    });
    await logStudyActivity(`zaoju-${lesson.id}`, 'output', 20, 3);
    setSavedMsg('Saved to your 造句 notebook & logged Output time!');
    onRefreshData();
  };

  const handleAskAiCoach = async () => {
    if (!sentenceInput.trim()) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await requestAiZaojuCoach(sentenceInput.trim(), activePrompt?.word ?? '', {
        endpoint: settings.aiEndpoint ?? '',
        apiKey: settings.aiApiKey ?? '',
        model: settings.aiModel ?? 'gpt-4o-mini',
      });
      setAiResult(res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI request failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSendTrapToFsrs = async (charOrWord: string) => {
    const direct = resolveLexemeId(charOrWord);
    const firstChar = Array.from(charOrWord)[0];
    const resolved =
      (direct && LEXEME_MAP.has(direct) ? direct : undefined) ??
      (firstChar ? resolveLexemeId(firstChar) : undefined);
    if (!resolved || !LEXEME_MAP.has(resolved)) return;
    const existing = await db.studyRecords.get(resolved);
    if (!existing) {
      await db.studyRecords.put(createInitialRecord(resolved, new Date(), 'cloze'));
      onRefreshData();
    }
  };

  const handleJumpToZaojuWord = (word: string, targetLessonId: string) => {
    const targetLesson = getLessonById(targetLessonId);
    const matchIdx = targetLesson.zaojuPrompts.findIndex(
      (p) => p.word.includes(word) || word.includes(p.word)
    );
    setLessonId(targetLesson.id);
    setSelectedPromptIdx(matchIdx >= 0 ? matchIdx : 0);
    setSavedMsg(null);
    setAiResult(null);
    setSubTab('zaoju');
    onStateChange?.({ lessonId: targetLesson.id, subTab: 'zaoju' });
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation + Lesson Selector */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-[var(--surface)] border border-[var(--border)] p-1 gap-1">
            {(
              [
                { id: 'grammar', label: '语法 · Grammar & 扩展' },
                { id: 'zaoju', label: '造句 · Writing Coach' },
                { id: 'reviews', label: '综合练习 & 总练习 · Reviews' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSubTab(tab.id);
                  onStateChange?.({
                    subTab: tab.id,
                    lessonId,
                    reviewId: activeReviewId,
                  });
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  subTab === tab.id
                    ? 'bg-[var(--seal)] text-white'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {subTab !== 'reviews' && (
          <LessonPicker
            selectedLessonId={lessonId}
            onSelectLesson={(id) => {
              setLessonId(id);
              setSelectedPromptIdx(0);
              setSavedMsg(null);
              setAiResult(null);
              setShowModels(false);
              onStateChange?.({ lessonId: id, subTab });
            }}
          />
        )}
      </div>

      {/* TAB 1: GRAMMAR & 扩展与替换 */}
      {subTab === 'grammar' && (
        <div className="space-y-5">
          {lesson.grammar.map((g) => {
            const step = snowballStep[g.id] ?? 1;
            const slotIdx =
              subSelections[g.id] ?? (g.substitution ? g.substitution.slots.map(() => 0) : []);
            const builtSentence = g.substitution
              ? g.substitution.template.replace(
                  /\{(\d+)\}/g,
                  (_m, i) => g.substitution!.slots[Number(i)]?.[slotIdx[Number(i)] ?? 0] ?? ''
                )
              : '';

            return (
              <section
                key={g.id}
                className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4"
              >
                <div>
                  <div className="text-xs font-mono font-semibold text-[var(--seal)]">{g.pattern}</div>
                  <h2 className="text-lg font-bold mt-1">{g.title}</h2>
                  <p className="text-sm text-[var(--ink-muted)] mt-1">{g.explanation}</p>
                </div>

                <div className="rounded-xl bg-[var(--amber-soft)] border border-[var(--border)] px-3.5 py-2.5 text-xs">
                  <strong className="text-[var(--amber)]">Common L1 / Slide Pitfall:</strong>{' '}
                  {g.l1Pitfall}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {g.examples.map((ex, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => playMandarinAudio({ text: ex.zh, voice: settings.voiceGender })}
                      className="text-left p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--seal)] flex items-start justify-between gap-2"
                    >
                      <div>
                        <div className="text-sm font-semibold">{ex.zh}</div>
                        <div className="text-xs font-mono text-[var(--seal)] mt-0.5">{ex.pinyin}</div>
                        <div className="text-xs text-[var(--ink-muted)] mt-0.5">{ex.en}</div>
                      </div>
                      <Volume2 className="w-4 h-4 text-[var(--ink-muted)] shrink-0 mt-0.5" />
                    </button>
                  ))}
                </div>

                {g.snowball && (
                  <div className="pt-3 border-t border-[var(--border)] space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        扩展 Snowball Builder
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setSnowballStep((prev) => ({
                            ...prev,
                            [g.id]: step >= g.snowball!.length ? 1 : step + 1,
                          }))
                        }
                        className="px-2.5 py-1 rounded-lg bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold"
                      >
                        {step >= g.snowball.length ? 'Reset' : 'Expand Next →'}
                      </button>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {g.snowball.slice(0, step).map((line, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => playMandarinAudio({ text: line, voice: settings.voiceGender })}
                          className="text-left px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-sm font-medium flex items-center justify-between"
                        >
                          <span>{line}</span>
                          <Volume2 className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {g.substitution && (
                  <div className="pt-3 border-t border-[var(--border)] space-y-3">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      替换 Interactive Substitution Drill
                    </div>
                    <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[var(--jade-soft)] border border-[var(--jade)]/30">
                      <span className="text-base font-bold">{builtSentence}</span>
                      <button
                        type="button"
                        onClick={() =>
                          playMandarinAudio({ text: builtSentence, voice: settings.voiceGender })
                        }
                        className="p-2 rounded-lg bg-[var(--jade)] text-white shrink-0"
                        aria-label="Speak built sentence"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {g.substitution.slots.map((choices, sIdx) => (
                        <div key={sIdx} className="flex flex-wrap gap-1.5">
                          {choices.map((c, cIdx) => {
                            const active = (slotIdx[sIdx] ?? 0) === cIdx;
                            return (
                              <button
                                key={c}
                                type="button"
                                onClick={() => {
                                  const next = [...slotIdx];
                                  next[sIdx] = cIdx;
                                  setSubSelections((prev) => ({ ...prev, [g.id]: next }));
                                }}
                                className={`px-2.5 py-1 rounded-lg text-xs border ${
                                  active
                                    ? 'bg-[var(--seal)] text-white border-[var(--seal)] font-semibold'
                                    : 'bg-[var(--bg)] border-[var(--border)]'
                                }`}
                              >
                                {c}
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            );
          })}

          {/* Book 5 Measure Word Reference Card */}
          <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold">
                Book 5 Measure Word Quick Reference (量词表 · {BOOK5_MEASURE_WORD_REFERENCE.length} MWs)
              </h2>
              <span className="text-xs text-[var(--ink-muted)]">Units 1–4</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--ink-muted)]">
                    <th className="py-2 pr-3">MW</th>
                    <th className="py-2 pr-3">Pinyin</th>
                    <th className="py-2 pr-3">Typical Nouns</th>
                    <th className="py-2">Slide / Exam Pitfall</th>
                  </tr>
                </thead>
                <tbody>
                  {BOOK5_MEASURE_WORD_REFERENCE.map((row) => (
                    <tr key={row.mw} className="border-b border-[var(--border)]/60">
                      <td className="py-2 pr-3 font-kaiti text-lg font-bold text-[var(--seal)]">
                        {row.mw}
                      </td>
                      <td className="py-2 pr-3 font-mono">{row.pinyin}</td>
                      <td className="py-2 pr-3 font-medium">{row.nouns}</td>
                      <td className="py-2 text-[var(--ink-muted)]">{row.pitfall}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: 造句 WRITING COACH */}
      {subTab === 'zaoju' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  Target Word (L{lesson.number} · {lesson.title})
                </div>
                <div className="flex flex-wrap gap-2 mt-2">
                  {lesson.zaojuPrompts.map((pr, idx) => (
                    <button
                      key={pr.word}
                      type="button"
                      onClick={() => {
                        setSelectedPromptIdx(idx);
                        setSavedMsg(null);
                        setAiResult(null);
                        setShowModels(false);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                        idx === selectedPromptIdx
                          ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal)]'
                          : 'bg-[var(--bg)] border-[var(--border)]'
                      }`}
                    >
                      {pr.word} ({pr.pinyin})
                    </button>
                  ))}
                </div>
              </div>

              {activePrompt && (
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3.5 text-xs space-y-1">
                  <div className="font-semibold text-sm">
                    {activePrompt.word}{' '}
                    <span className="font-mono text-[var(--seal)]">{activePrompt.pinyin}</span> —{' '}
                    {activePrompt.gloss}
                  </div>
                  <div className="text-[var(--ink-muted)]">Tip: {activePrompt.hint}</div>
                </div>
              )}

              <div className="space-y-2">
                <textarea
                  rows={3}
                  value={sentenceInput}
                  onChange={(e) => {
                    setSentenceInput(e.target.value);
                    setSavedMsg(null);
                  }}
                  placeholder={`Write a Chinese sentence using “${activePrompt?.word ?? ''}”...`}
                  className="w-full px-3.5 py-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] leading-relaxed"
                />

                {/* Quick sample error tester for instant learning */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSentenceInput('这个衣服紧的，我热机了')}
                    className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--seal)] underline"
                  >
                    Try sample error: “这个衣服紧的，我热机了”
                  </button>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowModels((v) => !v)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border)] text-xs font-medium"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {showModels ? 'Hide Models' : 'Model Sentences'}
                    </button>

                    {settings.aiEndpoint && settings.aiApiKey && (
                      <button
                        type="button"
                        disabled={aiLoading || !sentenceInput.trim()}
                        onClick={handleAskAiCoach}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--amber-soft)] text-[var(--amber)] text-xs font-semibold disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {aiLoading ? 'Checking...' : 'AI Coach'}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!sentenceInput.trim()}
                      onClick={handleSaveZaoju}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[var(--seal)] text-white text-xs font-semibold disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Save 造句
                    </button>
                  </div>
                </div>
              </div>

              {/* Instant Tier-1 L2 Rule Linter Diagnostics */}
              {sentenceInput.trim() && (
                <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    Tier-1 Offline L2 Linter
                  </div>
                  {liveIssues.length === 0 ? (
                    <div className="flex items-center gap-2 text-xs text-[var(--jade)] font-medium bg-[var(--jade-soft)] px-3 py-2 rounded-xl">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      No measure-word, word-order, or homophone traps detected!
                    </div>
                  ) : (
                    liveIssues.map((iss, i) => (
                      <div
                        key={`${iss.ruleId}-${i}`}
                        className={`rounded-xl px-3.5 py-2.5 text-xs border space-y-1 ${
                          iss.severity === 'error'
                            ? 'bg-[var(--seal-soft)] border-[var(--seal)]/40'
                            : 'bg-[var(--amber-soft)] border-[var(--amber)]/40'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-semibold">
                          {iss.severity === 'error' ? (
                            <AlertCircle className="w-3.5 h-3.5 text-[var(--seal)] shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
                          )}
                          <span>Flagged: “{iss.span}”</span>
                        </div>
                        <div className="text-[var(--ink)]">{iss.message}</div>
                        <div className="font-medium text-[var(--jade)]">Fix: {iss.suggestion}</div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {aiError && <p className="text-xs text-[var(--seal)]">{aiError}</p>}

              {aiResult && (
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--jade)]/40 p-3.5 space-y-1.5 text-xs">
                  <div className="font-semibold text-[var(--jade)]">AI Coach Correction:</div>
                  <div className="text-sm font-semibold">⇒ {aiResult.corrected}</div>
                  <div className="text-[var(--ink-muted)]">{aiResult.explanation}</div>
                </div>
              )}

              {showModels && activePrompt && (
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3.5 space-y-1.5 text-xs">
                  <div className="font-semibold text-[var(--ink-muted)]">Model Reference Sentences:</div>
                  {activePrompt.models.map((m, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => playMandarinAudio({ text: m, voice: settings.voiceGender })}
                      className="w-full text-left flex items-center justify-between py-1 hover:text-[var(--seal)]"
                    >
                      <span className="font-medium text-sm">{m}</span>
                      <Volume2 className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                    </button>
                  ))}
                </div>
              )}

              {savedMsg && <p className="text-xs text-[var(--jade)] font-medium">{savedMsg}</p>}
            </div>
          </div>

          {/* Right: Saved 造句 Notebook */}
          <div className="lg:col-span-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
            <h3 className="text-sm font-semibold">Saved 造句 Notebook ({zaojuEntries.length})</h3>
            {zaojuEntries.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)]">
                Your saved sentences and linter corrections appear here.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
                {zaojuEntries.slice(0, 20).map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between text-[var(--ink-muted)]">
                      <span className="font-semibold text-[var(--seal)]">{entry.targetWord}</span>
                      <span>{new Date(entry.createdAt).toLocaleDateString()}</span>
                    </div>
                    <div className="text-sm font-medium">{entry.input}</div>
                    {entry.aiFeedback && (
                      <div className="text-[var(--jade)]">⇒ {entry.aiFeedback.corrected}</div>
                    )}
                    {entry.lintIssues.length > 0 && (
                      <div className="text-[var(--amber)]">
                        {entry.lintIssues.length} linter note(s)
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: UNIT REVIEWS 1–4 & FINAL REVIEW */}
      {subTab === 'reviews' && (
        <div className="space-y-5">
          {/* 5-Review Switcher */}
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              {BOOK5_REVIEWS.map((rev) => {
                const active = rev.id === activeReview.id;
                const shortLabel =
                  rev.id === 'final-review'
                    ? '总练习 · Final Review'
                    : `综合练习(${['一', '二', '三', '四'][rev.unitNumber! - 1]}) · Unit ${rev.unitNumber}`;
                return (
                  <button
                    key={rev.id}
                    type="button"
                    onClick={() => {
                      setActiveReviewId(rev.id);
                      onStateChange?.({ subTab: 'reviews', reviewId: rev.id });
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                        : 'bg-[var(--bg)] text-[var(--ink)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    {shortLabel}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">{activeReview.title}</h2>
                <p className="text-xs text-[var(--ink-muted)]">{activeReview.subtitle}</p>
              </div>
              {onOpenQuiz && (
                <button
                  type="button"
                  onClick={() => onOpenQuiz(activeReview.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--seal-soft)] text-[var(--seal)] text-xs font-semibold hover:bg-[var(--seal)] hover:text-white transition-colors"
                >
                  <ListChecks className="w-3.5 h-3.5" />
                  Take scored quiz 测验
                </button>
              )}
            </div>
          </div>

          {/* 1. Pinyin Dictation */}
          {activeReview.pinyinDictation && activeReview.pinyinDictation.length > 0 && (
            <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
              <h3 className="text-base font-semibold">看拼音写词语 · Pinyin Dictation</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {activeReview.pinyinDictation.map((item) => {
                  const val = (dictInputs[item.id] ?? '').trim();
                  const isCorrect = isAnswerCorrect(
                    {
                      id: item.id,
                      kind: 'fill-blank',
                      skill: '',
                      prompt: '',
                      answer: item.answer,
                      acceptedPinyin: [pinyinSyllables(item.answer, item.pinyin)],
                      explanation: '',
                    },
                    val
                  );
                  const revealed = dictRevealed[item.id];
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-sm text-[var(--seal)]">
                          {item.pinyin}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            playMandarinAudio({ text: item.answer, voice: settings.voiceGender })
                          }
                          className="p-1 rounded hover:bg-[var(--surface-muted)] text-[var(--ink-muted)]"
                          aria-label={`Hear ${item.pinyin}`}
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="text-[var(--ink-muted)]">{item.gloss}</div>
                      <input
                        type="text"
                        value={dictInputs[item.id] ?? ''}
                        onChange={(e) =>
                          setDictInputs((p) => ({ ...p, [item.id]: e.target.value }))
                        }
                        placeholder="输入汉字..."
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm"
                      />
                      <div className="flex items-center justify-between">
                        {val ? (
                          <span
                            className={`font-semibold ${
                              isCorrect ? 'text-[var(--jade)]' : 'text-[var(--amber)]'
                            }`}
                          >
                            {isCorrect ? '✓ 正确 Correct!' : 'Keep checking'}
                          </span>
                        ) : (
                          <span />
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setDictRevealed((p) => ({ ...p, [item.id]: !p[item.id] }))
                          }
                          className="text-[11px] text-[var(--ink-muted)] underline"
                        >
                          {revealed ? `答案: ${item.answer}` : 'Show Answer'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 2. Pronunciation MCQs */}
          {activeReview.pronunciationMcqs && activeReview.pronunciationMcqs.length > 0 && (
            <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
              <h3 className="text-base font-semibold">给带点字选择正确读音 · Pronunciation Check</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {activeReview.pronunciationMcqs.map((q, idx) => {
                  const picked = pronAnswers[q.id];
                  const ok = picked === q.correct;
                  return (
                    <div
                      key={q.id}
                      className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-sm font-semibold">
                          <span className="font-mono text-xs text-[var(--ink-muted)] mr-1.5">
                            ({idx + 1})
                          </span>
                          {q.promptSentence}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            playMandarinAudio({
                              text: q.promptSentence.replace(/[【】]/g, ''),
                              voice: settings.voiceGender,
                            })
                          }
                          className="p-1 rounded hover:bg-[var(--surface-muted)] text-[var(--ink-muted)] shrink-0"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {q.options.map((opt) => {
                          const chosen = picked === opt.key;
                          const isRight = opt.key === q.correct;
                          return (
                            <button
                              key={opt.key}
                              type="button"
                              onClick={() => setPronAnswers((p) => ({ ...p, [q.id]: opt.key }))}
                              className={`px-2.5 py-1.5 rounded-lg border text-xs font-mono ${
                                picked
                                  ? isRight
                                    ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade)] font-bold'
                                    : chosen
                                      ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal)]'
                                      : 'border-[var(--border)] opacity-60'
                                  : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--seal)]'
                              }`}
                            >
                              {opt.key}. {opt.text}
                            </button>
                          );
                        })}
                      </div>
                      {picked && (
                        <div className={`text-xs ${ok ? 'text-[var(--jade)]' : 'text-[var(--seal)]'}`}>
                          {ok ? '✓ ' : `Answer: ${q.correct}. `}
                          {q.explanation}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 3. Component Formation / Extraction */}
          {activeReview.componentDrills && activeReview.componentDrills.length > 0 && (
            <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
              <h3 className="text-base font-semibold">
                {activeReview.componentDrills[0]?.mode === 'extract-radical'
                  ? '写出偏旁再组字 · Radical Extract & Build'
                  : '加偏旁组字 · Component Builder'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {activeReview.componentDrills.map((item) => {
                  const picked = compAnswers[item.id];
                  const correct = picked === item.radical;
                  const isExtract = item.mode === 'extract-radical';
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-kaiti text-xl font-bold">
                          {isExtract
                            ? `${item.base} (${picked ?? '□'}) → ${correct ? item.target : '?'}`
                            : `${item.base} + ${picked ?? '□'} → ${correct ? item.target : '?'}`}
                        </span>
                        {correct && (
                          <button
                            type="button"
                            onClick={() =>
                              playMandarinAudio({ text: item.target, voice: settings.voiceGender })
                            }
                            className="inline-flex items-center gap-1 text-xs font-mono text-[var(--jade)]"
                          >
                            {item.pinyin}
                            <Volume2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {item.radicalChoices.map((rad) => (
                          <button
                            key={rad}
                            type="button"
                            onClick={() => setCompAnswers((p) => ({ ...p, [item.id]: rad }))}
                            className={`px-2 py-1 rounded-lg text-xs border ${
                              picked === rad
                                ? rad === item.radical
                                  ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade)] font-bold'
                                  : 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal)]'
                                : 'border-[var(--border)] bg-[var(--surface)]'
                            }`}
                          >
                            {rad}
                          </button>
                        ))}
                      </div>
                      {picked && !correct && (
                        <div className="text-[11px] text-[var(--seal)]">
                          {isExtract
                            ? `Look at the semantic radical inside “${item.base}”!`
                            : 'Try another semantic radical!'}
                        </div>
                      )}
                      {correct && (
                        <div className="text-[11px] text-[var(--jade)]">{item.gloss}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 4. Collocations */}
          {activeReview.collocationGroups && activeReview.collocationGroups.length > 0 && (
            <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
              <h3 className="text-base font-semibold">连一连，组词语 · Collocation Matcher</h3>
              {activeReview.collocationGroups.map((group, gIdx) => {
                const rights = group.map((x) => x.right);
                return (
                  <div key={gIdx} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {group.map((item) => {
                      const chosen = collocSelections[item.id];
                      const ok = chosen === item.right;
                      return (
                        <div
                          key={item.id}
                          className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 space-y-2 text-xs"
                        >
                          <div className="font-semibold text-sm">
                            {item.left} +{' '}
                            <span className={ok ? 'text-[var(--jade)]' : 'text-[var(--seal)]'}>
                              {chosen ?? '___'}
                            </span>
                          </div>
                          <select
                            aria-label={`Match for ${item.left}`}
                            value={chosen ?? ''}
                            onChange={(e) =>
                              setCollocSelections((p) => ({ ...p, [item.id]: e.target.value }))
                            }
                            className="w-full px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)]"
                          >
                            <option value="">Select…</option>
                            {rights.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                          {chosen && (
                            <div className={ok ? 'text-[var(--jade)] font-medium' : 'text-[var(--seal)]'}>
                              {ok ? `${item.result} (${item.gloss})` : 'Mismatch — try another'}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </section>
          )}

          {/* 5. Typo Fixes (改错别字) */}
          {activeReview.typoFixes && activeReview.typoFixes.length > 0 && (
            <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
              <h3 className="text-base font-semibold">改正错别字 · Character Typo Fixes</h3>
              <div className="space-y-3">
                {activeReview.typoFixes.map((item, idx) => {
                  const cur = typoInputs[item.id] ?? item.wrongChars.map(() => '');
                  const allFilled = cur.every((v) => v.trim().length > 0);
                  const allRight = item.rightChars.every((rc, i) => cur[i]?.trim() === rc);
                  const showHint = typoHints[item.id];
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3.5 space-y-2.5 text-sm"
                    >
                      <div className="font-medium">
                        <span className="font-mono text-xs text-[var(--ink-muted)] mr-2">
                          ({idx + 1})
                        </span>
                        {item.promptSentence}
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        {item.wrongChars.map((wc, wIdx) => (
                          <label key={wIdx} className="inline-flex items-center gap-1.5">
                            <span className="text-[var(--seal)] font-semibold">【{wc}】→</span>
                            <input
                              type="text"
                              maxLength={2}
                              value={cur[wIdx] ?? ''}
                              onChange={(e) => {
                                const next = [...cur];
                                next[wIdx] = e.target.value;
                                setTypoInputs((p) => ({ ...p, [item.id]: next }));
                              }}
                              placeholder="改"
                              className="w-12 text-center px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] font-kaiti text-base"
                            />
                          </label>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            setTypoHints((p) => ({ ...p, [item.id]: !p[item.id] }))
                          }
                          className="ml-auto text-[11px] text-[var(--ink-muted)] underline"
                        >
                          {showHint ? 'Hide Hint & Answer' : 'Hint & Answer'}
                        </button>
                      </div>
                      {allFilled && (
                        <div className={`text-xs font-medium ${allRight ? 'text-[var(--jade)]' : 'text-[var(--seal)]'}`}>
                          {allRight
                            ? `✓ 全部改对! ${item.hint}`
                            : 'Check one or more replacements above.'}
                        </div>
                      )}
                      {showHint && (
                        <div className="text-xs text-[var(--ink-muted)] bg-[var(--surface)] px-3 py-2 rounded-lg border border-[var(--border)]">
                          <strong className="text-[var(--jade)]">
                            Answer: {item.rightChars.join(' / ')}
                          </strong>{' '}
                          — {item.hint}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 6. Cloze Banks */}
          {activeReview.clozeBanks &&
            activeReview.clozeBanks.map((group, gIdx) => (
              <section
                key={gIdx}
                className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-base font-semibold">{group.title}</h3>
                  <span className="text-xs font-mono text-[var(--ink-muted)]">
                    Bank: {group.bank.join(' · ')}
                  </span>
                </div>
                <div className="space-y-2.5">
                  {group.items.map((item, idx) => {
                    const picked = mwAnswers[item.id];
                    const ok = picked === item.answer;
                    const resolvable = Boolean(
                      resolveLexemeId(item.answer) ?? resolveLexemeId(Array.from(item.answer)[0] ?? '')
                    );
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                      >
                        <div>
                          <span className="font-mono text-xs text-[var(--ink-muted)] mr-2">
                            ({idx + 1})
                          </span>
                          {item.before}
                          <select
                            aria-label={`Blank ${item.id}`}
                            value={picked ?? ''}
                            onChange={(e) =>
                              setMwAnswers((p) => ({ ...p, [item.id]: e.target.value }))
                            }
                            className="mx-1.5 px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] font-semibold"
                          >
                            <option value="">__</option>
                            {group.bank.map((mw) => (
                              <option key={mw} value={mw}>
                                {mw}
                              </option>
                            ))}
                          </select>
                          {item.after}
                        </div>
                        {picked && (
                          <div
                            className={`text-xs flex items-center gap-2 ${
                              ok ? 'text-[var(--jade)]' : 'text-[var(--seal)]'
                            }`}
                          >
                            <span>
                              {ok
                                ? `✓ ${item.explanation}`
                                : `Expected “${item.answer}” — ${item.explanation}`}
                            </span>
                            {!ok && resolvable && (
                              <button
                                type="button"
                                onClick={() => handleSendTrapToFsrs(item.answer)}
                                className="px-2 py-0.5 rounded bg-[var(--seal-soft)] text-[var(--seal)] font-semibold shrink-0"
                              >
                                + FSRS
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}

          {/* 7. Word-Order MCQs */}
          {activeReview.wordOrderMcqs && activeReview.wordOrderMcqs.length > 0 && (
            <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
              <h3 className="text-base font-semibold">选择填空 · Word-Order Drills</h3>
              <div className="space-y-3">
                {activeReview.wordOrderMcqs.map((q, idx) => {
                  const picked = mcqAnswers[q.id];
                  const ok = picked === q.correct;
                  return (
                    <div
                      key={q.id}
                      className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-4 space-y-2.5"
                    >
                      <div className="text-sm font-semibold">
                        ({idx + 1}) {q.prompt}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {q.options.map((opt) => {
                          const chosen = picked === opt.key;
                          const isRight = opt.key === q.correct;
                          return (
                            <button
                              key={opt.key}
                              type="button"
                              onClick={() => {
                                setMcqAnswers((p) => ({ ...p, [q.id]: opt.key }));
                                if (isRight) {
                                  playMandarinAudio({ text: opt.text, voice: settings.voiceGender });
                                }
                              }}
                              className={`text-left px-3 py-2 rounded-xl border text-xs ${
                                picked
                                  ? isRight
                                    ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade)] font-semibold'
                                    : chosen
                                      ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal)]'
                                      : 'border-[var(--border)] opacity-60'
                                  : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--seal)]'
                              }`}
                            >
                              <span className="font-mono font-bold mr-1.5">{opt.key}.</span>
                              {opt.text}
                            </button>
                          );
                        })}
                      </div>
                      {picked && (
                        <div className={`text-xs ${ok ? 'text-[var(--jade)]' : 'text-[var(--seal)]'}`}>
                          {ok ? 'Correct! ' : `Answer: ${q.correct}. `}
                          {q.ruleNote}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 8. Scrambles (连词成句) */}
          {activeReview.scrambles && activeReview.scrambles.length > 0 && (
            <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
              <h3 className="text-base font-semibold">连词成句 · Sentence Scramble</h3>
              <div className="space-y-3">
                {activeReview.scrambles.map((item, idx) => {
                  const pickedIndices = scramblePicks[item.id] ?? [];
                  const sortedIndices = [...item.chunks.keys()].sort((a, b) => {
                    const ca = item.chunks[a];
                    const cb = item.chunks[b];
                    if (ca === '。') return 1;
                    if (cb === '。') return -1;
                    return ca.localeCompare(cb, 'zh-Hans-CN');
                  });
                  const built = pickedIndices.map((i) => item.chunks[i]).join('');
                  const isSolved = built === item.correctSentence;

                  return (
                    <div
                      key={item.id}
                      className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-4 space-y-3 text-sm"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono text-[var(--ink-muted)]">
                          ({idx + 1}) {item.hint}
                        </span>
                        <button
                          type="button"
                          onClick={() => setScramblePicks((p) => ({ ...p, [item.id]: [] }))}
                          className="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)] hover:text-[var(--seal)]"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reset
                        </button>
                      </div>

                      <div className="min-h-[42px] rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3 py-2 flex flex-wrap items-center gap-1.5">
                        {pickedIndices.length === 0 ? (
                          <span className="text-xs text-[var(--ink-muted)]">
                            Tap word chunks below in order…
                          </span>
                        ) : (
                          pickedIndices.map((chunkIdx, pos) => (
                            <button
                              key={`${chunkIdx}-${pos}`}
                              type="button"
                              onClick={() =>
                                setScramblePicks((p) => ({
                                  ...p,
                                  [item.id]: pickedIndices.filter((_, pIdx) => pIdx !== pos),
                                }))
                              }
                              className="px-2.5 py-1 rounded-lg bg-[var(--seal-soft)] text-[var(--seal)] font-medium text-xs"
                            >
                              {item.chunks[chunkIdx]}
                            </button>
                          ))
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {sortedIndices.map((origIdx) => {
                          const used = pickedIndices.includes(origIdx);
                          return (
                            <button
                              key={origIdx}
                              type="button"
                              disabled={used}
                              onClick={() =>
                                setScramblePicks((p) => ({
                                  ...p,
                                  [item.id]: [...pickedIndices, origIdx],
                                }))
                              }
                              className={`px-3 py-1.5 rounded-xl border text-xs font-medium ${
                                used
                                  ? 'opacity-35 border-[var(--border)] bg-[var(--surface-muted)]'
                                  : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--seal)]'
                              }`}
                            >
                              {item.chunks[origIdx]}
                            </button>
                          );
                        })}
                      </div>

                      {pickedIndices.length === item.chunks.length && (
                        <div
                          className={`text-xs flex items-center justify-between gap-2 font-medium ${
                            isSolved ? 'text-[var(--jade)]' : 'text-[var(--seal)]'
                          }`}
                        >
                          <span>
                            {isSolved
                              ? `✓ ${item.correctSentence}`
                              : `Not quite yet — expected: ${item.correctSentence}`}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              playMandarinAudio({
                                text: item.correctSentence,
                                voice: settings.voiceGender,
                              })
                            }
                            className="p-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)]"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 9. Sentence Corrections (改病句) with Live Linter */}
          {activeReview.sentenceCorrections && activeReview.sentenceCorrections.length > 0 && (
            <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
              <h3 className="text-base font-semibold">修改病句 · Fix the Ill-Formed Sentence</h3>
              <div className="space-y-3">
                {activeReview.sentenceCorrections.map((item, idx) => {
                  const val = correctionInputs[item.id] ?? '';
                  const revealed = correctionRevealed[item.id];
                  const lintCheck = val.trim() ? lintZaojuSentence(val) : [];
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-4 space-y-2.5 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono text-xs text-[var(--ink-muted)] mr-1.5">
                            ({idx + 1})
                          </span>
                          <span className="line-through text-[var(--seal)] font-medium">
                            {item.wrongSentence}
                          </span>
                        </div>
                        {item.trapWord && (
                          <span className="px-2 py-0.5 rounded bg-[var(--amber-soft)] text-[var(--amber)] text-[11px] font-semibold">
                            Trap: {item.trapWord}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={val}
                          onChange={(e) =>
                            setCorrectionInputs((p) => ({ ...p, [item.id]: e.target.value }))
                          }
                          placeholder="Type the corrected sentence..."
                          className="flex-1 px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setCorrectionRevealed((p) => ({ ...p, [item.id]: !p[item.id] }))
                          }
                          className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold shrink-0"
                        >
                          {revealed ? 'Hide Model' : 'Compare Model'}
                        </button>
                      </div>
                      {val.trim() && (
                        <div className="text-xs">
                          {lintCheck.length === 0 ? (
                            <span className="text-[var(--jade)]">✓ Linter sees no structural traps in your fix.</span>
                          ) : (
                            <span className="text-[var(--amber)]">
                              Linter tip: {lintCheck[0].message}
                            </span>
                          )}
                        </div>
                      )}
                      {revealed && (
                        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2 font-semibold text-[var(--jade)]">
                            <span>Model: {item.modelCorrection}</span>
                            <button
                              type="button"
                              onClick={() =>
                                playMandarinAudio({
                                  text: item.modelCorrection,
                                  voice: settings.voiceGender,
                                })
                              }
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="text-[var(--ink-muted)]">{item.explanation}</div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 10. Sentence Rewrites */}
          {activeReview.rewrites && activeReview.rewrites.length > 0 && (
            <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
              <h3 className="text-base font-semibold">改写句子 · Sentence Transformation</h3>
              <div className="space-y-3">
                {activeReview.rewrites.map((item, idx) => {
                  const val = rewriteInputs[item.id] ?? '';
                  const revealed = rewriteRevealed[item.id];
                  const rubric = rewriteRubric[item.id] ?? REWRITE_RUBRIC.map(() => false);
                  const confirmed = Boolean(rewriteConfirmed[item.id]);
                  const similarity = val.trim()
                    ? Math.round(responseSimilarity(val, item.modelAnswer) * 100)
                    : 0;
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-4 space-y-2 text-sm"
                    >
                      <div>
                        <span className="font-mono text-xs text-[var(--ink-muted)] mr-1.5">
                          ({idx + 1})
                        </span>
                        <span className="font-semibold">{item.prompt}</span>
                      </div>
                      <div className="text-xs text-[var(--amber)] font-medium">{item.cue}</div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={val}
                          onChange={(e) => {
                            setRewriteInputs((p) => ({ ...p, [item.id]: e.target.value }));
                            setRewriteConfirmed((p) => ({ ...p, [item.id]: false }));
                          }}
                          placeholder="Write your transformation..."
                          className="flex-1 px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setRewriteRevealed((p) => ({ ...p, [item.id]: !p[item.id] }))
                          }
                          className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold shrink-0"
                        >
                          {revealed ? 'Hide Model' : 'Show Model'}
                        </button>
                      </div>
                      {val.trim() && (
                        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold">
                              Rubric self-check · {similarity}% similar to model
                            </span>
                            {confirmed && (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--jade-soft)] text-[var(--jade)] font-semibold">
                                ✓ Human-confirmed
                              </span>
                            )}
                          </div>
                          <p className="text-[var(--ink-muted)]">
                            Open rewrites are not auto-graded. Check each criterion, then confirm
                            yourself.
                          </p>
                          <div className="space-y-1">
                            {REWRITE_RUBRIC.map((criterion, cIdx) => (
                              <label key={criterion} className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={rubric[cIdx] ?? false}
                                  onChange={(e) => {
                                    const next = [...rubric];
                                    next[cIdx] = e.target.checked;
                                    setRewriteRubric((p) => ({ ...p, [item.id]: next }));
                                    setRewriteConfirmed((p) => ({ ...p, [item.id]: false }));
                                  }}
                                />
                                <span>{criterion}</span>
                              </label>
                            ))}
                          </div>
                          <button
                            type="button"
                            disabled={!rubric.every(Boolean)}
                            onClick={() =>
                              setRewriteConfirmed((p) => ({ ...p, [item.id]: true }))
                            }
                            className="px-3 py-1.5 rounded-lg bg-[var(--jade)] text-white font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Confirm my rewrite
                          </button>
                        </div>
                      )}
                      {revealed && (
                        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between font-semibold text-[var(--jade)]">
                            <span>Model: {item.modelAnswer}</span>
                            <button
                              type="button"
                              onClick={() =>
                                playMandarinAudio({
                                  text: item.modelAnswer,
                                  voice: settings.voiceGender,
                                })
                              }
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="text-[var(--ink-muted)]">{item.explanation}</div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 11. True / False Story Checks */}
          {activeReview.trueFalseItems && activeReview.trueFalseItems.length > 0 && (
            <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
              <h3 className="text-base font-semibold">判断对错 · True / False Comprehension</h3>
              <div className="space-y-2.5">
                {activeReview.trueFalseItems.map((item, idx) => {
                  const picked = tfAnswers[item.id];
                  const answered = picked !== undefined;
                  const isRight = picked === item.isTrue;
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3.5 space-y-2 text-sm"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <span className="font-mono text-xs text-[var(--ink-muted)] mr-1.5">
                            ({idx + 1})
                          </span>
                          {item.statement}
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          {([true, false] as const).map((val) => (
                            <button
                              key={String(val)}
                              type="button"
                              onClick={() => setTfAnswers((p) => ({ ...p, [item.id]: val }))}
                              className={`px-3 py-1 rounded-lg border text-xs font-bold ${
                                answered
                                  ? item.isTrue === val
                                    ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade)]'
                                    : picked === val
                                      ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal)]'
                                      : 'border-[var(--border)] opacity-55'
                                  : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--seal)]'
                              }`}
                            >
                              {val ? '√ True' : '× False'}
                            </button>
                          ))}
                        </div>
                      </div>
                      {answered && (
                        <div className={`text-xs ${isRight ? 'text-[var(--jade)]' : 'text-[var(--seal)]'}`}>
                          {item.explanation}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 12. Short Reading Passage */}
          {activeReview.shortPassage && (
            <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold">{activeReview.shortPassage.title}</h3>
                <button
                  type="button"
                  onClick={() =>
                    playMandarinAudio({
                      text: activeReview.shortPassage!.paragraphs.join(' '),
                      voice: settings.voiceGender,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--seal-soft)] text-[var(--seal)] text-xs font-semibold"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  Listen All
                </button>
              </div>
              <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-4 space-y-2.5 text-sm leading-relaxed">
                {activeReview.shortPassage.paragraphs.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
              <div className="space-y-2.5">
                {activeReview.shortPassage.questions.map((q, idx) => {
                  const picked = tfAnswers[q.id];
                  const answered = picked !== undefined;
                  const isRight = picked === q.isTrue;
                  return (
                    <div
                      key={q.id}
                      className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3.5 space-y-2 text-sm"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <span className="font-mono text-xs text-[var(--ink-muted)] mr-1.5">
                            ({idx + 1})
                          </span>
                          {q.statement}
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          {([true, false] as const).map((val) => (
                            <button
                              key={String(val)}
                              type="button"
                              onClick={() => setTfAnswers((p) => ({ ...p, [q.id]: val }))}
                              className={`px-3 py-1 rounded-lg border text-xs font-bold ${
                                answered
                                  ? q.isTrue === val
                                    ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade)]'
                                    : picked === val
                                      ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal)]'
                                      : 'border-[var(--border)] opacity-55'
                                  : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--seal)]'
                              }`}
                            >
                              {val ? '√ True' : '× False'}
                            </button>
                          ))}
                        </div>
                      </div>
                      {answered && (
                        <div className={`text-xs ${isRight ? 'text-[var(--jade)]' : 'text-[var(--seal)]'}`}>
                          {q.explanation}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 13. Integrated Cloze Passage (总练习 p. 118) */}
          {activeReview.clozePassage && (
            <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
              <h3 className="text-base font-semibold">{activeReview.clozePassage.title}</h3>
              <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-4 text-sm leading-loose">
                {activeReview.clozePassage.segments.map((seg, i) => {
                  if (!seg.blank) return <span key={i}>{seg.text}</span>;
                  const b = seg.blank;
                  const picked = clozePassageAnswers[b.id];
                  const ok = picked === b.answer;
                  return (
                    <select
                      key={b.id}
                      aria-label={`Dialogue blank ${b.id}`}
                      value={picked ?? ''}
                      onChange={(e) =>
                        setClozePassageAnswers((p) => ({ ...p, [b.id]: e.target.value }))
                      }
                      className={`mx-1 px-2 py-0.5 rounded-lg border font-semibold text-xs ${
                        picked
                          ? ok
                            ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade)]'
                            : 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal)]'
                          : 'bg-[var(--surface)] border-[var(--border)]'
                      }`}
                    >
                      <option value="">__</option>
                      {b.choices.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  );
                })}
              </div>
              <div className="space-y-1.5 text-xs">
                {activeReview.clozePassage.segments.map((seg) => {
                  if (!seg.blank) return null;
                  const b = seg.blank;
                  const picked = clozePassageAnswers[b.id];
                  if (!picked) return null;
                  const ok = picked === b.answer;
                  return (
                    <div key={b.id} className={ok ? 'text-[var(--jade)]' : 'text-[var(--seal)]'}>
                      <strong>{b.answer}:</strong> {b.explanation}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 14. Review Zaoju Practice Links */}
          {activeReview.zaojuWords && activeReview.zaojuWords.length > 0 && (
            <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
              <h3 className="text-base font-semibold">造句专项练习 · Click to Practice in 造句 Coach</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {activeReview.zaojuWords.map((zw) => (
                  <button
                    key={zw.word}
                    type="button"
                    onClick={() => handleJumpToZaojuWord(zw.word, zw.lessonId)}
                    className="text-left p-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--seal)] space-y-1"
                  >
                    <div className="font-semibold text-sm text-[var(--seal)]">{zw.word}</div>
                    <div className="text-xs text-[var(--ink-muted)]">{zw.hint}</div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
