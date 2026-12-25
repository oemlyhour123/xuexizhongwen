import {
  AlertCircle,
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  ListChecks,
  MessageSquare,
  Pencil,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Undo2,
  Volume2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { handleRovingTabKeyDown } from '../components/AccessibleTabs.tsx';
import { LessonPicker } from '../components/LessonPicker.tsx';
import { SpeakingWorkshop } from '../components/SpeakingWorkshop.tsx';
import { BOOK5_MEASURE_WORD_REFERENCE, BOOK5_REVIEWS } from '../data/book5Reviews.ts';
import { pinyinSyllables } from '../data/quizBank.ts';
import { getLessonById, LEXEME_MAP, resolveLexemeId } from '../data/curriculum.ts';
import { getGrammarBridge } from '../data/zhongwenBridge.ts';
import { requestAiZaojuCoach } from '../lib/aiCoach.ts';
import { playMandarinAudio } from '../lib/audio.ts';
import {
  db,
  deleteZaojuEntry,
  logStudyActivity,
  makeClientId,
  restoreZaojuEntry,
  toggleZaojuPinToFsrs,
  updateZaojuEntry,
  type AppSettings,
  type ZaojuEntry,
} from '../lib/db.ts';
import { createInitialRecord } from '../lib/fsrs.ts';
import { alignExampleRuby, buildPatternRuby } from '../lib/grammarHighlight.ts';
import { isAnswerCorrect, responseSimilarity } from '../lib/quizEngine.ts';
import {
  attachZaojuAiFeedback,
  createZaojuDraft,
  getActiveAiFeedback,
  updateZaojuDraftText,
  type ZaojuDraftState,
} from '../lib/zaojuDraft.ts';
import { lintZaojuSentence, type LintIssue } from '../lib/zaojuLinter.ts';
import type { GrammarPoint, UnitReviewData } from '../types/curriculum.ts';

export type WorkshopTab = 'grammar' | 'zaoju' | 'speaking' | 'reviews';

export function segmentSentenceWithIssues(
  text: string,
  issues: LintIssue[]
): {
  segments: Array<{ text: string; issueIndex?: number }>;
  unmatchedIssues: Array<{ issue: LintIssue; issueIndex: number }>;
} {
  const matched: Array<{ start: number; end: number; issueIndex: number }> = [];
  const unmatchedIssues: Array<{ issue: LintIssue; issueIndex: number }> = [];

  issues.forEach((issue, issueIndex) => {
    const span = issue.span;
    if (!span) {
      unmatchedIssues.push({ issue, issueIndex });
      return;
    }

    let searchFrom = 0;
    let foundAt = -1;
    while (searchFrom <= text.length - span.length) {
      const idx = text.indexOf(span, searchFrom);
      if (idx === -1) break;
      const end = idx + span.length;
      const overlaps = matched.some((m) => idx < m.end && end > m.start);
      if (!overlaps) {
        foundAt = idx;
        break;
      }
      searchFrom = idx + 1;
    }

    if (foundAt === -1) {
      unmatchedIssues.push({ issue, issueIndex });
    } else {
      matched.push({ start: foundAt, end: foundAt + span.length, issueIndex });
    }
  });

  matched.sort((a, b) => a.start - b.start);

  const segments: Array<{ text: string; issueIndex?: number }> = [];
  let cursor = 0;
  for (const range of matched) {
    if (range.start > cursor) {
      segments.push({ text: text.slice(cursor, range.start) });
    }
    segments.push({
      text: text.slice(range.start, range.end),
      issueIndex: range.issueIndex,
    });
    cursor = range.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor) });
  }

  return { segments, unmatchedIssues };
}

const REWRITE_RUBRIC = [
  'Uses the required structure or cue',
  'Keeps the original meaning intact',
  'Grammar and word choice sound natural',
];

