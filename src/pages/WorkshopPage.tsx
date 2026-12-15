import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Eye,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { getLessonById, UNIT1_LESSONS } from '../data/curriculum.ts';
import {
  MEASURE_WORD_REFERENCE,
  UNIT1_COLLOCATIONS_GROUP1,
  UNIT1_COLLOCATIONS_GROUP2,
  UNIT1_COMPONENT_DRILL,
  UNIT1_MW_BANK,
  UNIT1_MW_CLOZE,
  UNIT1_WORD_ORDER_MCQS,
} from '../data/unit1Review.ts';
import { requestAiZaojuCoach } from '../lib/aiCoach.ts';
import { playMandarinAudio } from '../lib/audio.ts';
import { db, logStudyActivity, type AppSettings, type ZaojuEntry } from '../lib/db.ts';
import { createInitialRecord } from '../lib/fsrs.ts';
import { lintZaojuSentence, type LintIssue } from '../lib/zaojuLinter.ts';

type WorkshopTab = 'grammar' | 'zaoju' | 'review1';

interface WorkshopPageProps {
  initialLessonId?: string;
  initialSubTab?: WorkshopTab;
  settings: AppSettings;
  zaojuEntries: ZaojuEntry[];
  onRefreshData: () => void;
}

export function WorkshopPage({
  initialLessonId = 'lesson-1',
  initialSubTab = 'zaoju',
  settings,
  zaojuEntries,
  onRefreshData,
}: WorkshopPageProps) {
  const [subTab, setSubTab] = useState<WorkshopTab>(initialSubTab);
  const [lessonId, setLessonId] = useState(initialLessonId);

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

  // Review 1 interactive states
  const [compAnswers, setCompAnswers] = useState<Record<string, string>>({});
  const [collocSelections, setCollocSelections] = useState<Record<string, string>>({});
  const [mwAnswers, setMwAnswers] = useState<Record<string, string>>({});
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, string>>({});

  useEffect(() => {
    setLessonId(initialLessonId);
    setSelectedPromptIdx(0);
  }, [initialLessonId]);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const activePrompt = lesson.zaojuPrompts[selectedPromptIdx] ?? lesson.zaojuPrompts[0];

  const liveIssues: LintIssue[] = useMemo(
    () => lintZaojuSentence(sentenceInput, activePrompt?.word),
    [sentenceInput, activePrompt?.word]
  );

  const handleSaveZaoju = async () => {
    if (!sentenceInput.trim()) return;
    await db.zaojuEntries.add({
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
    const id = `c-${charOrWord}`;
    const existing = await db.studyRecords.get(id);
    if (!existing) {
      await db.studyRecords.put(createInitialRecord(id, new Date(), 'cloze'));
      onRefreshData();
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation + Lesson Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-[var(--surface)] border border-[var(--border)] p-1 gap-1">
          {(
            [
              { id: 'grammar', label: '语法 · Grammar & 扩展' },
              { id: 'zaoju', label: '造句 · Writing Coach' },
              { id: 'review1', label: '综合练习(一) · Review 1' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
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

        {subTab !== 'review1' && (
          <div className="flex gap-1.5">
            {UNIT1_LESSONS.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => {
                  setLessonId(l.id);
                  setSelectedPromptIdx(0);
                  setSavedMsg(null);
                  setAiResult(null);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                  lessonId === l.id
                    ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                    : 'bg-[var(--surface)] border-[var(--border)]'
                }`}
              >
                L{l.number} · {l.title}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* TAB 1: GRAMMAR & 扩展与替换 */}
      {subTab === 'grammar' && (
        <div className="space-y-5">
          {lesson.grammar.map((g) => {
            const step = snowballStep[g.id] ?? 1;
            const slotIdx = subSelections[g.id] ?? (g.substitution ? g.substitution.slots.map(() => 0) : []);
            const builtSentence = g.substitution
              ? g.substitution.template.replace(/\{(\d+)\}/g, (_m, i) => g.substitution!.slots[Number(i)]?.[slotIdx[Number(i)] ?? 0] ?? '')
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
                  <strong className="text-[var(--amber)]">Common L1 / Slide Pitfall:</strong> {g.l1Pitfall}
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
                        onClick={() => playMandarinAudio({ text: builtSentence, voice: settings.voiceGender })}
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

          {/* Measure Word Reference Card */}
          <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
            <h2 className="text-base font-semibold">Unit 1 Measure Word Quick Reference (量词表)</h2>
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
                  {MEASURE_WORD_REFERENCE.map((row) => (
                    <tr key={row.mw} className="border-b border-[var(--border)]/60">
                      <td className="py-2 pr-3 font-kaiti text-lg font-bold text-[var(--seal)]">{row.mw}</td>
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
                  Target Word ({lesson.title})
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

      {/* TAB 3: UNIT 1 REVIEW (综合练习一) */}
      {subTab === 'review1' && (
        <div className="space-y-5">
          {/* 1. Component Formation (照例子写一写, p. 25) */}
          <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
            <h2 className="text-base font-semibold">1. Component Builder (照例子写一写 · 采+艹→菜)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {UNIT1_COMPONENT_DRILL.map((item) => {
                const picked = compAnswers[item.id];
                const correct = picked === item.radical;
                return (
                  <div
                    key={item.id}
                    className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-kaiti text-2xl font-bold">
                        {item.base} + {picked ?? '□'} → {correct ? item.target : '?'}
                      </span>
                      {correct && (
                        <span className="text-xs font-mono text-[var(--jade)]">{item.pinyin}</span>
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
                      <div className="text-[11px] text-[var(--seal)]">Try another semantic radical!</div>
                    )}
                    {correct && (
                      <div className="text-[11px] text-[var(--jade)]">{item.gloss}</div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* 2. Collocations (连一连 组词语, p. 26) */}
          <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
            <h2 className="text-base font-semibold">2. Collocation Matcher (连一连，组词语)</h2>
            {[UNIT1_COLLOCATIONS_GROUP1, UNIT1_COLLOCATIONS_GROUP2].map((group, gIdx) => {
              const rights = group.map((x) => x.right);
              return (
                <div key={gIdx} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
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

          {/* 3. Measure-Word Cloze (选词语填空, p. 26) */}
          <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold">3. Measure-Word Cloze (选词语填空)</h2>
              <span className="text-xs font-mono text-[var(--ink-muted)]">
                Bank: {UNIT1_MW_BANK.join(' · ')}
              </span>
            </div>
            <div className="space-y-2.5">
              {UNIT1_MW_CLOZE.map((item, idx) => {
                const picked = mwAnswers[item.id];
                const ok = picked === item.answer;
                return (
                  <div
                    key={item.id}
                    className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                  >
                    <div>
                      <span className="font-mono text-xs text-[var(--ink-muted)] mr-2">({idx + 1})</span>
                      {item.before}
                      <select
                        aria-label={`Blank ${idx + 1}`}
                        value={picked ?? ''}
                        onChange={(e) => setMwAnswers((p) => ({ ...p, [item.id]: e.target.value }))}
                        className="mx-1.5 px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] font-semibold"
                      >
                        <option value="">__</option>
                        {UNIT1_MW_BANK.map((mw) => (
                          <option key={mw} value={mw}>
                            {mw}
                          </option>
                        ))}
                      </select>
                      {item.after}
                    </div>
                    {picked && (
                      <div className={`text-xs flex items-center gap-2 ${ok ? 'text-[var(--jade)]' : 'text-[var(--seal)]'}`}>
                        <span>{ok ? `✓ ${item.explanation}` : `Expected “${item.answer}” — ${item.explanation}`}</span>
                        {!ok && (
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

          {/* 4. Word-Order MCQs (选择填空, pp. 27–28) */}
          <section className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3">
            <h2 className="text-base font-semibold">4. Word-Order Drills (选择填空)</h2>
            <div className="space-y-3">
              {UNIT1_WORD_ORDER_MCQS.map((q, idx) => {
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
        </div>
      )}
    </div>
  );
}