const formatCount = (n: number) => new Intl.NumberFormat().format(n);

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

  // Grammar view, focus step, Pinyin toggle, snowball & substitution states
  const [grammarView, setGrammarView] = useState<'focus' | 'all'>('focus');
  const [grammarIndex, setGrammarIndex] = useState(0);
  const [showGrammarPinyin, setShowGrammarPinyin] = useState(true);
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
  const [zaojuSaveError, setZaojuSaveError] = useState<string | null>(null);
  const [zaojuSaving, setZaojuSaving] = useState(false);
  const [showAllZaoju, setShowAllZaoju] = useState(false);
  const [activeIssueIdx, setActiveIssueIdx] = useState<number | null>(null);
  const [editingEntryId, setEditingEntryId] = useState<number | null>(null);
  const [editingOriginalInput, setEditingOriginalInput] = useState<string>('');
  const [expandedRecheckIds, setExpandedRecheckIds] = useState<Record<number, boolean>>({});
  const [undoToast, setUndoToast] = useState<{ id: number; targetWord: string } | null>(null);
  const [zaojuMobilePane, setZaojuMobilePane] = useState<"write" | "notebook">("write");
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const zaojuTextareaRef = useRef<HTMLTextAreaElement>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const pendingPromptJumpRef = useRef<{ lessonId: string; promptIdx: number } | null>(null);
  const zaojuDraftRef = useRef<ZaojuDraftState>(
    createZaojuDraft(initialLessonId, getLessonById(initialLessonId).zaojuPrompts[0]?.word ?? '')
  );

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) {
        clearTimeout(undoTimerRef.current);
        undoTimerRef.current = null;
      }
      aiAbortRef.current?.abort();
      aiAbortRef.current = null;
    };
  }, []);

  const activeZaojuEntries = useMemo(
    () => zaojuEntries.filter((entry) => !entry.deletedAt),
    [zaojuEntries]
  );

  const editingEntry = useMemo(
    () =>
      editingEntryId !== null
        ? activeZaojuEntries.find((entry) => entry.id === editingEntryId) ?? null
        : null,
    [activeZaojuEntries, editingEntryId]
  );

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
    const pending = pendingPromptJumpRef.current;
    if (pending && pending.lessonId === initialLessonId) {
      setSelectedPromptIdx(pending.promptIdx);
      pendingPromptJumpRef.current = null;
    } else if (lessonId !== initialLessonId) {
      setSelectedPromptIdx(0);
    }
    setGrammarIndex(0);
    setActiveIssueIdx(null);
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setAiLoading(false);
  }, [initialLessonId]);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    setActiveReviewId(initialReviewId);
  }, [initialReviewId]);

  const activePrompt = lesson.zaojuPrompts[selectedPromptIdx] ?? lesson.zaojuPrompts[0];
  const activeTargetWord = editingEntry ? editingEntry.targetWord : activePrompt?.word ?? '';

  // Keep revision-safe draft envelope synchronized with active scope and invalidate stale AI feedback on edit.
  useEffect(() => {
    const entryClientId = editingEntry?.clientId ?? (editingEntry?.id !== undefined ? String(editingEntry.id) : null);
    const cur = zaojuDraftRef.current;
    if (
      cur.lessonId !== lesson.id ||
      cur.targetWord !== activeTargetWord ||
      cur.entryClientId !== entryClientId
    ) {
      aiAbortRef.current?.abort();
      aiAbortRef.current = null;
      setAiLoading(false);
      zaojuDraftRef.current = createZaojuDraft(lesson.id, activeTargetWord, {
        entryClientId,
        text: sentenceInput,
      });
      setAiResult((prev) => {
        if (!editingEntry?.aiFeedback) return null;
        return prev;
      });
      return;
    }
    if (cur.text !== sentenceInput) {
      aiAbortRef.current?.abort();
      aiAbortRef.current = null;
      setAiLoading(false);
      const updated = updateZaojuDraftText(cur, sentenceInput);
      zaojuDraftRef.current = updated;
      if (!getActiveAiFeedback(updated)) {
        setAiResult(null);
      }
    }
  }, [lesson.id, activeTargetWord, editingEntry, sentenceInput]);

  const liveIssues: LintIssue[] = useMemo(
    () => lintZaojuSentence(sentenceInput, activeTargetWord),
    [sentenceInput, activeTargetWord]
  );

  const diagnosticSegments = useMemo(
    () => segmentSentenceWithIssues(sentenceInput, liveIssues),
    [sentenceInput, liveIssues]
  );

  const matchedIssueIndices = useMemo(
    () =>
      diagnosticSegments.segments
        .map((seg) => seg.issueIndex)
        .filter((idx): idx is number => idx !== undefined),
    [diagnosticSegments]
  );

  const safeActiveIssueIdx =
    matchedIssueIndices.length === 0
      ? null
      : activeIssueIdx !== null && matchedIssueIndices.includes(activeIssueIdx)
        ? activeIssueIdx
        : matchedIssueIndices[0];
  const selectedIssue =
    safeActiveIssueIdx !== null ? liveIssues[safeActiveIssueIdx] : null;
  const selectedMatchedPos =
    safeActiveIssueIdx !== null ? matchedIssueIndices.indexOf(safeActiveIssueIdx) : -1;

  const activeReview: UnitReviewData = useMemo(
    () => BOOK5_REVIEWS.find((r) => r.id === activeReviewId) ?? BOOK5_REVIEWS[0],
    [activeReviewId]
  );

  const handleCancelEdit = () => {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setEditingEntryId(null);
    setEditingOriginalInput('');
    setSentenceInput('');
    setAiResult(null);
    setZaojuSaveError(null);
    setActiveIssueIdx(null);
  };

  const handleStartEditZaoju = (entry: ZaojuEntry) => {
    if (entry.id === undefined) return;
    const targetLesson = getLessonById(entry.lessonId);
    const matchIdx = targetLesson.zaojuPrompts.findIndex(
      (p) => p.word === entry.targetWord || p.word.includes(entry.targetWord) || entry.targetWord.includes(p.word)
    );
    const resolvedIdx = matchIdx >= 0 ? matchIdx : 0;
    if (targetLesson.id !== lessonId) {
      pendingPromptJumpRef.current = { lessonId: targetLesson.id, promptIdx: resolvedIdx };
      setLessonId(targetLesson.id);
    }
    setSelectedPromptIdx(resolvedIdx);
    setSentenceInput(entry.input);
    const freshFeedback = entry.aiFeedback
      ? { corrected: entry.aiFeedback.corrected, explanation: entry.aiFeedback.explanation }
      : null;
    setAiResult(freshFeedback);
    zaojuDraftRef.current = {
      ...createZaojuDraft(targetLesson.id, entry.targetWord, {
        entryClientId: entry.clientId ?? String(entry.id),
        text: entry.input,
      }),
      aiFeedback: freshFeedback
        ? {
            ...freshFeedback,
            forRevision: 0,
            forText: entry.input,
            forTargetWord: entry.targetWord,
          }
        : null,
    };
    setEditingEntryId(entry.id);
    setEditingOriginalInput(entry.previousInput ?? entry.input);
    setSavedMsg(null);
    setZaojuSaveError(null);
    setActiveIssueIdx(null);
    setZaojuMobilePane('write');
    requestAnimationFrame(() => {
      zaojuTextareaRef.current?.focus();
    });
  };

  const handleSaveZaoju = async () => {
    if (zaojuSaving) return;
    const trimmed = sentenceInput.trim();
    if (!trimmed) return;
    const targetWord = activeTargetWord;
    const lexemeId = resolveLexemeId(targetWord);
    const freshAi = getActiveAiFeedback(zaojuDraftRef.current);

    setZaojuSaving(true);
    setZaojuSaveError(null);
    setSavedMsg(null);
    try {
      if (editingEntryId !== null && editingEntry) {
        const original = editingOriginalInput || editingEntry.input;
        await updateZaojuEntry(editingEntryId, {
          lessonId: editingEntry.lessonId,
          targetWord: editingEntry.targetWord,
          input: trimmed,
          previousInput: trimmed !== original ? original : editingEntry.previousInput,
          lintIssues: liveIssues,
          aiFeedback: freshAi
            ? { corrected: freshAi.corrected, explanation: freshAi.explanation }
            : undefined,
          ...(lexemeId ? { lexemeId } : {}),
        });
        setEditingEntryId(null);
        setEditingOriginalInput('');
        setSentenceInput('');
        setAiResult(null);
        setActiveIssueIdx(null);
        setSavedMsg('Updated saved 造句!');
        onRefreshData();
        return;
      }

      await db.zaojuEntries.add({
        clientId: makeClientId(),
        lessonId: lesson.id,
        targetWord,
        ...(lexemeId ? { lexemeId } : {}),
        input: trimmed,
        lintIssues: liveIssues,
        aiFeedback: freshAi
          ? { corrected: freshAi.corrected, explanation: freshAi.explanation }
          : undefined,
        createdAt: new Date().toISOString(),
      });
      await logStudyActivity(`zaoju-${lesson.id}`, 'output', 20, 3);
      setSavedMsg('Saved to your 造句 notebook & logged Output time!');
      onRefreshData();
    } catch (err) {
      setZaojuSaveError(
        err instanceof Error
          ? `Could not save sentence (${err.message}). Your draft is preserved — please retry.`
          : 'Could not save sentence. Your draft is preserved — please retry.'
      );
    } finally {
      setZaojuSaving(false);
    }
  };

  const handleRecheckZaoju = async (entry: ZaojuEntry) => {
    if (entry.id === undefined) return;
    const updatedIssues = lintZaojuSentence(entry.input, entry.targetWord);
    await updateZaojuEntry(entry.id, { lintIssues: updatedIssues });
    setExpandedRecheckIds((prev) => ({ ...prev, [entry.id!]: true }));
    onRefreshData();
  };

  const handleDeleteZaoju = async (entry: ZaojuEntry) => {
    if (entry.id === undefined) return;
    if (editingEntryId === entry.id) {
      handleCancelEdit();
    }
    await deleteZaojuEntry(entry.id);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoToast({ id: entry.id, targetWord: entry.targetWord });
    undoTimerRef.current = setTimeout(() => {
      setUndoToast(null);
      undoTimerRef.current = null;
    }, 6000);
    onRefreshData();
  };

  const handleUndoDeleteZaoju = async () => {
    if (!undoToast) return;
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const id = undoToast.id;
    setUndoToast(null);
    await restoreZaojuEntry(id);
    onRefreshData();
  };

  const handleTogglePinZaoju = async (entry: ZaojuEntry) => {
    if (entry.id === undefined) return;
    try {
      const outcome: unknown = await toggleZaojuPinToFsrs(entry.id, !entry.pinnedToFsrs);
      if (
        outcome &&
        typeof outcome === 'object' &&
        'ok' in outcome &&
        (outcome as { ok: boolean }).ok === false
      ) {
        const reason = (outcome as { reason?: string }).reason;
        setZaojuSaveError(reason ?? `Could not link “${entry.targetWord}” to an FSRS card.`);
        return;
      }
      setZaojuSaveError(null);
      onRefreshData();
    } catch (err) {
      setZaojuSaveError(err instanceof Error ? err.message : 'Could not update FSRS pin.');
    }
  };

  const handleAskAiCoach = async () => {
    const trimmed = sentenceInput.trim();
    if (!trimmed) return;
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    const requestMeta = {
      lessonId: zaojuDraftRef.current.lessonId,
      targetWord: zaojuDraftRef.current.targetWord,
      entryClientId: zaojuDraftRef.current.entryClientId,
      revision: zaojuDraftRef.current.revision,
      text: zaojuDraftRef.current.text,
    };

    setAiLoading(true);
    setAiError(null);
    try {
      const res = await requestAiZaojuCoach(
        trimmed,
        activeTargetWord,
        {
          endpoint: settings.aiEndpoint ?? '',
          apiKey: settings.aiApiKey ?? '',
          model: settings.aiModel ?? 'gpt-4o-mini',
        },
        { signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      const nextDraft = attachZaojuAiFeedback(zaojuDraftRef.current, requestMeta, res);
      zaojuDraftRef.current = nextDraft;
      if (getActiveAiFeedback(nextDraft)) {
        setAiResult(res);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setAiError(err instanceof Error ? err.message : 'AI request failed.');
    } finally {
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
        setAiLoading(false);
      }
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
    const resolvedIdx = matchIdx >= 0 ? matchIdx : 0;
    pendingPromptJumpRef.current = { lessonId: targetLesson.id, promptIdx: resolvedIdx };
    setLessonId(targetLesson.id);
    setSelectedPromptIdx(resolvedIdx);
    setSentenceInput('');
    setSavedMsg(null);
    setZaojuSaveError(null);
    setAiResult(null);
    setActiveIssueIdx(null);
    setSubTab('zaoju');
    setZaojuMobilePane('write');
    onStateChange?.({ lessonId: targetLesson.id, subTab: 'zaoju' });
  };

  const safeGrammarIndex =
    lesson.grammar.length > 0 ? Math.min(grammarIndex, lesson.grammar.length - 1) : 0;
  const activeGrammar = lesson.grammar[safeGrammarIndex];

  const renderGrammarCard = (g: GrammarPoint) => {
    const step = snowballStep[g.id] ?? 1;
    const slotIdx =
      subSelections[g.id] ?? (g.substitution ? g.substitution.slots.map(() => 0) : []);
    const builtSentence = g.substitution
      ? g.substitution.template.replace(
          /\{(\d+)\}/g,
          (_m, i) => g.substitution!.slots[Number(i)]?.[slotIdx[Number(i)] ?? 0] ?? ''
        )
      : '';
    const patternParts = buildPatternRuby(g.pattern, g.id);

    return (
      <section key={g.id} className="space-y-4">
        {/* Pattern Card (warm-amber border + ruby formula + concise explanation) */}
        <div className="rounded-2xl border border-[var(--amber)]/40 bg-[var(--surface)] p-5 sm:p-6 space-y-3 shadow-[var(--shadow-subtle)]">
          <div className="flex flex-wrap items-end gap-x-1 gap-y-2 leading-tight">
            {patternParts.map((part, idx) =>
              part.isKeyword ? (
                <span key={idx} className="inline-flex flex-col items-center px-0.5">
                  {showGrammarPinyin && part.pinyin && (
                    <span className="text-xs font-mono leading-none mb-1 text-[var(--amber-text)] font-semibold">
                      {part.pinyin}
                    </span>
                  )}
                  <span className="font-hanzi text-2xl sm:text-3xl font-bold leading-snug text-[var(--amber-text)]">
                    {part.text}
                  </span>
                </span>
              ) : (
                <span
                  key={idx}
                  className="text-base sm:text-lg font-medium text-[var(--ink-muted)] pb-0.5"
                >
                  {part.text}
                </span>
              )
            )}
          </div>

          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-[var(--ink)]">{g.title}</h2>
            <p className="text-sm text-[var(--ink)] leading-relaxed">{g.explanation}</p>
          </div>

          <div className="border-l-2 border-[var(--amber)] pl-3 py-0.5 text-xs text-[var(--ink-muted)] leading-relaxed">
            <strong className="text-[var(--amber-text)]">Common pitfall:</strong> {g.l1Pitfall}
          </div>

          {(() => {
            const grammarBridge = getGrammarBridge(g.id);
            if (!grammarBridge) return null;
            return (
              <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2.5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[0.6875rem] font-semibold text-[var(--ink-muted)]">
                    Built on Book {grammarBridge.book} · L{grammarBridge.lesson}
                    {grammarBridge.lessonMeta ? ` 《${grammarBridge.lessonMeta.title}》` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void playMandarinAudio({
                        text: grammarBridge.keySentence,
                        voice: settings.voiceGender,
                      })
                    }
                    className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-lg hover:bg-[var(--surface-muted)] text-xs font-medium text-[var(--accent-text)] transition-colors shrink-0"
                    aria-label={`Listen to ${grammarBridge.keySentence}`}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Listen</span>
                  </button>
                </div>
                <div className="space-y-0.5">
                  <div className="font-hanzi text-sm font-medium text-[var(--ink)]">
                    {grammarBridge.keySentence}
                  </div>
                  <div className="text-xs text-[var(--ink-muted)]">
                    {grammarBridge.keySentenceEn}
                  </div>
                </div>
                <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                  {grammarBridge.bridgeNote}
                </p>
              </div>
            );
          })()}
        </div>

        {/* Centered Examples hairline divider */}
        <div className="flex items-center gap-3 py-0.5" aria-hidden="true">
          <div className="h-px flex-1 bg-[var(--border)]" />
          <span className="px-3 py-1 rounded-full bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink-muted)]">
            {g.examples.length === 1 ? 'Example' : 'Examples'} · 例句
          </span>
          <div className="h-px flex-1 bg-[var(--border)]" />
        </div>

        {/* Clean elevated Example Card (amber highlight in BOTH Hanzi and aligned Pinyin) */}
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] divide-y divide-[var(--border)]/70 shadow-[var(--shadow-subtle)]">
          {g.examples.map((ex, i) => {
            const rubyTokens = alignExampleRuby(ex.zh, ex.pinyin, g.id, g.pattern);
            return (
              <div
                key={i}
                className="p-4 sm:p-5 flex items-center justify-between gap-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-end gap-x-0.5 gap-y-2">
                    {rubyTokens.map((tok, tIdx) =>
                      tok.isPunct ? (
                        <span
                          key={tIdx}
                          className="font-hanzi text-xl sm:text-2xl leading-snug text-[var(--ink-muted)] pb-0.5"
                        >
                          {tok.text}
                        </span>
                      ) : (
                        <span key={tIdx} className="inline-flex flex-col items-center px-0.5">
                          {showGrammarPinyin && (
                            <span
                              className={`text-xs font-mono leading-none mb-1 ${
                                tok.highlight
                                  ? 'text-[var(--amber-text)] font-semibold'
                                  : 'text-[var(--ink-muted)]'
                              }`}
                            >
                              {tok.pinyin || '\u00a0'}
                            </span>
                          )}
                          <span
                            className={`font-hanzi text-xl sm:text-2xl leading-snug ${
                              tok.highlight
                                ? 'text-[var(--amber-text)] font-semibold'
                                : 'text-[var(--ink)]'
                            }`}
                          >
                            {tok.text}
                          </span>
                        </span>
                      )
                    )}
                  </div>
                  <div className="text-sm text-[var(--ink-muted)] mt-2">{ex.en}</div>
                </div>
                <button
                  type="button"
                  onClick={() => playMandarinAudio({ text: ex.zh, voice: settings.voiceGender })}
                  aria-label={`Play ${ex.zh}`}
                  className="w-11 h-11 rounded-full border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)] flex items-center justify-center shrink-0 text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>

        {/* Snowball & Substitution practice tools */}
        {(g.snowball || g.substitution) && (
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-5 space-y-5">
            {g.snowball && g.snowball.length > 0 && (() => {
              const totalSteps = g.snowball!.length;
              const clampedStep = Math.min(Math.max(1, step), totalSteps);
              const advanceSnowball = () =>
                setSnowballStep((prev) => ({
                  ...prev,
                  [g.id]: clampedStep >= totalSteps ? 1 : clampedStep + 1,
                }));
              const currentLine = g.snowball![clampedStep - 1];

              return (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--ink-muted)]">
                      扩展 · Pattern Snowball
                    </span>
                    <div className="flex items-center gap-1" role="group" aria-label="Snowball expansion steps">
                      {g.snowball!.map((_line, idx) => {
                        const targetStep = idx + 1;
                        const active = targetStep === clampedStep;
                        return (
                          <button
                            key={targetStep}
                            type="button"
                            onClick={() =>
                              setSnowballStep((prev) => ({ ...prev, [g.id]: targetStep }))
                            }
                            aria-label={`Show expansion step ${targetStep} of ${totalSteps}`}
                            aria-current={active ? 'step' : undefined}
                            className={`min-w-[44px] min-h-[44px] px-2 rounded-lg text-xs font-mono tabular-nums border transition-colors ${
                              active
                                ? 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                                : 'bg-transparent border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--bg)]'
                            }`}
                          >
                            {targetStep}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {clampedStep > 1 && (
                    <div className="space-y-1">
                      {g.snowball!.slice(0, clampedStep - 1).map((prevLine, i) => (
                        <div
                          key={i}
                          className="px-3.5 py-2 rounded-xl border border-[var(--border)]/60 bg-[var(--bg)]/60 font-hanzi text-sm text-[var(--ink-muted)]"
                        >
                          {prevLine}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-stretch gap-2">
                    <button
                      type="button"
                      onClick={advanceSnowball}
                      aria-label={
                        clampedStep >= totalSteps
                          ? 'Reset snowball to step 1'
                          : `Expand snowball to step ${clampedStep + 1}`
                      }
                      className="flex-1 min-h-[44px] text-left px-4 py-3 rounded-xl bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--accent)] transition-colors flex flex-col gap-0.5"
                    >
                      <span className="font-hanzi text-lg font-medium leading-relaxed text-[var(--ink)]">
                        {currentLine}
                      </span>
                      <span className="text-xs text-[var(--ink-muted)] inline-flex items-center gap-1">
                        <span>
                          Step {formatCount(clampedStep)} of {formatCount(totalSteps)} ·{' '}
                          {clampedStep >= totalSteps ? 'Tap to restart' : 'Tap to expand'}
                        </span>
                        {clampedStep < totalSteps && <ChevronRight className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        playMandarinAudio({ text: currentLine, voice: settings.voiceGender })
                      }
                      aria-label={`Speak ${currentLine}`}
                      className="w-11 min-w-[44px] min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)] flex items-center justify-center shrink-0 text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })()}

            {g.substitution && (
              <div
                className={`space-y-3 ${g.snowball && g.snowball.length > 0 ? 'pt-4 border-t border-[var(--border)]' : ''}`}
              >
                <div className="text-xs font-semibold text-[var(--ink-muted)]">
                  替换练习 · Substitution Picker
                </div>
                <div className="flex items-center justify-between gap-2 p-3.5 rounded-xl bg-[var(--jade-soft)] border border-[var(--jade)]/30">
                  <span className="font-hanzi text-lg font-semibold text-[var(--ink)]">
                    {builtSentence}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      playMandarinAudio({ text: builtSentence, voice: settings.voiceGender })
                    }
                    className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-[var(--jade-fill)] text-white flex items-center justify-center shrink-0"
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
                            className={`px-3 py-2 min-h-[44px] rounded-lg text-xs border transition-colors ${
                              active
                                ? 'bg-[var(--seal-fill)] text-white border-[var(--seal-fill)] font-semibold'
                                : 'bg-[var(--bg)] border-[var(--border)] text-[var(--ink)] hover:border-[var(--seal)]'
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
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="space-y-3.5">
      {/* Sub-navigation + Lesson Selector */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Workshop sections"
            onKeyDown={(e) =>
              handleRovingTabKeyDown(
                e,
                ['grammar', 'zaoju', 'speaking', 'reviews'],
                subTab,
                (id) => {
                  const next = id as WorkshopTab;
                  setSubTab(next);
                  onStateChange?.({
                    subTab: next,
                    lessonId,
                    reviewId: activeReviewId,
                  });
                }
              )
            }
            className="bg-[var(--surface-muted)] p-1 rounded-xl border border-[var(--border)] inline-flex flex-nowrap overflow-x-auto scrollbar-none max-w-full gap-0.5"
          >
            {(
              [
                { id: 'grammar', label: '语法 Grammar & 扩展' },
                { id: 'zaoju', label: '造句 Coach' },
                { id: 'speaking', label: '想一想，说一说' },
                { id: 'reviews', label: '综合练习 Reviews' },
              ] as const
            ).map((tab) => {
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSubTab(tab.id);
                    onStateChange?.({
                      subTab: tab.id,
                      lessonId,
                      reviewId: activeReviewId,
                    });
                  }}
                  className={`min-h-[44px] px-3 rounded-lg text-xs transition-colors border whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border-[var(--border)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border-transparent font-medium'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {subTab !== 'reviews' && (
          <LessonPicker
            compact
            selectedLessonId={lessonId}
            onSelectLesson={(id) => {
              if (editingEntryId !== null) {
                setEditingEntryId(null);
                setEditingOriginalInput('');
              }
              setLessonId(id);
              setSelectedPromptIdx(0);
              setGrammarIndex(0);
              setSavedMsg(null);
              setAiResult(null);
              setActiveIssueIdx(null);
              setShowModels(false);
              onStateChange?.({ lessonId: id, subTab });
            }}
          />
        )}
      </div>

      {/* TAB 1: GRAMMAR & 扩展与替换 */}
      {subTab === 'grammar' && (
        <div className="space-y-5">
          {/* Focus / All Toggle + Step Indicator + Circular ā Pinyin Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div
                className="inline-flex rounded-xl bg-[var(--surface)] border border-[var(--border)] p-1 gap-1"
                role="group"
                aria-label="Grammar study layout"
              >
                <button
                  type="button"
                  onClick={() => setGrammarView('focus')}
                  aria-pressed={grammarView === 'focus'}
                  className={`px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
                    grammarView === 'focus'
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Focus Card
                </button>
                <button
                  type="button"
                  onClick={() => setGrammarView('all')}
                  aria-pressed={grammarView === 'all'}
                  className={`px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-semibold transition-colors ${
                    grammarView === 'all'
                      ? 'bg-[var(--ink)] text-[var(--bg)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  All Cards ({formatCount(lesson.grammar.length)})
                </button>
              </div>

              {grammarView === 'focus' && lesson.grammar.length > 0 && (
                <div className="flex items-center gap-1" aria-label="Grammar pattern steps">
                  {lesson.grammar.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setGrammarIndex(idx)}
                      aria-label={`Pattern ${idx + 1}: ${item.title}`}
                      aria-current={idx === safeGrammarIndex ? 'step' : undefined}
                      className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-muted)]"
                    >
                      <span
                        className={`block h-2.5 w-2.5 rounded-full transition-colors ${
                          idx === safeGrammarIndex
                            ? 'bg-[var(--amber-fill)] ring-2 ring-[var(--amber)]/35'
                            : 'bg-[var(--border)]'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="ml-1 text-xs font-mono text-[var(--ink-muted)] tabular-nums">
                    {formatCount(safeGrammarIndex + 1)} / {formatCount(lesson.grammar.length)}
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGrammarPinyin((v) => !v)}
              aria-pressed={showGrammarPinyin}
              aria-label="Toggle Pinyin on grammar examples"
              title="Toggle Pinyin above Hanzi"
              className={`w-11 h-11 rounded-full inline-flex items-center justify-center font-mono text-base font-bold transition-colors ${
                showGrammarPinyin
                  ? 'bg-[var(--amber-fill)] text-white shadow-[var(--shadow-subtle)]'
                  : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              ā
            </button>
          </div>

          {grammarView === 'focus' && activeGrammar ? (
            <div className="space-y-4">
              <div key={activeGrammar.id} className="card-swap-enter">
                {renderGrammarCard(activeGrammar)}
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={safeGrammarIndex === 0}
                  onClick={() => setGrammarIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (safeGrammarIndex < lesson.grammar.length - 1) {
                      setGrammarIndex(safeGrammarIndex + 1);
                    } else {
                      setSubTab('zaoju');
                      onStateChange?.({ subTab: 'zaoju', lessonId, reviewId: activeReviewId });
                    }
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-5 py-2.5 min-h-[44px] rounded-xl bg-[var(--amber-fill)] text-white text-sm font-semibold hover:opacity-95 shadow-[var(--shadow-subtle)]"
                >
                  <span>
                    {safeGrammarIndex < lesson.grammar.length - 1
                      ? 'Next Pattern'
                      : 'Practice in 造句 Coach'}
                  </span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">{lesson.grammar.map(renderGrammarCard)}</div>
          )}

          {/* Book 5 Measure Word Reference Card */}
          <section
            id="measure-words-reference"
            className="scroll-mt-20 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-3"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold">
                Book 5 Measure Word Quick Reference (量词表 · {formatCount(BOOK5_MEASURE_WORD_REFERENCE.length)} MWs)
              </h2>
              <span className="text-xs text-[var(--ink-muted)]">Units 1–4</span>
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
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
                      <td className="py-2 pr-3 font-hanzi text-lg font-bold text-[var(--seal-text)]">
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
            <div className="md:hidden space-y-2.5">
              {BOOK5_MEASURE_WORD_REFERENCE.map((row) => (
                <div
                  key={row.mw}
                  className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3.5 space-y-1.5"
                >
                  <div className="flex items-baseline gap-2">
                    <span className="font-hanzi text-xl font-bold text-[var(--seal-text)]">
                      {row.mw}
                    </span>
                    <span className="font-mono text-sm text-[var(--ink)]">{row.pinyin}</span>
                  </div>
                  <dl className="space-y-1 text-sm">
                    <dt className="text-xs font-semibold text-[var(--ink-muted)]">Typical Nouns</dt>
                    <dd className="font-medium text-[var(--ink)]">{row.nouns}</dd>
                    <dt className="text-xs font-semibold text-[var(--ink-muted)] pt-1">
                      Slide / Exam Pitfall
                    </dt>
                    <dd className="text-[var(--ink-muted)]">{row.pitfall}</dd>
                  </dl>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: 造句 WRITING COACH */}
      {subTab === 'zaoju' && (
        <>
        <div
          role="tablist"
          aria-label="Zaoju workspace panes"
          className="lg:hidden grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)]"
        >
          {(
            [
              { id: 'write', label: 'Write 造句' },
              { id: 'notebook', label: `Saved Notebook (${formatCount(activeZaojuEntries.length)})` },
            ] as const
          ).map((pane) => {
            const active = zaojuMobilePane === pane.id;
            return (
              <button
                key={pane.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setZaojuMobilePane(pane.id)}
                className={`min-h-[44px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {pane.label}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div
            className={`${zaojuMobilePane === "write" ? "" : "hidden lg:block"} lg:col-span-7 space-y-4`}
          >
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-5 sm:p-6 space-y-4">
              <div>
                <div className="text-xs font-semibold text-[var(--ink-muted)]">
                  Target Word (L{lesson.number} · {lesson.title})
                </div>
                <div className="flex flex-nowrap sm:flex-wrap overflow-x-auto scrollbar-none gap-1.5 pb-1 mt-2">
                  {lesson.zaojuPrompts.map((pr, idx) => (
                    <button
                      key={pr.word}
                      type="button"
                      onClick={() => {
                        if (editingEntryId !== null) {
                          setEditingEntryId(null);
                          setEditingOriginalInput('');
                        }
                        setSelectedPromptIdx(idx);
                        setSavedMsg(null);
                        setAiResult(null);
                        setActiveIssueIdx(null);
                        setShowModels(false);
                      }}
                      className={`px-3 py-2 min-h-[44px] shrink-0 whitespace-nowrap rounded-xl text-xs font-semibold border transition-colors ${
                        idx === selectedPromptIdx
                          ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal-text)]'
                          : 'bg-[var(--bg)] border-[var(--border)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                      }`}
                    >
                      {pr.word} ({pr.pinyin})
                    </button>
                  ))}
                </div>
              </div>

              {activePrompt && (
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3.5 text-xs space-y-1">
                  <div className="font-semibold text-sm text-[var(--ink)]">
                    {activePrompt.word}{' '}
                    <span className="font-mono text-[var(--seal-text)]">{activePrompt.pinyin}</span>:{' '}
                    {activePrompt.gloss}
                  </div>
                  <div className="text-[var(--ink-muted)]">Tip: {activePrompt.hint}</div>
                </div>
              )}

              <div className="space-y-2.5">
                {editingEntryId !== null && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--amber)]/40 bg-[var(--amber-soft)] px-3.5 py-2 text-xs">
                    <span className="font-semibold text-[var(--amber-text)]">
                      Editing saved 造句
                    </span>
                    <button
                      type="button"
                      onClick={handleCancelEdit}
                      className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-lg border border-[var(--amber)]/40 bg-[var(--surface)] text-[var(--ink)] font-semibold hover:bg-[var(--surface-muted)] transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                  </div>
                )}
                <label
                  htmlFor="workshop-zaoju-input"
                  className="block text-xs font-semibold text-[var(--ink-muted)]"
                >
                  Write your sentence
                </label>
                <textarea
                  ref={zaojuTextareaRef}
                  id="workshop-zaoju-input"
                  lang="zh-CN"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  rows={3}
                  value={sentenceInput}
                  onChange={(e) => {
                    setSentenceInput(e.target.value);
                    setSavedMsg(null);
                  }}
                  placeholder={`Write a Chinese sentence using “${activeTargetWord}”...`}
                  className="w-full font-hanzi text-lg leading-relaxed bg-transparent border-0 border-b border-[var(--border)] focus:border-[var(--accent)] focus:outline-none rounded-none px-0 py-2 resize-y text-[var(--ink)] placeholder:text-[var(--ink-muted)]"
                />

                {/* Inline underline diagnostics strip */}
                {sentenceInput.trim() && (
                  <div className="space-y-2.5 pt-1">
                    {liveIssues.length === 0 ? (
                      <div className="flex items-center gap-2 text-xs text-[var(--jade-text)] font-medium rounded-xl border border-[var(--jade)]/30 bg-[var(--jade-soft)] px-3.5 py-2.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>No measure-word, word-order, or homophone traps detected.</span>
                      </div>
                    ) : (
                      <>
                        {diagnosticSegments.segments.some((seg) => seg.issueIndex !== undefined) && (
                          <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2.5 font-hanzi text-lg leading-relaxed text-[var(--ink)]">
                            {diagnosticSegments.segments.map((seg, sIdx) => {
                              if (seg.issueIndex === undefined) {
                                return <span key={sIdx}>{seg.text}</span>;
                              }
                              const issue = liveIssues[seg.issueIndex];
                              const isError = issue.severity === 'error';
                              const isActive = safeActiveIssueIdx === seg.issueIndex;
                              return (
                                <button
                                  key={`${sIdx}-${seg.issueIndex}`}
                                  type="button"
                                  onMouseEnter={() => setActiveIssueIdx(seg.issueIndex!)}
                                  onFocus={() => setActiveIssueIdx(seg.issueIndex!)}
                                  onClick={() => setActiveIssueIdx(seg.issueIndex!)}
                                  className={`inline font-hanzi text-lg leading-relaxed underline decoration-dotted decoration-2 underline-offset-4 rounded px-0.5 transition-colors ${
                                    isError
                                      ? `decoration-[var(--seal)] ${isActive ? 'bg-[var(--seal-soft)] text-[var(--seal-text)]' : ''}`
                                      : `decoration-[var(--amber)] ${isActive ? 'bg-[var(--amber-soft)] text-[var(--amber-text)]' : ''}`
                                  }`}
                                >
                                  {seg.text}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {selectedIssue && (
                          <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-xs space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 font-semibold text-[var(--ink)] min-w-0">
                                {selectedIssue.severity === 'error' ? (
                                  <AlertCircle className="w-3.5 h-3.5 text-[var(--seal-text)] shrink-0" />
                                ) : (
                                  <AlertTriangle className="w-3.5 h-3.5 text-[var(--amber-text)] shrink-0" />
                                )}
                                <span className="truncate">Flagged: “{selectedIssue.span}”</span>
                              </div>
                              {matchedIssueIndices.length > 1 && selectedMatchedPos >= 0 && (
                                <span className="font-mono text-xs tabular-nums text-[var(--ink-muted)] shrink-0">
                                  {formatCount(selectedMatchedPos + 1)} / {formatCount(matchedIssueIndices.length)}
                                </span>
                              )}
                            </div>
                            <div className="text-[var(--ink)]">{selectedIssue.message}</div>
                            <div className="font-medium text-[var(--jade-text)]">
                              Fix: {selectedIssue.suggestion}
                            </div>
                          </div>
                        )}

                        {diagnosticSegments.unmatchedIssues.length > 0 && (
                          <div className="space-y-1.5">
                            {diagnosticSegments.unmatchedIssues.map(({ issue, issueIndex }) => (
                              <div
                                key={`${issue.ruleId}-unmatched-${issueIndex}`}
                                className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-xs space-y-0.5"
                              >
                                <div className="flex items-center gap-1.5 font-medium text-[var(--ink-muted)]">
                                  {issue.severity === 'error' ? (
                                    <AlertCircle className="w-3.5 h-3.5 text-[var(--seal-text)] shrink-0" />
                                  ) : (
                                    <AlertTriangle className="w-3.5 h-3.5 text-[var(--amber-text)] shrink-0" />
                                  )}
                                  <span>{issue.message}</span>
                                </div>
                                <div className="text-[var(--jade-text)] font-medium pl-5">
                                  Fix: {issue.suggestion}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* Quick sample error tester for instant learning */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSentenceInput('这个衣服紧的，我热机了');
                      setActiveIssueIdx(0);
                    }}
                    className="min-h-[44px] inline-flex items-center text-xs text-[var(--ink-muted)] hover:text-[var(--seal-text)] underline underline-offset-2"
                  >
                    Try sample error: “这个衣服紧的，我热机了”
                  </button>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowModels((v) => !v)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink)] transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {showModels ? 'Hide Models' : 'Model Sentences'}
                    </button>

                    {settings.aiEndpoint && settings.aiApiKey && (
                      <button
                        type="button"
                        disabled={aiLoading || !sentenceInput.trim()}
                        onClick={handleAskAiCoach}
                        className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--amber-soft)] text-[var(--amber-text)] text-xs font-semibold disabled:opacity-50"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        {aiLoading ? 'Checking...' : 'AI Coach'}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!sentenceInput.trim() || zaojuSaving}
                      onClick={handleSaveZaoju}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 min-h-[44px] rounded-xl bg-[var(--seal-fill)] text-white text-xs font-semibold disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {zaojuSaving ? 'Saving…' : editingEntryId !== null ? 'Save Changes' : 'Save 造句'}
                    </button>
                  </div>
                </div>
              </div>

              {aiError && <p className="text-xs text-[var(--seal-text)]">{aiError}</p>}

              {aiResult && (
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--jade)]/35 p-3.5 space-y-1.5 text-xs panel-reveal">
                  <div className="font-semibold text-[var(--jade-text)]">AI Coach Correction:</div>
                  <div className="font-hanzi text-base font-semibold text-[var(--ink)]">
                    ⇒ {aiResult.corrected}
                  </div>
                  <div className="text-[var(--ink-muted)] leading-relaxed">{aiResult.explanation}</div>
                </div>
              )}

              {showModels && activePrompt && (
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3.5 space-y-1.5 text-xs panel-reveal">
                  <div className="font-semibold text-[var(--ink-muted)]">Model Reference Sentences:</div>
                  {activePrompt.models.map((m, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => playMandarinAudio({ text: m, voice: settings.voiceGender })}
                      className="w-full min-h-[44px] text-left flex items-center justify-between py-1 hover:text-[var(--seal-text)] transition-colors"
                    >
                      <span className="font-hanzi font-medium text-sm">{m}</span>
                      <Volume2 className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0" />
                    </button>
                  ))}
                </div>
              )}

              {zaojuSaveError && (
                <p role="alert" className="text-xs font-medium text-[var(--seal-text)]">
                  {zaojuSaveError}
                </p>
              )}
              {savedMsg && <p className="text-xs text-[var(--jade-text)] font-medium">{savedMsg}</p>}
            </div>
          </div>

          {/* Right: Saved 造句 Notebook */}
          <div
            className={`${zaojuMobilePane === "notebook" ? "" : "hidden lg:block"} lg:col-span-5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-5 space-y-3`}
          >
            <h3 className="text-sm font-semibold">
              Saved 造句 Notebook ({formatCount(activeZaojuEntries.length)})
            </h3>

            {undoToast && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--ink)] text-[var(--bg)] px-3.5 py-2 text-xs shadow-[var(--shadow-popover)] toast-enter"
              >
                <span className="truncate">
                  Deleted 造句 for “{undoToast.targetWord}”.
                </span>
                <button
                  type="button"
                  onClick={handleUndoDeleteZaoju}
                  className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-lg bg-[var(--surface)] text-[var(--ink)] font-semibold shrink-0 hover:opacity-90 transition-opacity"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  Undo
                </button>
              </div>
            )}

            {activeZaojuEntries.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)]">
                Your saved sentences and linter corrections appear here.
              </p>
            ) : (
              <>
                <div className="space-y-2.5 max-h-[560px] overflow-y-auto overscroll-contain pr-1">
                  {(showAllZaoju ? activeZaojuEntries : activeZaojuEntries.slice(0, 20)).map((entry) => {
                    const isExpanded = entry.id !== undefined && Boolean(expandedRecheckIds[entry.id]);
                    const isEditing = entry.id !== undefined && editingEntryId === entry.id;
                    const hasRevision = Boolean(entry.previousInput && entry.previousInput !== entry.input);
                    return (
                      <div
                        key={entry.id ?? entry.clientId ?? `${entry.createdAt}-${entry.targetWord}`}
                        className={`rounded-xl bg-[var(--bg)] border p-3 space-y-2 text-xs transition-colors ${
                          isEditing
                            ? 'border-[var(--amber)] bg-[var(--amber-soft)]/40'
                            : entry.pinnedToFsrs
                              ? 'border-[var(--jade)]/60'
                              : 'border-[var(--border)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[var(--ink-muted)]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-[var(--seal-text)] truncate">
                              {entry.targetWord}
                            </span>
                            {entry.pinnedToFsrs && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[var(--jade-soft)] text-[var(--jade-text)] text-[0.6875rem] font-semibold shrink-0">
                                <Bookmark className="w-3 h-3" aria-hidden="true" />
                                FSRS
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 tabular-nums">
                            {new Date(entry.updatedAt ?? entry.createdAt).toLocaleDateString()}
                          </span>
                        </div>

                        {hasRevision && (
                          <div className="text-[0.6875rem] text-[var(--ink-muted)] leading-snug rounded-lg bg-[var(--surface-muted)]/70 px-2.5 py-1.5">
                            <span className="font-semibold">Original → Revised:</span>{' '}
                            <span className="font-hanzi line-through opacity-70">
                              {entry.previousInput}
                            </span>
                          </div>
                        )}

                        <div className="font-hanzi text-sm font-medium text-[var(--ink)] leading-relaxed">
                          {entry.input}
                        </div>

                        {entry.aiFeedback && (
                          <div className="text-[var(--jade-text)]">⇒ {entry.aiFeedback.corrected}</div>
                        )}

                        {!isExpanded && entry.lintIssues.length > 0 && (
                          <div className="text-[var(--amber-text)]">
                            {formatCount(entry.lintIssues.length)} linter{' '}
                            {entry.lintIssues.length === 1 ? 'note' : 'notes'}
                          </div>
                        )}

                        {isExpanded && (
                          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 space-y-1.5 panel-reveal">
                            {entry.lintIssues.length === 0 ? (
                              <div className="flex items-center gap-1.5 text-[var(--jade-text)] font-medium">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Clean — 0 issues</span>
                              </div>
                            ) : (
                              entry.lintIssues.map((issue, idx) => (
                                <div key={`${issue.ruleId}-${idx}`} className="space-y-0.5">
                                  <div
                                    className={`flex items-start gap-1.5 font-medium ${
                                      issue.severity === 'error'
                                        ? 'text-[var(--seal-text)]'
                                        : 'text-[var(--amber-text)]'
                                    }`}
                                  >
                                    {issue.severity === 'error' ? (
                                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                    ) : (
                                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                    )}
                                    <span>{issue.message}</span>
                                  </div>
                                  <div className="text-[var(--jade-text)] pl-5">
                                    Fix: {issue.suggestion}
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-[var(--border)]/60">
                          <button
                            type="button"
                            onClick={() =>
                              playMandarinAudio({ text: entry.input, voice: settings.voiceGender })
                            }
                            aria-label={`Play audio for ${entry.input}`}
                            className="inline-flex items-center gap-1 min-h-[44px] min-w-[44px] px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>Listen</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStartEditZaoju(entry)}
                            aria-label={`Edit saved 造句 for ${entry.targetWord}`}
                            className="inline-flex items-center gap-1 min-h-[44px] min-w-[44px] px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRecheckZaoju(entry)}
                            aria-label={`Re-check saved 造句 for ${entry.targetWord}`}
                            className="inline-flex items-center gap-1 min-h-[44px] min-w-[44px] px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Re-check</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTogglePinZaoju(entry)}
                            aria-pressed={Boolean(entry.pinnedToFsrs)}
                            aria-label={
                              entry.pinnedToFsrs
                                ? `Unpin 造句 for ${entry.targetWord} from FSRS`
                                : `Use 造句 for ${entry.targetWord} in FSRS`
                            }
                            className={`inline-flex items-center gap-1 min-h-[44px] min-w-[44px] px-2.5 rounded-lg border transition-colors ${
                              entry.pinnedToFsrs
                                ? 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)] font-semibold'
                                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--jade-text)] hover:bg-[var(--surface-muted)]'
                            }`}
                          >
                            <Bookmark className="w-3.5 h-3.5" />
                            <span>{entry.pinnedToFsrs ? 'Pinned to FSRS' : 'Use in FSRS'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteZaoju(entry)}
                            aria-label={`Delete saved 造句 for ${entry.targetWord}`}
                            className="inline-flex items-center gap-1 min-h-[44px] min-w-[44px] px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--seal-text)] hover:border-[var(--seal)] hover:bg-[var(--seal-soft)] transition-colors ml-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span className="sr-only sm:not-sr-only">Delete</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {activeZaojuEntries.length > 20 && (
                  <button
                    type="button"
                    onClick={() => setShowAllZaoju((v) => !v)}
                    aria-expanded={showAllZaoju}
                    className="w-full min-h-11 inline-flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] transition-colors"
                  >
                    {showAllZaoju
                      ? 'Show recent 20'
                      : `Show all (${formatCount(activeZaojuEntries.length)})`}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
        </>
      )}

      {/* TAB 3: 想一想，说一说 SPEAKING PROMPTS */}
      {subTab === 'speaking' && (
        <SpeakingWorkshop
          lesson={lesson}
          settings={settings}
          onRefreshData={onRefreshData}
        />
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
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--seal-soft)] text-[var(--seal-text)] text-xs font-semibold hover:bg-[var(--seal-fill)] hover:text-white transition-colors"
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
                        <span className="font-mono font-bold text-sm text-[var(--seal-text)]">
                          {item.pinyin}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            playMandarinAudio({ text: item.answer, voice: settings.voiceGender })
                          }
                          className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-muted)] text-[var(--ink-muted)]"
                          aria-label={`Hear ${item.pinyin}`}
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="text-[var(--ink-muted)]">{item.gloss}</div>
                      <input
                        id={`workshop-dict-${item.id}`}
                        type="text"
                        aria-label={`Hanzi for ${item.pinyin} (${item.gloss})`}
                        lang="zh-CN"
                        inputMode="text"
                        enterKeyHint="done"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        autoComplete="off"
                        value={dictInputs[item.id] ?? ''}
                        onChange={(e) =>
                          setDictInputs((p) => ({ ...p, [item.id]: e.target.value }))
                        }
                        placeholder="输入汉字..."
                        className="w-full px-2.5 py-1.5 min-h-[44px] rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm"
                      />
                      <div className="flex items-center justify-between">
                        {val ? (
                          <span
                            className={`font-semibold ${
                              isCorrect ? 'text-[var(--jade-text)]' : 'text-[var(--amber-text)]'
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
                          className="min-h-[44px] inline-flex items-center px-1 text-[0.6875rem] text-[var(--ink-muted)] underline"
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
                          aria-label={`Play pronunciation prompt ${idx + 1}`}
                          className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-muted)] text-[var(--ink-muted)] shrink-0"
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
                              className={`min-h-[44px] px-2.5 py-1.5 rounded-lg border text-xs font-mono ${
                                picked
                                  ? isRight
                                    ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade-text)] font-bold'
                                    : chosen
                                      ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal-text)]'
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
                        <div className={`text-xs ${ok ? 'text-[var(--jade-text)]' : 'text-[var(--seal-text)]'}`}>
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
                        <span className="font-hanzi text-xl font-bold">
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
                            className="inline-flex items-center gap-1 text-xs font-mono text-[var(--jade-text)]"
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
                                  ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade-text)] font-bold'
                                  : 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal-text)]'
                                : 'border-[var(--border)] bg-[var(--surface)]'
                            }`}
                          >
                            {rad}
                          </button>
                        ))}
                      </div>
                      {picked && !correct && (
                        <div className="text-[0.6875rem] text-[var(--seal-text)]">
                          {isExtract
                            ? `Look at the semantic radical inside “${item.base}”!`
                            : 'Try another semantic radical!'}
                        </div>
                      )}
                      {correct && (
                        <div className="text-[0.6875rem] text-[var(--jade-text)]">{item.gloss}</div>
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
                            <span className={ok ? 'text-[var(--jade-text)]' : 'text-[var(--seal-text)]'}>
                              {chosen ?? '___'}
                            </span>
                          </div>
                          <select
                            aria-label={`Match for ${item.left}`}
                            value={chosen ?? ''}
                            onChange={(e) =>
                              setCollocSelections((p) => ({ ...p, [item.id]: e.target.value }))
                            }
                            className="w-full px-2 py-1.5 min-h-[44px] rounded-lg border border-[var(--border)] bg-[var(--surface)]"
                          >
                            <option value="">Select…</option>
                            {rights.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                          {chosen && (
                            <div className={ok ? 'text-[var(--jade-text)] font-medium' : 'text-[var(--seal-text)]'}>
                              {ok ? `${item.result} (${item.gloss})` : 'Mismatch, try another'}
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
                            <span className="text-[var(--seal-text)] font-semibold">【{wc}】→</span>
                            <input
                              type="text"
                              lang="zh-CN"
                              inputMode="text"
                              enterKeyHint="done"
                              autoCorrect="off"
                              autoCapitalize="off"
                              spellCheck={false}
                              autoComplete="off"
                              maxLength={2}
                              value={cur[wIdx] ?? ''}
                              onChange={(e) => {
                                const next = [...cur];
                                next[wIdx] = e.target.value;
                                setTypoInputs((p) => ({ ...p, [item.id]: next }));
                              }}
                              placeholder="改"
                              className="w-12 text-center px-2 py-1 min-h-[44px] min-w-[48px] rounded-lg border border-[var(--border)] bg-[var(--surface)] font-hanzi text-base"
                            />
                          </label>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            setTypoHints((p) => ({ ...p, [item.id]: !p[item.id] }))
                          }
                          className="ml-auto min-h-[44px] inline-flex items-center px-1 text-[0.6875rem] text-[var(--ink-muted)] underline"
                        >
                          {showHint ? 'Hide Hint & Answer' : 'Hint & Answer'}
                        </button>
                      </div>
                      {allFilled && (
                        <div className={`text-xs font-medium ${allRight ? 'text-[var(--jade-text)]' : 'text-[var(--seal-text)]'}`}>
                          {allRight
                            ? `✓ 全部改对! ${item.hint}`
                            : 'Check one or more replacements above.'}
                        </div>
                      )}
                      {showHint && (
                        <div className="text-xs text-[var(--ink-muted)] bg-[var(--surface)] px-3 py-2 rounded-lg border border-[var(--border)]">
                          <strong className="text-[var(--jade-text)]">
                            Answer: {item.rightChars.join(' / ')}
                          </strong>
                          {': '}
                          {item.hint}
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
                            className="mx-1.5 px-2 py-1 min-h-[44px] rounded-lg border border-[var(--border)] bg-[var(--surface)] font-semibold"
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
                              ok ? 'text-[var(--jade-text)]' : 'text-[var(--seal-text)]'
                            }`}
                          >
                            <span>
                              {ok
                                ? `✓ ${item.explanation}`
                                : `Expected “${item.answer}”: ${item.explanation}`}
                            </span>
                            {!ok && resolvable && (
                              <button
                                type="button"
                                onClick={() => handleSendTrapToFsrs(item.answer)}
                                className="px-2 py-0.5 rounded bg-[var(--seal-soft)] text-[var(--seal-text)] font-semibold shrink-0"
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
                                    ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade-text)] font-semibold'
                                    : chosen
                                      ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal-text)]'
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
                        <div className={`text-xs ${ok ? 'text-[var(--jade-text)]' : 'text-[var(--seal-text)]'}`}>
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
                          className="inline-flex items-center gap-1 text-xs text-[var(--ink-muted)] hover:text-[var(--seal-text)]"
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
                              className="px-2.5 py-1 rounded-lg bg-[var(--seal-soft)] text-[var(--seal-text)] font-medium text-xs"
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
                              className={`min-h-[44px] px-3 py-1.5 rounded-xl border text-xs font-medium ${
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
                            isSolved ? 'text-[var(--jade-text)]' : 'text-[var(--seal-text)]'
                          }`}
                        >
                          <span>
                            {isSolved
                              ? `✓ ${item.correctSentence}`
                              : `Not quite yet, expected: ${item.correctSentence}`}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              playMandarinAudio({
                                text: item.correctSentence,
                                voice: settings.voiceGender,
                              })
                            }
                            aria-label={`Play sentence: ${item.correctSentence}`}
                            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center shrink-0 rounded-lg bg-[var(--surface)] border border-[var(--border)]"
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
                          <span className="line-through text-[var(--seal-text)] font-medium">
                            {item.wrongSentence}
                          </span>
                        </div>
                        {item.trapWord && (
                          <span className="px-2 py-0.5 rounded bg-[var(--amber-soft)] text-[var(--amber-text)] text-[0.6875rem] font-semibold">
                            Trap: {item.trapWord}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          id={`workshop-correction-${item.id}`}
                          type="text"
                          aria-label={`Corrected sentence ${idx + 1}`}
                          lang="zh-CN"
                          inputMode="text"
                          enterKeyHint="done"
                          autoCorrect="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          autoComplete="off"
                          value={val}
                          onChange={(e) =>
                            setCorrectionInputs((p) => ({ ...p, [item.id]: e.target.value }))
                          }
                          placeholder="Type the corrected sentence..."
                          className="flex-1 px-3 py-1.5 min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setCorrectionRevealed((p) => ({ ...p, [item.id]: !p[item.id] }))
                          }
                          className="min-h-[44px] px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold shrink-0"
                        >
                          {revealed ? 'Hide Model' : 'Compare Model'}
                        </button>
                      </div>
                      {val.trim() && (
                        <div className="text-xs">
                          {lintCheck.length === 0 ? (
                            <span className="text-[var(--jade-text)]">✓ Linter sees no structural traps in your fix.</span>
                          ) : (
                            <span className="text-[var(--amber-text)]">
                              Linter tip: {lintCheck[0].message}
                            </span>
                          )}
                        </div>
                      )}
                      {revealed && (
                        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2 font-semibold text-[var(--jade-text)]">
                            <span>Model: {item.modelCorrection}</span>
                            <button
                              type="button"
                              onClick={() =>
                                playMandarinAudio({
                                  text: item.modelCorrection,
                                  voice: settings.voiceGender,
                                })
                              }
                              aria-label={`Play model correction ${idx + 1}`}
                              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-muted)] text-[var(--jade-text)] shrink-0"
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
                      <div className="text-xs text-[var(--amber-text)] font-medium">{item.cue}</div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          id={`workshop-rewrite-${item.id}`}
                          type="text"
                          aria-label={`Rewritten sentence ${idx + 1}`}
                          lang="zh-CN"
                          inputMode="text"
                          enterKeyHint="done"
                          autoCorrect="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          autoComplete="off"
                          value={val}
                          onChange={(e) => {
                            setRewriteInputs((p) => ({ ...p, [item.id]: e.target.value }));
                            setRewriteConfirmed((p) => ({ ...p, [item.id]: false }));
                          }}
                          placeholder="Write your transformation..."
                          className="flex-1 px-3 py-1.5 min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setRewriteRevealed((p) => ({ ...p, [item.id]: !p[item.id] }))
                          }
                          className="min-h-[44px] px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold shrink-0"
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
                              <span className="px-2 py-0.5 rounded-full bg-[var(--jade-soft)] text-[var(--jade-text)] font-semibold">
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
                              <label
                                key={criterion}
                                className="min-h-[44px] flex items-center gap-2.5 py-1.5 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  className="w-4 h-4 shrink-0"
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
                            className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[var(--jade-fill)] text-white font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Confirm my rewrite
                          </button>
                        </div>
                      )}
                      {revealed && (
                        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between font-semibold text-[var(--jade-text)]">
                            <span>Model: {item.modelAnswer}</span>
                            <button
                              type="button"
                              onClick={() =>
                                playMandarinAudio({
                                  text: item.modelAnswer,
                                  voice: settings.voiceGender,
                                })
                              }
                              aria-label={`Play model rewrite ${idx + 1}`}
                              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-muted)] text-[var(--jade-text)] shrink-0"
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
                                    ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade-text)]'
                                    : picked === val
                                      ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal-text)]'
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
                        <div className={`text-xs ${isRight ? 'text-[var(--jade-text)]' : 'text-[var(--seal-text)]'}`}>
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--seal-soft)] text-[var(--seal-text)] text-xs font-semibold"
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
                                    ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade-text)]'
                                    : picked === val
                                      ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal-text)]'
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
                        <div className={`text-xs ${isRight ? 'text-[var(--jade-text)]' : 'text-[var(--seal-text)]'}`}>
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
                      className={`mx-1 px-2 py-2 min-h-[44px] rounded-lg border font-semibold text-xs ${
                        picked
                          ? ok
                            ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade-text)]'
                            : 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal-text)]'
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
                    <div key={b.id} className={ok ? 'text-[var(--jade-text)]' : 'text-[var(--seal-text)]'}>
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
                    <div className="font-semibold text-sm text-[var(--seal-text)]">{zw.word}</div>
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
