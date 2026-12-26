import {
  AlertCircle,
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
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
import { LessonPicker } from '../components/LessonPicker.tsx';
import { SpeakingWorkshop } from '../components/SpeakingWorkshop.tsx';
import {
  Button,
  ChapterHeading,
  DisclosureRow,
  EmptyState,
  IconButton,
  InlineNotice,
  PageHeader,
  SectionHeader,
  SegmentedControl,
  StatusLine,
  StudySurface,
} from '../components/ui/index.ts';
import { BOOK5_MEASURE_WORD_REFERENCE, BOOK5_REVIEWS } from '../data/book5Reviews.ts';
import { getLessonById, LEXEME_MAP, resolveLexemeId } from '../data/curriculum.ts';
import { pinyinSyllables } from '../data/quizBank.ts';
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

const WORKSHOP_TABS: readonly { id: WorkshopTab; label: string }[] = [
  { id: 'grammar', label: 'Grammar' },
  { id: 'zaoju', label: '造句' },
  { id: 'speaking', label: 'Speaking' },
  { id: 'reviews', label: 'Unit review' },
];

type ReviewGroupKey =
  | 'pinyinDictation'
  | 'pronunciationMcqs'
  | 'componentDrills'
  | 'collocationGroups'
  | 'typoFixes'
  | 'clozeBanks'
  | 'wordOrderMcqs'
  | 'scrambles'
  | 'sentenceCorrections'
  | 'rewrites'
  | 'trueFalseItems'
  | 'shortPassage'
  | 'clozePassage'
  | 'zaojuWords';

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
  const [measureWordsOpen, setMeasureWordsOpen] = useState(false);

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
  const [zaojuMobilePane, setZaojuMobilePane] = useState<'write' | 'notebook'>('write');
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const zaojuTextareaRef = useRef<HTMLTextAreaElement>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const pendingPromptJumpRef = useRef<{ lessonId: string; promptIdx: number } | null>(null);
  const zaojuDraftRef = useRef<ZaojuDraftState>(
    createZaojuDraft(initialLessonId, getLessonById(initialLessonId).zaojuPrompts[0]?.word ?? '')
  );

  // Review exercise focus / expand-all state
  const [activeReviewGroup, setActiveReviewGroup] = useState<ReviewGroupKey | null>(null);
  const [expandAllReviewGroups, setExpandAllReviewGroups] = useState(false);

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
    return () => {
      if (undoTimerRef.current) {
        clearTimeout(undoTimerRef.current);
        undoTimerRef.current = null;
      }
      aiAbortRef.current?.abort();
      aiAbortRef.current = null;
    };
  }, []);

  // Auto-open measure-word reference when deep-linked by hash.
  useEffect(() => {
    const checkHash = () => {
      if (window.location.hash === '#measure-words-reference') {
        setMeasureWordsOpen(true);
        requestAnimationFrame(() => {
          document.getElementById('measure-words-reference')?.scrollIntoView({ behavior: 'smooth' });
        });
      }
    };
    checkHash();
    window.addEventListener('hashchange', checkHash);
    return () => window.removeEventListener('hashchange', checkHash);
  }, [subTab]);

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
    const entryClientId =
      editingEntry?.clientId ??
      (editingEntry?.id !== undefined ? String(editingEntry.id) : null);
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

  const errorIssuesCount = useMemo(
    () => liveIssues.filter((i) => i.severity === 'error').length,
    [liveIssues]
  );
  const tipIssuesCount = liveIssues.length - errorIssuesCount;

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
  const selectedIssue = safeActiveIssueIdx !== null ? liveIssues[safeActiveIssueIdx] : null;
  const selectedMatchedPos =
    safeActiveIssueIdx !== null ? matchedIssueIndices.indexOf(safeActiveIssueIdx) : -1;

  const activeReview: UnitReviewData = useMemo(
    () => BOOK5_REVIEWS.find((r) => r.id === activeReviewId) ?? BOOK5_REVIEWS[0],
    [activeReviewId]
  );

  const reviewGroups = useMemo(() => {
    const groups: Array<{ key: ReviewGroupKey; label: string; count: number }> = [];
    if (activeReview.pinyinDictation?.length) {
      groups.push({ key: 'pinyinDictation', label: 'Pinyin dictation', count: activeReview.pinyinDictation.length });
    }
    if (activeReview.pronunciationMcqs?.length) {
      groups.push({ key: 'pronunciationMcqs', label: 'Pronunciation', count: activeReview.pronunciationMcqs.length });
    }
    if (activeReview.componentDrills?.length) {
      groups.push({ key: 'componentDrills', label: 'Components', count: activeReview.componentDrills.length });
    }
    if (activeReview.collocationGroups?.length) {
      groups.push({
        key: 'collocationGroups',
        label: 'Collocations',
        count: activeReview.collocationGroups.reduce((acc, g) => acc + g.length, 0),
      });
    }
    if (activeReview.typoFixes?.length) {
      groups.push({ key: 'typoFixes', label: 'Typo fixes', count: activeReview.typoFixes.length });
    }
    if (activeReview.clozeBanks?.length) {
      groups.push({
        key: 'clozeBanks',
        label: 'Cloze & MWs',
        count: activeReview.clozeBanks.reduce((acc, g) => acc + g.items.length, 0),
      });
    }
    if (activeReview.wordOrderMcqs?.length) {
      groups.push({ key: 'wordOrderMcqs', label: 'Word order', count: activeReview.wordOrderMcqs.length });
    }
    if (activeReview.scrambles?.length) {
      groups.push({ key: 'scrambles', label: 'Scrambles', count: activeReview.scrambles.length });
    }
    if (activeReview.sentenceCorrections?.length) {
      groups.push({ key: 'sentenceCorrections', label: 'Corrections', count: activeReview.sentenceCorrections.length });
    }
    if (activeReview.rewrites?.length) {
      groups.push({ key: 'rewrites', label: 'Rewrites', count: activeReview.rewrites.length });
    }
    if (activeReview.trueFalseItems?.length) {
      groups.push({ key: 'trueFalseItems', label: 'True / False', count: activeReview.trueFalseItems.length });
    }
    if (activeReview.shortPassage) {
      groups.push({ key: 'shortPassage', label: 'Reading passage', count: activeReview.shortPassage.questions.length });
    }
    if (activeReview.clozePassage) {
      groups.push({
        key: 'clozePassage',
        label: 'Dialogue cloze',
        count: activeReview.clozePassage.segments.filter((s) => Boolean(s.blank)).length,
      });
    }
    if (activeReview.zaojuWords?.length) {
      groups.push({ key: 'zaojuWords', label: '造句 practice', count: activeReview.zaojuWords.length });
    }
    return groups;
  }, [activeReview]);

  useEffect(() => {
    setActiveReviewGroup((prev) =>
      prev && reviewGroups.some((g) => g.key === prev) ? prev : reviewGroups[0]?.key ?? null
    );
  }, [reviewGroups]);

  const showGroup = (key: ReviewGroupKey) =>
    expandAllReviewGroups || activeReviewGroup === key;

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
      (p) =>
        p.word === entry.targetWord ||
        p.word.includes(entry.targetWord) ||
        entry.targetWord.includes(p.word)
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
        setSavedMsg('Updated saved 造句.');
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
      setSavedMsg('Saved to your 造句 notebook & logged Output time.');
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

  const renderGrammarPattern = (g: GrammarPoint, idx: number) => {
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
    const grammarBridge = getGrammarBridge(g.id);

    return (
      <StudySurface key={g.id} padding="lg" className="space-y-6">
        {/* Editorial ChapterHeading + Indigo Ruby Formula */}
        <div className="space-y-5">
          <ChapterHeading
            number={idx + 1}
            titleZh={g.title}
            size="md"
            headingAs="h2"
            ruleColor="var(--accent)"
          />

          <div
            className="flex flex-wrap items-end gap-x-1.5 gap-y-3 pb-4 border-b border-[var(--divider)]"
            aria-label="Grammar pattern structure"
          >
            {patternParts.map((part, pIdx) =>
              part.isKeyword ? (
                <span key={pIdx} className="inline-flex flex-col items-center px-0.5">
                  {showGrammarPinyin && part.pinyin && (
                    <span
                      lang="zh-Latn"
                      className="font-pinyin text-xs leading-none mb-1.5 text-[var(--accent-text)] font-semibold"
                    >
                      {part.pinyin}
                    </span>
                  )}
                  <span
                    lang="zh-Hans"
                    className="font-songti text-2xl sm:text-3xl font-semibold leading-snug text-[var(--accent-text)]"
                  >
                    {part.text}
                  </span>
                </span>
              ) : (
                <span
                  key={pIdx}
                  className="text-base sm:text-lg font-medium text-[var(--ink-muted)] pb-0.5"
                >
                  {part.text}
                </span>
              )
            )}
          </div>
        </div>

        {/* Example sentences with generous spacing & aligned indigo ruby */}
        <div className="divide-y divide-[var(--divider)]">
          {g.examples.map((ex, i) => {
            const rubyTokens = alignExampleRuby(ex.zh, ex.pinyin, g.id, g.pattern);
            return (
              <div
                key={i}
                className="py-5 first:pt-1 last:pb-2 flex items-start justify-between gap-4"
              >
                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex flex-wrap items-end gap-x-0.5 gap-y-2.5">
                    {rubyTokens.map((tok, tIdx) =>
                      tok.isPunct ? (
                        <span
                          key={tIdx}
                          className="font-songti text-2xl sm:text-[1.75rem] leading-snug text-[var(--ink-muted)] pb-0.5"
                        >
                          {tok.text}
                        </span>
                      ) : (
                        <span key={tIdx} className="inline-flex flex-col items-center px-0.5">
                          {showGrammarPinyin && (
                            <span
                              lang="zh-Latn"
                              className={`font-pinyin text-xs leading-none mb-1 ${
                                tok.highlight
                                  ? 'text-[var(--accent-text)] font-semibold'
                                  : 'text-[var(--ink-muted)]'
                              }`}
                            >
                              {tok.pinyin || '\u00a0'}
                            </span>
                          )}
                          <span
                            lang="zh-Hans"
                            className={`font-songti text-2xl sm:text-[1.75rem] leading-snug ${
                              tok.highlight
                                ? 'text-[var(--accent-text)] font-semibold'
                                : 'text-[var(--ink)]'
                            }`}
                          >
                            {tok.text}
                          </span>
                        </span>
                      )
                    )}
                  </div>
                  <p className="text-sm sm:text-base text-[var(--ink-secondary-text)] leading-relaxed">
                    {ex.en}
                  </p>
                </div>

                <IconButton
                  label={`Play ${ex.zh}`}
                  variant="secondary"
                  className="rounded-full mt-1"
                  onClick={() => playMandarinAudio({ text: ex.zh, voice: settings.voiceGender })}
                >
                  <Volume2 className="w-4 h-4" />
                </IconButton>
              </div>
            );
          })}
        </div>

        {/* Supporting explanation */}
        <p className="text-sm sm:text-[0.9375rem] text-[var(--ink)] leading-[var(--leading-body)] max-w-[65ch]">
          {g.explanation}
        </p>

        {/* Common pitfall callout */}
        <div className="border-l-[3px] border-[var(--amber-fill)] bg-[var(--amber-soft)]/50 rounded-r-[10px] pl-4 pr-3.5 py-3 text-sm text-[var(--ink-secondary-text)] leading-relaxed">
          <strong className="text-[var(--amber-text)] font-semibold">Common pitfall: </strong>
          {g.l1Pitfall}
        </div>

        {/* Progressive disclosure practice & earlier textbook bridge */}
        {(g.snowball?.length || g.substitution || grammarBridge) && (
          <div className="border-t border-[var(--divider)] pt-1">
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
                <DisclosureRow
                  title="Expand the sentence"
                  subtitle={`Pattern snowball · step ${formatCount(clampedStep)} of ${formatCount(totalSteps)}`}
                >
                  <div className="space-y-3 pt-1">
                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      role="group"
                      aria-label="Snowball expansion steps"
                    >
                      {g.snowball!.map((_line, sIdx) => {
                        const targetStep = sIdx + 1;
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
                            className={`min-w-[44px] min-h-[44px] px-2.5 rounded-[10px] text-xs font-mono tabular-nums border cursor-pointer transition-colors ${
                              active
                                ? 'bg-[var(--surface-selected)] border-[var(--accent)]/40 text-[var(--accent-text)] font-semibold'
                                : 'bg-transparent border-[var(--divider)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                            }`}
                          >
                            {targetStep}
                          </button>
                        );
                      })}
                    </div>

                    {clampedStep > 1 && (
                      <div className="space-y-1.5 border-l-2 border-[var(--divider)] pl-3">
                        {g.snowball!.slice(0, clampedStep - 1).map((prevLine, i) => (
                          <p
                            key={i}
                            lang="zh-Hans"
                            className="font-hanzi text-sm text-[var(--ink-muted)] leading-relaxed"
                          >
                            {prevLine}
                          </p>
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
                        className="flex-1 min-h-[52px] text-left px-4 py-3 rounded-[12px] bg-[var(--surface-muted)]/60 border border-[var(--border)] hover:border-[var(--accent)] cursor-pointer transition-colors flex flex-col gap-1"
                      >
                        <span
                          lang="zh-Hans"
                          className="font-songti text-lg sm:text-xl font-medium leading-relaxed text-[var(--ink)]"
                        >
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
                      <IconButton
                        label={`Speak ${currentLine}`}
                        variant="secondary"
                        className="self-center"
                        onClick={() =>
                          playMandarinAudio({ text: currentLine, voice: settings.voiceGender })
                        }
                      >
                        <Volume2 className="w-4 h-4" />
                      </IconButton>
                    </div>
                  </div>
                </DisclosureRow>
              );
            })()}

            {g.substitution && (
              <DisclosureRow
                title="Substitution practice"
                subtitle="Swap slots to build new sentences"
              >
                <div className="space-y-4 pt-1">
                  <div className="flex items-center justify-between gap-3 py-3 border-b border-[var(--divider)]">
                    <span
                      lang="zh-Hans"
                      className="font-songti text-lg sm:text-xl font-semibold text-[var(--ink)]"
                    >
                      {builtSentence}
                    </span>
                    <IconButton
                      label="Speak built sentence"
                      variant="primary"
                      onClick={() =>
                        playMandarinAudio({ text: builtSentence, voice: settings.voiceGender })
                      }
                    >
                      <Volume2 className="w-4 h-4" />
                    </IconButton>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {g.substitution.slots.map((choices, sIdx) => (
                      <div key={sIdx} className="flex flex-wrap gap-2">
                        {choices.map((c, cIdx) => {
                          const active = (slotIdx[sIdx] ?? 0) === cIdx;
                          return (
                            <button
                              key={c}
                              type="button"
                              aria-pressed={active}
                              onClick={() => {
                                const next = [...slotIdx];
                                next[sIdx] = cIdx;
                                setSubSelections((prev) => ({ ...prev, [g.id]: next }));
                              }}
                              className={`px-3.5 py-2 min-h-[44px] rounded-[10px] text-sm border cursor-pointer transition-colors ${
                                active
                                  ? 'bg-[var(--surface-selected)] text-[var(--accent-text)] border-[var(--accent)]/45 font-semibold'
                                  : 'bg-transparent border-[var(--border)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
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
              </DisclosureRow>
            )}

            {grammarBridge && (
              <DisclosureRow
                title="Earlier textbook connection"
                subtitle={`Book ${grammarBridge.book} · Lesson ${grammarBridge.lesson}${
                  grammarBridge.lessonMeta ? ` 《${grammarBridge.lessonMeta.title}》` : ''
                }`}
              >
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <p lang="zh-Hans" className="font-songti text-lg text-[var(--ink)]">
                        {grammarBridge.keySentence}
                      </p>
                      <p className="text-sm text-[var(--ink-muted)]">
                        {grammarBridge.keySentenceEn}
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      leadingIcon={<Volume2 className="w-4 h-4" />}
                      aria-label={`Listen to ${grammarBridge.keySentence}`}
                      onClick={() =>
                        void playMandarinAudio({
                          text: grammarBridge.keySentence,
                          voice: settings.voiceGender,
                        })
                      }
                    >
                      Listen
                    </Button>
                  </div>
                  <p className="text-sm text-[var(--ink-secondary-text)] leading-relaxed">
                    {grammarBridge.bridgeNote}
                  </p>
                </div>
              </DisclosureRow>
            )}
          </div>
        )}
      </StudySurface>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header + Underlined Workshop Tabs */}
      <div className="space-y-4">
        <PageHeader
          eyebrow="书房 · Practice Studio"
          title="Workshop"
          description="Master Book 5 grammar patterns, compose 造句 sentences, record spoken responses, and drill unit reviews."
        />

        <SegmentedControl
          mode="underline"
          semantics="tabs"
          ariaLabel="Workshop sections"
          value={subTab}
          options={WORKSHOP_TABS}
          onChange={(next) => {
            setSubTab(next);
            onStateChange?.({
              subTab: next,
              lessonId,
              reviewId: activeReviewId,
            });
          }}
        />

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

      {/* TAB 1: GRAMMAR */}
      {subTab === 'grammar' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              {grammarView === 'focus' && lesson.grammar.length > 0 && (
                <div className="flex items-center gap-2">
                  <span className="font-mono tabular-nums text-sm font-medium text-[var(--ink-secondary-text)]">
                    Pattern {String(safeGrammarIndex + 1).padStart(2, '0')} /{' '}
                    {String(lesson.grammar.length).padStart(2, '0')}
                  </span>
                  <div className="flex items-center" aria-label="Grammar pattern steps">
                    {lesson.grammar.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setGrammarIndex(idx)}
                        aria-label={`Pattern ${idx + 1}: ${item.title}`}
                        aria-current={idx === safeGrammarIndex ? 'step' : undefined}
                        className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-[10px] hover:bg-[var(--surface-muted)] cursor-pointer transition-colors"
                      >
                        <span
                          className={`block h-2.5 w-2.5 rounded-full transition-colors ${
                            idx === safeGrammarIndex
                              ? 'bg-[var(--accent-fill)] ring-2 ring-[var(--accent-soft)]'
                              : 'bg-[var(--border-strong)]/40'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={showGrammarPinyin ? 'secondary' : 'quiet'}
                size="sm"
                aria-pressed={showGrammarPinyin}
                aria-label="Toggle Pinyin on grammar examples"
                onClick={() => setShowGrammarPinyin((v) => !v)}
              >
                {showGrammarPinyin ? 'Hide Pinyin' : 'Show Pinyin'}
              </Button>
              <SegmentedControl
                mode="pill"
                semantics="radiogroup"
                ariaLabel="Grammar study layout"
                value={grammarView}
                onChange={setGrammarView}
                options={[
                  { id: 'focus', label: 'Focus' },
                  { id: 'all', label: `All (${formatCount(lesson.grammar.length)})` },
                ]}
              />
            </div>
          </div>

          {lesson.grammar.length === 0 ? (
            <StudySurface>
              <EmptyState
                chineseMark="法"
                title="No grammar patterns for this lesson"
                description="Pick another lesson above or jump directly to 造句 practice."
                action={
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setSubTab('zaoju');
                      onStateChange?.({ subTab: 'zaoju', lessonId, reviewId: activeReviewId });
                    }}
                  >
                    Open 造句
                  </Button>
                }
              />
            </StudySurface>
          ) : grammarView === 'focus' && activeGrammar ? (
            <div className="space-y-5">
              <div key={activeGrammar.id} className="card-swap-enter">
                {renderGrammarPattern(activeGrammar, safeGrammarIndex)}
              </div>

              <div className="flex items-center justify-between gap-3">
                <Button
                  variant="secondary"
                  disabled={safeGrammarIndex === 0}
                  leadingIcon={<ChevronLeft className="w-4 h-4" />}
                  onClick={() => setGrammarIndex((i) => Math.max(0, i - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="primary"
                  className="flex-1 sm:flex-none sm:min-w-[220px]"
                  trailingIcon={<ChevronRight className="w-4 h-4" />}
                  onClick={() => {
                    if (safeGrammarIndex < lesson.grammar.length - 1) {
                      setGrammarIndex(safeGrammarIndex + 1);
                    } else {
                      setSubTab('zaoju');
                      onStateChange?.({ subTab: 'zaoju', lessonId, reviewId: activeReviewId });
                    }
                  }}
                >
                  {safeGrammarIndex < lesson.grammar.length - 1
                    ? 'Next pattern'
                    : 'Practice in 造句'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {lesson.grammar.map((g, idx) => renderGrammarPattern(g, idx))}
            </div>
          )}

          {/* Book 5 Measure Word Reference (collapsible, semantic table on md+, divided rows on mobile) */}
          <section id="measure-words-reference" className="scroll-mt-20 pt-2">
            <DisclosureRow
              open={measureWordsOpen}
              onToggle={setMeasureWordsOpen}
              title={`Measure-word reference · 量词表`}
              subtitle={`Book 5 · Units 1–4 · ${formatCount(BOOK5_MEASURE_WORD_REFERENCE.length)} measure words`}
            >
              <div className="hidden md:block overflow-x-auto pt-2">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[var(--ink-muted)] text-xs">
                      <th scope="col" className="py-2.5 pr-4 font-semibold">
                        Word
                      </th>
                      <th scope="col" className="py-2.5 pr-4 font-semibold">
                        Pinyin
                      </th>
                      <th scope="col" className="py-2.5 pr-4 font-semibold">
                        Typical nouns
                      </th>
                      <th scope="col" className="py-2.5 font-semibold">
                        Exam pitfall
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--divider)]">
                    {BOOK5_MEASURE_WORD_REFERENCE.map((row) => (
                      <tr key={row.mw}>
                        <td
                          lang="zh-Hans"
                          className="py-3 pr-4 font-songti text-xl font-semibold text-[var(--accent-text)] whitespace-nowrap"
                        >
                          {row.mw}
                        </td>
                        <td lang="zh-Latn" className="py-3 pr-4 font-pinyin text-[var(--ink)] whitespace-nowrap">
                          {row.pinyin}
                        </td>
                        <td className="py-3 pr-4 font-medium text-[var(--ink)]">{row.nouns}</td>
                        <td className="py-3 text-[var(--ink-secondary-text)] leading-relaxed">
                          {row.pitfall}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden divide-y divide-[var(--divider)] pt-1">
                {BOOK5_MEASURE_WORD_REFERENCE.map((row) => (
                  <div key={row.mw} className="py-3.5 space-y-1.5">
                    <div className="flex items-baseline gap-2.5">
                      <span
                        lang="zh-Hans"
                        className="font-songti text-xl font-semibold text-[var(--accent-text)]"
                      >
                        {row.mw}
                      </span>
                      <span lang="zh-Latn" className="font-pinyin text-sm text-[var(--ink)]">
                        {row.pinyin}
                      </span>
                    </div>
                    <dl className="space-y-1 text-sm">
                      <div className="flex flex-col">
                        <dt className="text-xs font-medium text-[var(--ink-muted)]">
                          Typical nouns
                        </dt>
                        <dd className="font-medium text-[var(--ink)]">{row.nouns}</dd>
                      </div>
                      <div className="flex flex-col pt-0.5">
                        <dt className="text-xs font-medium text-[var(--ink-muted)]">
                          Exam pitfall
                        </dt>
                        <dd className="text-[var(--ink-secondary-text)] leading-relaxed">
                          {row.pitfall}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ))}
              </div>
            </DisclosureRow>
          </section>
        </div>
      )}

      {/* TAB 2: 造句 COMPOSITION (Calm dual-pane desk) */}
      {subTab === 'zaoju' && (
        <div className="space-y-5">
          {/* Mobile pane toggle — both panes stay mounted in the React tree */}
          <div className="lg:hidden">
            <SegmentedControl
              mode="pill"
              semantics="tabs"
              fullWidth
              ariaLabel="Zaoju workspace panes"
              value={zaojuMobilePane}
              onChange={setZaojuMobilePane}
              options={[
                { id: 'write', label: 'Write 造句' },
                {
                  id: 'notebook',
                  label: `Saved Notebook (${formatCount(activeZaojuEntries.length)})`,
                },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Leading pane: Composer */}
            <section
              data-zaoju-composer="true"
              className={`${
                zaojuMobilePane === 'write' ? '' : 'hidden lg:block'
              } lg:col-span-7 space-y-5`}
            >
              {/* Compact target-word selector */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-[var(--ink-muted)]">
                  Target word · Lesson {lesson.number} {lesson.title}
                </div>
                <div className="flex flex-nowrap sm:flex-wrap overflow-x-auto scrollbar-none gap-1.5 pb-1">
                  {lesson.zaojuPrompts.map((pr, idx) => {
                    const active = idx === selectedPromptIdx && editingEntryId === null;
                    return (
                      <button
                        key={pr.word}
                        type="button"
                        aria-pressed={active}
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
                        className={`px-3.5 py-2 min-h-[44px] shrink-0 whitespace-nowrap rounded-[10px] text-sm border cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--surface-selected)] border-[var(--accent)]/40 text-[var(--accent-text)] font-semibold'
                            : 'bg-transparent border-[var(--border)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                        }`}
                      >
                        <span lang="zh-Hans" className="font-hanzi">
                          {pr.word}
                        </span>{' '}
                        <span lang="zh-Latn" className="font-pinyin text-xs text-[var(--ink-muted)]">
                          {pr.pinyin}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <StudySurface padding="lg" className="space-y-5">
                {/* Dominant target word + audio button */}
                {activePrompt && (
                  <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--divider)]">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h2
                          lang="zh-Hans"
                          className="font-songti text-3xl sm:text-4xl font-semibold text-[var(--ink)] leading-tight"
                        >
                          {activeTargetWord}
                        </h2>
                        {!editingEntry && (
                          <span
                            lang="zh-Latn"
                            className="font-pinyin text-base text-[var(--accent-text)] font-medium"
                          >
                            {activePrompt.pinyin}
                          </span>
                        )}
                      </div>
                      {!editingEntry && (
                        <>
                          <p className="text-sm sm:text-base text-[var(--ink-secondary-text)]">
                            {activePrompt.gloss}
                          </p>
                          <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                            Tip: {activePrompt.hint}
                          </p>
                        </>
                      )}
                    </div>
                    <IconButton
                      label={`Listen to ${activeTargetWord}`}
                      variant="secondary"
                      className="rounded-full"
                      onClick={() =>
                        playMandarinAudio({
                          text: activeTargetWord,
                          voice: settings.voiceGender,
                        })
                      }
                    >
                      <Volume2 className="w-4 h-4" />
                    </IconButton>
                  </div>
                )}

                {editingEntryId !== null && (
                  <InlineNotice
                    tone="warning"
                    title="Editing saved 造句"
                    action={
                      <Button
                        variant="secondary"
                        size="sm"
                        leadingIcon={<X className="w-4 h-4" />}
                        onClick={handleCancelEdit}
                      >
                        Cancel
                      </Button>
                    }
                  >
                    Saving will update this entry in place without creating a duplicate.
                  </InlineNotice>
                )}

                {/* Sentence textarea */}
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <label
                      htmlFor="workshop-zaoju-input"
                      className="text-sm font-medium text-[var(--ink)]"
                    >
                      Write a sentence
                    </label>
                    <span className="font-mono text-xs tabular-nums text-[var(--ink-muted)]">
                      {formatCount(Array.from(sentenceInput.trim()).length)} chars
                    </span>
                  </div>
                  <textarea
                    ref={zaojuTextareaRef}
                    id="workshop-zaoju-input"
                    lang="zh-CN"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    enterKeyHint="done"
                    rows={5}
                    value={sentenceInput}
                    onChange={(e) => {
                      setSentenceInput(e.target.value);
                      setSavedMsg(null);
                    }}
                    placeholder={`Write a Chinese sentence using “${activeTargetWord}”...`}
                    className="w-full min-h-[144px] sm:min-h-[180px] rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-4 py-3.5 font-hanzi text-xl leading-[var(--leading-chinese)] text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 resize-y focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--focus-ring)] focus:border-[var(--accent)]"
                  />
                </div>

                {/* Live linter feedback (Errors vs Tips clearly separated) */}
                {sentenceInput.trim() && (
                  <div className="space-y-3" aria-live="polite">
                    {liveIssues.length === 0 ? (
                      <StatusLine
                        tone="success"
                        message="No structural traps detected. Verify nuance and naturalness with a model sentence or AI Coach."
                      />
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          <span className="font-semibold text-[var(--ink-secondary-text)]">
                            Live checks
                          </span>
                          {errorIssuesCount > 0 && (
                            <span className="inline-flex items-center gap-1 font-semibold text-[var(--danger-text)]">
                              <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              {formatCount(errorIssuesCount)}{' '}
                              {errorIssuesCount === 1 ? 'error' : 'errors'}
                            </span>
                          )}
                          {tipIssuesCount > 0 && (
                            <span className="inline-flex items-center gap-1 font-semibold text-[var(--amber-text)]">
                              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                              {formatCount(tipIssuesCount)}{' '}
                              {tipIssuesCount === 1 ? 'tip' : 'tips'}
                            </span>
                          )}
                        </div>

                        {diagnosticSegments.segments.some((seg) => seg.issueIndex !== undefined) && (
                          <div className="rounded-[12px] bg-[var(--surface-muted)]/55 border border-[var(--divider)] px-4 py-3 font-hanzi text-xl leading-[var(--leading-chinese)] text-[var(--ink)]">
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
                                  className={`inline font-hanzi text-xl leading-[var(--leading-chinese)] underline decoration-2 underline-offset-4 rounded-[4px] px-0.5 cursor-pointer transition-colors ${
                                    isError
                                      ? `decoration-[var(--danger-fill)] ${
                                          isActive
                                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                            : ''
                                        }`
                                      : `decoration-[var(--amber-fill)] ${
                                          isActive
                                            ? 'bg-[var(--amber-soft)] text-[var(--amber-text)]'
                                            : ''
                                        }`
                                  }`}
                                >
                                  {seg.text}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {selectedIssue && (
                          <div
                            className={`border-l-[3px] rounded-r-[10px] px-3.5 py-3 text-sm space-y-1 ${
                              selectedIssue.severity === 'error'
                                ? 'border-[var(--danger-fill)] bg-[var(--danger-soft)]/55'
                                : 'border-[var(--amber-fill)] bg-[var(--amber-soft)]/55'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div
                                className={`inline-flex items-center gap-1.5 font-semibold min-w-0 ${
                                  selectedIssue.severity === 'error'
                                    ? 'text-[var(--danger-text)]'
                                    : 'text-[var(--amber-text)]'
                                }`}
                              >
                                {selectedIssue.severity === 'error' ? (
                                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                                ) : (
                                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                                )}
                                <span className="truncate">
                                  {selectedIssue.severity === 'error' ? 'Error' : 'Tip'} · “
                                  {selectedIssue.span}”
                                </span>
                              </div>
                              {matchedIssueIndices.length > 1 && selectedMatchedPos >= 0 && (
                                <span className="font-mono text-xs tabular-nums text-[var(--ink-muted)] shrink-0">
                                  {formatCount(selectedMatchedPos + 1)} /{' '}
                                  {formatCount(matchedIssueIndices.length)}
                                </span>
                              )}
                            </div>
                            <p className="text-[var(--ink)]">{selectedIssue.message}</p>
                            <p className="font-medium text-[var(--jade-text)]">
                              Suggestion: {selectedIssue.suggestion}
                            </p>
                          </div>
                        )}

                        {diagnosticSegments.unmatchedIssues.length > 0 && (
                          <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
                            {diagnosticSegments.unmatchedIssues.map(({ issue, issueIndex }) => (
                              <div
                                key={`${issue.ruleId}-unmatched-${issueIndex}`}
                                className="py-2.5 text-sm space-y-0.5"
                              >
                                <div
                                  className={`flex items-start gap-2 font-medium ${
                                    issue.severity === 'error'
                                      ? 'text-[var(--danger-text)]'
                                      : 'text-[var(--amber-text)]'
                                  }`}
                                >
                                  {issue.severity === 'error' ? (
                                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                                  ) : (
                                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                                  )}
                                  <span>
                                    <strong>{issue.severity === 'error' ? 'Error: ' : 'Tip: '}</strong>
                                    {issue.message}
                                  </span>
                                </div>
                                <p className="text-[var(--jade-text)] pl-6 font-medium">
                                  Suggestion: {issue.suggestion}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* Primary Save & Optional AI Coach actions */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="primary"
                      disabled={!sentenceInput.trim() || zaojuSaving}
                      busy={zaojuSaving}
                      busyLabel="Saving…"
                      leadingIcon={<Send className="w-4 h-4" />}
                      onClick={handleSaveZaoju}
                    >
                      {editingEntryId !== null ? 'Save changes' : 'Save sentence'}
                    </Button>

                    {settings.aiEndpoint && settings.aiApiKey && (
                      <Button
                        variant="secondary"
                        disabled={aiLoading || !sentenceInput.trim()}
                        busy={aiLoading}
                        busyLabel="Checking…"
                        leadingIcon={<MessageSquare className="w-4 h-4" />}
                        onClick={handleAskAiCoach}
                      >
                        Ask AI Coach
                      </Button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSentenceInput('这个衣服紧的，我热机了');
                      setActiveIssueIdx(0);
                    }}
                    className="min-h-[44px] inline-flex items-center px-1 text-xs text-[var(--ink-muted)] hover:text-[var(--accent-text)] underline underline-offset-4 cursor-pointer transition-colors"
                  >
                    Try sample error
                  </button>
                </div>

                {/* AI Coach errors & revision-safe feedback */}
                {aiError && (
                  <InlineNotice tone="danger" role="alert" title="AI Coach error">
                    {aiError}
                  </InlineNotice>
                )}

                {aiResult && (
                  <div className="border-l-[3px] border-[var(--jade-fill)] bg-[var(--jade-soft)]/50 rounded-r-[10px] px-4 py-3 space-y-1.5 panel-reveal">
                    <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--jade-text)]">
                      <span>AI Coach feedback</span>
                      <span className="font-mono tabular-nums text-[var(--ink-muted)]">
                        Rev {formatCount(zaojuDraftRef.current.revision)}
                      </span>
                    </div>
                    <p lang="zh-Hans" className="font-songti text-lg font-semibold text-[var(--ink)]">
                      ⇒ {aiResult.corrected}
                    </p>
                    <p className="text-sm text-[var(--ink-secondary-text)] leading-relaxed">
                      {aiResult.explanation}
                    </p>
                  </div>
                )}

                {/* Save status & recoverable error */}
                {zaojuSaveError && (
                  <InlineNotice tone="danger" role="alert">
                    {zaojuSaveError}
                  </InlineNotice>
                )}
                {savedMsg && <StatusLine tone="success" message={savedMsg} role="status" />}

                {/* Model sentences in disclosure */}
                {activePrompt && activePrompt.models.length > 0 && (
                  <DisclosureRow
                    title="Model sentences"
                    subtitle={`${formatCount(activePrompt.models.length)} reference examples`}
                    open={showModels}
                    onToggle={setShowModels}
                  >
                    <div className="divide-y divide-[var(--divider)]">
                      {activePrompt.models.map((m, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => playMandarinAudio({ text: m, voice: settings.voiceGender })}
                          className="w-full min-h-[48px] py-2.5 text-left flex items-center justify-between gap-3 cursor-pointer hover:text-[var(--accent-text)] transition-colors"
                        >
                          <span lang="zh-Hans" className="font-songti text-base sm:text-lg leading-relaxed">
                            {m}
                          </span>
                          <Volume2 className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  </DisclosureRow>
                )}
              </StudySurface>
            </section>

            {/* Trailing pane: Saved Notebook (open editorial list — no cards-in-cards) */}
            <aside
              className={`${
                zaojuMobilePane === 'notebook' ? '' : 'hidden lg:block'
              } lg:col-span-5 lg:border-l lg:border-[var(--divider)] lg:pl-8 space-y-4`}
            >
              <SectionHeader
                title="Saved notebook"
                count={formatCount(activeZaojuEntries.length)}
                headingAs="h3"
              />

              {undoToast && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center justify-between gap-3 rounded-[12px] bg-[var(--ink)] text-[var(--bg)] px-4 py-2.5 text-sm shadow-[var(--shadow-popover)] toast-enter"
                >
                  <span className="truncate">Deleted 造句 for “{undoToast.targetWord}”.</span>
                  <button
                    type="button"
                    onClick={handleUndoDeleteZaoju}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-[10px] bg-[var(--surface)] text-[var(--ink)] font-semibold shrink-0 cursor-pointer hover:opacity-90 transition-opacity"
                  >
                    <Undo2 className="w-4 h-4" aria-hidden="true" />
                    Undo
                  </button>
                </div>
              )}

              {activeZaojuEntries.length === 0 ? (
                <EmptyState
                  chineseMark="句"
                  title="No saved sentences yet"
                  description="Write a sentence on the left and save it here to track revisions and pin examples to FSRS."
                />
              ) : (
                <>
                  <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)] max-h-[680px] overflow-y-auto overscroll-contain pr-1">
                    {(showAllZaoju ? activeZaojuEntries : activeZaojuEntries.slice(0, 20)).map(
                      (entry) => {
                        const isExpanded =
                          entry.id !== undefined && Boolean(expandedRecheckIds[entry.id]);
                        const isEditing = entry.id !== undefined && editingEntryId === entry.id;
                        const hasRevision = Boolean(
                          entry.previousInput && entry.previousInput !== entry.input
                        );
                        return (
                          <article
                            key={
                              entry.id ?? entry.clientId ?? `${entry.createdAt}-${entry.targetWord}`
                            }
                            className={`py-4 space-y-2.5 transition-colors ${
                              isEditing
                                ? 'bg-[var(--amber-soft)]/35 -mx-2 px-2 rounded-[10px]'
                                : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  lang="zh-Hans"
                                  className="font-semibold text-[var(--accent-text)] truncate"
                                >
                                  {entry.targetWord}
                                </span>
                                {entry.pinnedToFsrs && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--jade-soft)] text-[var(--jade-text)] text-xs font-semibold shrink-0">
                                    <Bookmark className="w-3 h-3" aria-hidden="true" />
                                    FSRS
                                  </span>
                                )}
                                {isEditing && (
                                  <span className="text-xs font-semibold text-[var(--amber-text)] shrink-0">
                                    Editing
                                  </span>
                                )}
                              </div>
                              <time
                                dateTime={entry.updatedAt ?? entry.createdAt}
                                className="text-[var(--ink-muted)] font-mono tabular-nums shrink-0"
                              >
                                {new Date(entry.updatedAt ?? entry.createdAt).toLocaleDateString()}
                              </time>
                            </div>

                            <p
                              lang="zh-Hans"
                              className="font-songti text-lg text-[var(--ink)] leading-relaxed"
                            >
                              {entry.input}
                            </p>

                            {hasRevision && (
                              <p className="text-xs text-[var(--ink-muted)] leading-snug">
                                <span className="font-semibold">Previous: </span>
                                <span lang="zh-Hans" className="font-hanzi line-through opacity-80">
                                  {entry.previousInput}
                                </span>
                              </p>
                            )}

                            {entry.aiFeedback && (
                              <p
                                lang="zh-Hans"
                                className="text-sm text-[var(--jade-text)] font-medium"
                              >
                                ⇒ {entry.aiFeedback.corrected}
                              </p>
                            )}

                            {!isExpanded && entry.lintIssues.length > 0 && (
                              <p className="text-xs text-[var(--amber-text)] font-medium">
                                {formatCount(entry.lintIssues.length)} linter{' '}
                                {entry.lintIssues.length === 1 ? 'note' : 'notes'}
                              </p>
                            )}

                            {isExpanded && (
                              <div className="border-l-2 border-[var(--border)] pl-3 py-1 space-y-1.5 text-xs panel-reveal">
                                {entry.lintIssues.length === 0 ? (
                                  <div className="flex items-center gap-1.5 text-[var(--jade-text)] font-medium">
                                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                                    <span>No structural traps found</span>
                                  </div>
                                ) : (
                                  entry.lintIssues.map((issue, idx) => (
                                    <div key={`${issue.ruleId}-${idx}`} className="space-y-0.5">
                                      <div
                                        className={`flex items-start gap-1.5 font-medium ${
                                          issue.severity === 'error'
                                            ? 'text-[var(--danger-text)]'
                                            : 'text-[var(--amber-text)]'
                                        }`}
                                      >
                                        {issue.severity === 'error' ? (
                                          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                                        ) : (
                                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                                        )}
                                        <span>{issue.message}</span>
                                      </div>
                                      <p className="text-[var(--jade-text)] pl-5">
                                        Suggestion: {issue.suggestion}
                                      </p>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-1 pt-0.5">
                              <IconButton
                                label={`Play audio for ${entry.input}`}
                                variant="quiet"
                                onClick={() =>
                                  playMandarinAudio({
                                    text: entry.input,
                                    voice: settings.voiceGender,
                                  })
                                }
                              >
                                <Volume2 className="w-4 h-4" />
                              </IconButton>
                              <button
                                type="button"
                                onClick={() => handleStartEditZaoju(entry)}
                                aria-label={`Edit saved 造句 for ${entry.targetWord}`}
                                className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[10px] text-xs font-medium text-[var(--ink-secondary-text)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleRecheckZaoju(entry)}
                                aria-label={`Re-check saved 造句 for ${entry.targetWord}`}
                                className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[10px] text-xs font-medium text-[var(--ink-secondary-text)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer transition-colors"
                              >
                                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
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
                                className={`inline-flex items-center gap-1.5 min-h-[44px] px-2.5 rounded-[10px] text-xs font-medium cursor-pointer transition-colors ${
                                  entry.pinnedToFsrs
                                    ? 'bg-[var(--jade-soft)] text-[var(--jade-text)] font-semibold'
                                    : 'text-[var(--ink-secondary-text)] hover:text-[var(--jade-text)] hover:bg-[var(--surface-muted)]'
                                }`}
                              >
                                <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{entry.pinnedToFsrs ? 'Pinned' : 'FSRS'}</span>
                              </button>
                              <IconButton
                                label={`Delete saved 造句 for ${entry.targetWord}`}
                                variant="quiet"
                                className="ml-auto hover:text-[var(--danger-text)] hover:bg-[var(--danger-soft)]/70"
                                onClick={() => void handleDeleteZaoju(entry)}
                              >
                                <Trash2 className="w-4 h-4" />
                              </IconButton>
                            </div>
                          </article>
                        );
                      }
                    )}
                  </div>

                  {activeZaojuEntries.length > 20 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      fullWidth
                      aria-expanded={showAllZaoju}
                      onClick={() => setShowAllZaoju((v) => !v)}
                    >
                      {showAllZaoju
                        ? 'Show recent 20'
                        : `Show all (${formatCount(activeZaojuEntries.length)})`}
                    </Button>
                  )}
                </>
              )}
            </aside>
          </div>
        </div>
      )}

      {/* TAB 3: SPEAKING */}
      {subTab === 'speaking' && (
        <SpeakingWorkshop
          lesson={lesson}
          settings={settings}
          onRefreshData={onRefreshData}
        />
      )}

      {/* TAB 4: UNIT REVIEWS (综合练习) */}
      {subTab === 'reviews' && (
        <div className="space-y-6">
          {/* Review Switcher */}
          <div className="space-y-4 pb-5 border-b border-[var(--divider)]">
            <div className="flex flex-nowrap overflow-x-auto scrollbar-none gap-1.5 pb-1">
              {BOOK5_REVIEWS.map((rev) => {
                const active = rev.id === activeReview.id;
                const shortLabel =
                  rev.id === 'final-review'
                    ? '总练习 · Final'
                    : `综合练习(${['一', '二', '三', '四'][rev.unitNumber! - 1]}) · Unit ${rev.unitNumber}`;
                return (
                  <button
                    key={rev.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setActiveReviewId(rev.id);
                      onStateChange?.({ subTab: 'reviews', reviewId: rev.id });
                    }}
                    className={`min-h-[44px] px-3.5 rounded-[10px] text-sm border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--surface-selected)] text-[var(--accent-text)] border-[var(--accent)]/40 font-semibold'
                        : 'bg-transparent text-[var(--ink-secondary-text)] border-[var(--border)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {shortLabel}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <ChapterHeading
                number={activeReview.unitNumber ?? '总'}
                titleZh={activeReview.title}
                titleEn={activeReview.subtitle}
                size="sm"
                headingAs="h2"
                ruleColor="var(--seal)"
              />
              {onOpenQuiz && (
                <Button
                  variant="primary"
                  size="sm"
                  leadingIcon={<ListChecks className="w-4 h-4" />}
                  onClick={() => onOpenQuiz(activeReview.id)}
                >
                  Take scored quiz
                </Button>
              )}
            </div>
          </div>

          {/* Compact Exercise Index */}
          {reviewGroups.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                className="flex flex-nowrap overflow-x-auto scrollbar-none gap-1.5 pb-1 min-w-0 flex-1"
                role="tablist"
                aria-label="Unit review exercises"
              >
                {reviewGroups.map((group) => {
                  const active = !expandAllReviewGroups && activeReviewGroup === group.key;
                  return (
                    <button
                      key={group.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setExpandAllReviewGroups(false);
                        setActiveReviewGroup(group.key);
                      }}
                      className={`min-h-[44px] px-3 rounded-[10px] text-xs whitespace-nowrap shrink-0 border cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                        active
                          ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)] font-semibold'
                          : 'bg-[var(--surface)] text-[var(--ink-secondary-text)] border-[var(--border)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] font-medium'
                      }`}
                    >
                      <span>{group.label}</span>
                      <span className="font-mono tabular-nums opacity-75">
                        {formatCount(group.count)}
                      </span>
                    </button>
                  );
                })}
              </div>
              <Button
                variant="quiet"
                size="sm"
                aria-pressed={expandAllReviewGroups}
                onClick={() => setExpandAllReviewGroups((v) => !v)}
              >
                {expandAllReviewGroups ? 'Focus one' : 'Expand all'}
              </Button>
            </div>
          )}

          {/* 1. Pinyin Dictation */}
          {activeReview.pinyinDictation &&
            activeReview.pinyinDictation.length > 0 &&
            showGroup('pinyinDictation') && (
              <StudySurface padding="lg" className="space-y-4">
                <SectionHeader
                  title="看拼音写词语 · Pinyin Dictation"
                  count={formatCount(activeReview.pinyinDictation.length)}
                  headingAs="h3"
                />
                <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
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
                        className="py-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
                      >
                        <div className="sm:col-span-5 flex items-center justify-between gap-2 min-w-0">
                          <div className="min-w-0">
                            <div
                              lang="zh-Latn"
                              className="font-pinyin text-base font-semibold text-[var(--accent-text)]"
                            >
                              {item.pinyin}
                            </div>
                            <div className="text-xs text-[var(--ink-muted)]">{item.gloss}</div>
                          </div>
                          <IconButton
                            label={`Hear ${item.pinyin}`}
                            variant="quiet"
                            onClick={() =>
                              playMandarinAudio({ text: item.answer, voice: settings.voiceGender })
                            }
                          >
                            <Volume2 className="w-4 h-4" />
                          </IconButton>
                        </div>

                        <div className="sm:col-span-4">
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
                            className="w-full min-h-[44px] px-3 py-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] font-hanzi text-base text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--focus-ring)]"
                          />
                        </div>

                        <div className="sm:col-span-3 flex items-center justify-between sm:justify-end gap-2 text-xs">
                          {val && (
                            <span
                              className={`font-semibold ${
                                isCorrect
                                  ? 'text-[var(--jade-text)]'
                                  : 'text-[var(--amber-text)]'
                              }`}
                            >
                              {isCorrect ? '✓ Correct' : 'Keep checking'}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setDictRevealed((p) => ({ ...p, [item.id]: !p[item.id] }))
                            }
                            className="min-h-[44px] inline-flex items-center px-2 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] underline underline-offset-4 cursor-pointer"
                          >
                            {revealed ? item.answer : 'Answer'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </StudySurface>
            )}

          {/* 2. Pronunciation MCQs */}
          {activeReview.pronunciationMcqs &&
            activeReview.pronunciationMcqs.length > 0 &&
            showGroup('pronunciationMcqs') && (
              <StudySurface padding="lg" className="space-y-4">
                <SectionHeader
                  title="给带点字选择正确读音 · Pronunciation Check"
                  count={formatCount(activeReview.pronunciationMcqs.length)}
                  headingAs="h3"
                />
                <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
                  {activeReview.pronunciationMcqs.map((q, idx) => {
                    const picked = pronAnswers[q.id];
                    const ok = picked === q.correct;
                    return (
                      <div key={q.id} className="py-4 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <p className="text-base font-medium text-[var(--ink)] leading-relaxed">
                            <span className="font-mono text-xs text-[var(--ink-muted)] mr-2">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            {q.promptSentence}
                          </p>
                          <IconButton
                            label={`Play pronunciation prompt ${idx + 1}`}
                            variant="quiet"
                            onClick={() =>
                              playMandarinAudio({
                                text: q.promptSentence.replace(/[【】]/g, ''),
                                voice: settings.voiceGender,
                              })
                            }
                          >
                            <Volume2 className="w-4 h-4" />
                          </IconButton>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {q.options.map((opt) => {
                            const chosen = picked === opt.key;
                            const isRight = opt.key === q.correct;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() => setPronAnswers((p) => ({ ...p, [q.id]: opt.key }))}
                                className={`min-h-[44px] px-3 py-2 rounded-[10px] border text-sm font-pinyin cursor-pointer transition-colors ${
                                  picked
                                    ? isRight
                                      ? 'bg-[var(--jade-soft)] border-[var(--jade-fill)] text-[var(--jade-text)] font-semibold'
                                      : chosen
                                        ? 'bg-[var(--danger-soft)] border-[var(--danger-fill)] text-[var(--danger-text)]'
                                        : 'border-[var(--divider)] text-[var(--ink-muted)] opacity-65'
                                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--accent)]'
                                }`}
                              >
                                {opt.key}. {opt.text}
                              </button>
                            );
                          })}
                        </div>
                        {picked && (
                          <p
                            className={`text-sm ${
                              ok ? 'text-[var(--jade-text)]' : 'text-[var(--danger-text)]'
                            }`}
                          >
                            {ok ? '✓ ' : `Answer: ${q.correct}. `}
                            {q.explanation}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </StudySurface>
            )}

          {/* 3. Component Formation / Extraction */}
          {activeReview.componentDrills &&
            activeReview.componentDrills.length > 0 &&
            showGroup('componentDrills') && (
              <StudySurface padding="lg" className="space-y-4">
                <SectionHeader
                  title={
                    activeReview.componentDrills[0]?.mode === 'extract-radical'
                      ? '写出偏旁再组字 · Radical Extract & Build'
                      : '加偏旁组字 · Component Builder'
                  }
                  count={formatCount(activeReview.componentDrills.length)}
                  headingAs="h3"
                />
                <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
                  {activeReview.componentDrills.map((item) => {
                    const picked = compAnswers[item.id];
                    const correct = picked === item.radical;
                    const isExtract = item.mode === 'extract-radical';
                    return (
                      <div
                        key={item.id}
                        className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-3">
                            <span lang="zh-Hans" className="font-songti text-2xl font-semibold">
                              {isExtract
                                ? `${item.base} (${picked ?? '□'}) → ${correct ? item.target : '?'}`
                                : `${item.base} + ${picked ?? '□'} → ${correct ? item.target : '?'}`}
                            </span>
                            {correct && (
                              <button
                                type="button"
                                onClick={() =>
                                  playMandarinAudio({
                                    text: item.target,
                                    voice: settings.voiceGender,
                                  })
                                }
                                className="min-h-[44px] inline-flex items-center gap-1.5 px-2 text-sm font-pinyin text-[var(--jade-text)] cursor-pointer"
                              >
                                {item.pinyin}
                                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                          {picked && !correct && (
                            <p className="text-xs text-[var(--danger-text)]">
                              {isExtract
                                ? `Look at the semantic radical inside “${item.base}”.`
                                : 'Try another semantic radical.'}
                            </p>
                          )}
                          {correct && (
                            <p className="text-xs text-[var(--jade-text)] font-medium">
                              {item.gloss}
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {item.radicalChoices.map((rad) => (
                            <button
                              key={rad}
                              type="button"
                              onClick={() => setCompAnswers((p) => ({ ...p, [item.id]: rad }))}
                              className={`min-w-[44px] min-h-[44px] px-3 rounded-[10px] text-base font-hanzi border cursor-pointer transition-colors ${
                                picked === rad
                                  ? rad === item.radical
                                    ? 'bg-[var(--jade-soft)] border-[var(--jade-fill)] text-[var(--jade-text)] font-semibold'
                                    : 'bg-[var(--danger-soft)] border-[var(--danger-fill)] text-[var(--danger-text)]'
                                  : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)]'
                              }`}
                            >
                              {rad}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </StudySurface>
            )}

          {/* 4. Collocations */}
          {activeReview.collocationGroups &&
            activeReview.collocationGroups.length > 0 &&
            showGroup('collocationGroups') && (
              <StudySurface padding="lg" className="space-y-5">
                <SectionHeader
                  title="连一连，组词语 · Collocation Matcher"
                  headingAs="h3"
                />
                {activeReview.collocationGroups.map((group, gIdx) => {
                  const rights = group.map((x) => x.right);
                  return (
                    <div
                      key={gIdx}
                      className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]"
                    >
                      {group.map((item) => {
                        const chosen = collocSelections[item.id];
                        const ok = chosen === item.right;
                        return (
                          <div
                            key={item.id}
                            className="py-3.5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
                          >
                            <div className="sm:col-span-4 font-hanzi text-base font-medium text-[var(--ink)]">
                              {item.left} +{' '}
                              <span
                                className={
                                  chosen
                                    ? ok
                                      ? 'text-[var(--jade-text)]'
                                      : 'text-[var(--danger-text)]'
                                    : 'text-[var(--ink-muted)]'
                                }
                              >
                                {chosen ?? '___'}
                              </span>
                            </div>
                            <div className="sm:col-span-4">
                              <select
                                aria-label={`Match for ${item.left}`}
                                value={chosen ?? ''}
                                onChange={(e) =>
                                  setCollocSelections((p) => ({
                                    ...p,
                                    [item.id]: e.target.value,
                                  }))
                                }
                                className="w-full min-h-[44px] px-3 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] text-base text-[var(--ink)]"
                              >
                                <option value="">Select…</option>
                                {rights.map((r) => (
                                  <option key={r} value={r}>
                                    {r}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="sm:col-span-4 text-sm">
                              {chosen && (
                                <span
                                  className={
                                    ok
                                      ? 'text-[var(--jade-text)] font-medium'
                                      : 'text-[var(--danger-text)]'
                                  }
                                >
                                  {ok ? `${item.result} (${item.gloss})` : 'Mismatch — try another'}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </StudySurface>
            )}

          {/* 5. Typo Fixes (改错别字) */}
          {activeReview.typoFixes &&
            activeReview.typoFixes.length > 0 &&
            showGroup('typoFixes') && (
              <StudySurface padding="lg" className="space-y-4">
                <SectionHeader
                  title="改正错别字 · Character Typo Fixes"
                  count={formatCount(activeReview.typoFixes.length)}
                  headingAs="h3"
                />
                <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
                  {activeReview.typoFixes.map((item, idx) => {
                    const cur = typoInputs[item.id] ?? item.wrongChars.map(() => '');
                    const allFilled = cur.every((v) => v.trim().length > 0);
                    const allRight = item.rightChars.every((rc, i) => cur[i]?.trim() === rc);
                    const showHint = typoHints[item.id];
                    return (
                      <div key={item.id} className="py-4 space-y-3">
                        <p className="text-base font-medium text-[var(--ink)] leading-relaxed">
                          <span className="font-mono text-xs text-[var(--ink-muted)] mr-2">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          {item.promptSentence}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 text-sm">
                          {item.wrongChars.map((wc, wIdx) => (
                            <label key={wIdx} className="inline-flex items-center gap-2">
                              <span className="text-[var(--danger-text)] font-semibold font-hanzi">
                                【{wc}】→
                              </span>
                              <input
                                type="text"
                                aria-label={`Replace wrong character ${wc} in item ${idx + 1}`}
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
                                className="w-14 min-w-[48px] min-h-[44px] text-center px-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] font-hanzi text-base"
                              />
                            </label>
                          ))}
                          <button
                            type="button"
                            onClick={() =>
                              setTypoHints((p) => ({ ...p, [item.id]: !p[item.id] }))
                            }
                            className="ml-auto min-h-[44px] inline-flex items-center px-2 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] underline underline-offset-4 cursor-pointer"
                          >
                            {showHint ? 'Hide answer' : 'Hint & answer'}
                          </button>
                        </div>
                        {allFilled && (
                          <p
                            className={`text-sm font-medium ${
                              allRight ? 'text-[var(--jade-text)]' : 'text-[var(--danger-text)]'
                            }`}
                          >
                            {allRight
                              ? `✓ All correct — ${item.hint}`
                              : 'Check one or more replacements above.'}
                          </p>
                        )}
                        {showHint && (
                          <p className="border-l-2 border-[var(--jade-fill)] pl-3 text-sm text-[var(--ink-secondary-text)]">
                            <strong className="text-[var(--jade-text)]">
                              Answer: {item.rightChars.join(' / ')}
                            </strong>{' '}
                            — {item.hint}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </StudySurface>
            )}

          {/* 6. Cloze Banks */}
          {activeReview.clozeBanks &&
            activeReview.clozeBanks.length > 0 &&
            showGroup('clozeBanks') && (
              <div className="space-y-5">
                {activeReview.clozeBanks.map((group, gIdx) => (
                  <StudySurface key={gIdx} padding="lg" className="space-y-4">
                    <SectionHeader
                      title={group.title}
                      description={`Word bank: ${group.bank.join(' · ')}`}
                      headingAs="h3"
                    />
                    <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
                      {group.items.map((item, idx) => {
                        const picked = mwAnswers[item.id];
                        const ok = picked === item.answer;
                        const resolvable = Boolean(
                          resolveLexemeId(item.answer) ??
                            resolveLexemeId(Array.from(item.answer)[0] ?? '')
                        );
                        return (
                          <div
                            key={item.id}
                            className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-base"
                          >
                            <div className="leading-relaxed">
                              <span className="font-mono text-xs text-[var(--ink-muted)] mr-2">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              {item.before}
                              <select
                                aria-label={`Blank ${item.id}`}
                                value={picked ?? ''}
                                onChange={(e) =>
                                  setMwAnswers((p) => ({ ...p, [item.id]: e.target.value }))
                                }
                                className="mx-1.5 px-2.5 min-h-[44px] rounded-[10px] border border-[var(--border)] bg-[var(--bg)] font-semibold text-base"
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
                                className={`text-sm flex flex-wrap items-center gap-2 ${
                                  ok ? 'text-[var(--jade-text)]' : 'text-[var(--danger-text)]'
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
                                    onClick={() => void handleSendTrapToFsrs(item.answer)}
                                    className="min-h-[44px] px-3 rounded-[10px] bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold shrink-0 cursor-pointer"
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
                  </StudySurface>
                ))}
              </div>
            )}

          {/* 7. Word-Order MCQs */}
          {activeReview.wordOrderMcqs &&
            activeReview.wordOrderMcqs.length > 0 &&
            showGroup('wordOrderMcqs') && (
              <StudySurface padding="lg" className="space-y-4">
                <SectionHeader
                  title="选择填空 · Word-Order Drills"
                  count={formatCount(activeReview.wordOrderMcqs.length)}
                  headingAs="h3"
                />
                <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
                  {activeReview.wordOrderMcqs.map((q, idx) => {
                    const picked = mcqAnswers[q.id];
                    const ok = picked === q.correct;
                    return (
                      <div key={q.id} className="py-4 space-y-3">
                        <p className="text-base font-medium text-[var(--ink)]">
                          <span className="font-mono text-xs text-[var(--ink-muted)] mr-2">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          {q.prompt}
                        </p>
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
                                    playMandarinAudio({
                                      text: opt.text,
                                      voice: settings.voiceGender,
                                    });
                                  }
                                }}
                                className={`min-h-[48px] text-left px-3.5 py-2.5 rounded-[10px] border text-sm cursor-pointer transition-colors ${
                                  picked
                                    ? isRight
                                      ? 'bg-[var(--jade-soft)] border-[var(--jade-fill)] text-[var(--jade-text)] font-semibold'
                                      : chosen
                                        ? 'bg-[var(--danger-soft)] border-[var(--danger-fill)] text-[var(--danger-text)]'
                                        : 'border-[var(--divider)] opacity-65'
                                    : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)]'
                                }`}
                              >
                                <span className="font-mono font-bold mr-2">{opt.key}.</span>
                                {opt.text}
                              </button>
                            );
                          })}
                        </div>
                        {picked && (
                          <p
                            className={`text-sm ${
                              ok ? 'text-[var(--jade-text)]' : 'text-[var(--danger-text)]'
                            }`}
                          >
                            {ok ? 'Correct — ' : `Answer: ${q.correct}. `}
                            {q.ruleNote}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </StudySurface>
            )}

          {/* 8. Scrambles (连词成句) */}
          {activeReview.scrambles &&
            activeReview.scrambles.length > 0 &&
            showGroup('scrambles') && (
              <StudySurface padding="lg" className="space-y-4">
                <SectionHeader
                  title="连词成句 · Sentence Scramble"
                  count={formatCount(activeReview.scrambles.length)}
                  headingAs="h3"
                />
                <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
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
                      <div key={item.id} className="py-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-mono text-[var(--ink-muted)]">
                            {String(idx + 1).padStart(2, '0')} · {item.hint}
                          </span>
                          <button
                            type="button"
                            onClick={() => setScramblePicks((p) => ({ ...p, [item.id]: [] }))}
                            className="min-h-[44px] inline-flex items-center gap-1.5 px-2 text-xs text-[var(--ink-muted)] hover:text-[var(--danger-text)] cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            Reset
                          </button>
                        </div>

                        <div className="min-h-[52px] rounded-[12px] bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2 flex flex-wrap items-center gap-1.5">
                          {pickedIndices.length === 0 ? (
                            <span className="text-sm text-[var(--ink-muted)]">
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
                                className="min-h-[40px] px-3 rounded-[8px] bg-[var(--surface-selected)] text-[var(--accent-text)] font-hanzi font-medium text-sm cursor-pointer"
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
                                className={`min-h-[44px] px-3.5 py-2 rounded-[10px] border text-sm font-hanzi font-medium cursor-pointer transition-colors ${
                                  used
                                    ? 'opacity-35 border-[var(--divider)] bg-[var(--surface-muted)] cursor-not-allowed'
                                    : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]'
                                }`}
                              >
                                {item.chunks[origIdx]}
                              </button>
                            );
                          })}
                        </div>

                        {pickedIndices.length === item.chunks.length && (
                          <div
                            className={`text-sm flex items-center justify-between gap-2 font-medium ${
                              isSolved ? 'text-[var(--jade-text)]' : 'text-[var(--danger-text)]'
                            }`}
                          >
                            <span>
                              {isSolved
                                ? `✓ ${item.correctSentence}`
                                : `Expected: ${item.correctSentence}`}
                            </span>
                            <IconButton
                              label={`Play sentence: ${item.correctSentence}`}
                              variant="secondary"
                              onClick={() =>
                                playMandarinAudio({
                                  text: item.correctSentence,
                                  voice: settings.voiceGender,
                                })
                              }
                            >
                              <Volume2 className="w-4 h-4" />
                            </IconButton>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </StudySurface>
            )}

          {/* 9. Sentence Corrections (改病句) with Live Linter */}
          {activeReview.sentenceCorrections &&
            activeReview.sentenceCorrections.length > 0 &&
            showGroup('sentenceCorrections') && (
              <StudySurface padding="lg" className="space-y-4">
                <SectionHeader
                  title="修改病句 · Fix the Ill-Formed Sentence"
                  count={formatCount(activeReview.sentenceCorrections.length)}
                  headingAs="h3"
                />
                <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
                  {activeReview.sentenceCorrections.map((item, idx) => {
                    const val = correctionInputs[item.id] ?? '';
                    const revealed = correctionRevealed[item.id];
                    const lintCheck = val.trim() ? lintZaojuSentence(val) : [];
                    return (
                      <div key={item.id} className="py-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-base">
                            <span className="font-mono text-xs text-[var(--ink-muted)] mr-2">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <span
                              lang="zh-Hans"
                              className="line-through text-[var(--danger-text)] font-hanzi font-medium"
                            >
                              {item.wrongSentence}
                            </span>
                          </div>
                          {item.trapWord && (
                            <span className="px-2.5 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber-text)] text-xs font-semibold">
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
                            className="flex-1 min-h-[44px] px-3 py-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] font-hanzi text-base"
                          />
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              setCorrectionRevealed((p) => ({ ...p, [item.id]: !p[item.id] }))
                            }
                          >
                            {revealed ? 'Hide model' : 'Compare model'}
                          </Button>
                        </div>
                        {val.trim() && (
                          <p className="text-xs">
                            {lintCheck.length === 0 ? (
                              <span className="text-[var(--jade-text)] font-medium">
                                ✓ No structural traps detected in your fix.
                              </span>
                            ) : (
                              <span className="text-[var(--amber-text)] font-medium">
                                Linter tip: {lintCheck[0].message}
                              </span>
                            )}
                          </p>
                        )}
                        {revealed && (
                          <div className="border-l-2 border-[var(--jade-fill)] pl-3 py-1 space-y-1 text-sm">
                            <div className="flex items-center justify-between gap-2 font-semibold text-[var(--jade-text)]">
                              <span lang="zh-Hans">Model: {item.modelCorrection}</span>
                              <IconButton
                                label={`Play model correction ${idx + 1}`}
                                variant="quiet"
                                onClick={() =>
                                  playMandarinAudio({
                                    text: item.modelCorrection,
                                    voice: settings.voiceGender,
                                  })
                                }
                              >
                                <Volume2 className="w-4 h-4" />
                              </IconButton>
                            </div>
                            <p className="text-[var(--ink-secondary-text)]">{item.explanation}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </StudySurface>
            )}

          {/* 10. Sentence Rewrites */}
          {activeReview.rewrites &&
            activeReview.rewrites.length > 0 &&
            showGroup('rewrites') && (
              <StudySurface padding="lg" className="space-y-4">
                <SectionHeader
                  title="改写句子 · Sentence Transformation"
                  count={formatCount(activeReview.rewrites.length)}
                  headingAs="h3"
                />
                <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
                  {activeReview.rewrites.map((item, idx) => {
                    const val = rewriteInputs[item.id] ?? '';
                    const revealed = rewriteRevealed[item.id];
                    const rubric = rewriteRubric[item.id] ?? REWRITE_RUBRIC.map(() => false);
                    const confirmed = Boolean(rewriteConfirmed[item.id]);
                    const similarity = val.trim()
                      ? Math.round(responseSimilarity(val, item.modelAnswer) * 100)
                      : 0;
                    return (
                      <div key={item.id} className="py-4 space-y-3">
                        <div className="space-y-0.5">
                          <p className="text-base font-medium text-[var(--ink)]">
                            <span className="font-mono text-xs text-[var(--ink-muted)] mr-2">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            {item.prompt}
                          </p>
                          <p className="text-xs text-[var(--amber-text)] font-medium pl-6">
                            {item.cue}
                          </p>
                        </div>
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
                            className="flex-1 min-h-[44px] px-3 py-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] font-hanzi text-base"
                          />
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              setRewriteRevealed((p) => ({ ...p, [item.id]: !p[item.id] }))
                            }
                          >
                            {revealed ? 'Hide model' : 'Show model'}
                          </Button>
                        </div>
                        {val.trim() && (
                          <div className="border-l-2 border-[var(--divider)] pl-3.5 py-1 space-y-2 text-sm">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--ink)]">
                                Rubric self-check · {similarity}% similar to model
                              </span>
                              {confirmed && (
                                <span className="px-2.5 py-0.5 rounded-full bg-[var(--jade-soft)] text-[var(--jade-text)] text-xs font-semibold">
                                  ✓ Self-confirmed
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[var(--ink-muted)]">
                              Open rewrites are not auto-graded. Check each criterion, then confirm.
                            </p>
                            <div className="divide-y divide-[var(--divider)]">
                              {REWRITE_RUBRIC.map((criterion, cIdx) => (
                                <label
                                  key={criterion}
                                  className="min-h-[44px] flex items-center gap-2.5 py-1.5 cursor-pointer text-sm"
                                >
                                  <input
                                    type="checkbox"
                                    className="w-4 h-4 shrink-0 accent-[var(--accent)]"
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
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={!rubric.every(Boolean)}
                              onClick={() =>
                                setRewriteConfirmed((p) => ({ ...p, [item.id]: true }))
                              }
                            >
                              Confirm my rewrite
                            </Button>
                          </div>
                        )}
                        {revealed && (
                          <div className="border-l-2 border-[var(--jade-fill)] pl-3 py-1 space-y-1 text-sm">
                            <div className="flex items-center justify-between gap-2 font-semibold text-[var(--jade-text)]">
                              <span lang="zh-Hans">Model: {item.modelAnswer}</span>
                              <IconButton
                                label={`Play model rewrite ${idx + 1}`}
                                variant="quiet"
                                onClick={() =>
                                  playMandarinAudio({
                                    text: item.modelAnswer,
                                    voice: settings.voiceGender,
                                  })
                                }
                              >
                                <Volume2 className="w-4 h-4" />
                              </IconButton>
                            </div>
                            <p className="text-[var(--ink-secondary-text)]">{item.explanation}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </StudySurface>
            )}

          {/* 11. True / False Story Checks */}
          {activeReview.trueFalseItems &&
            activeReview.trueFalseItems.length > 0 &&
            showGroup('trueFalseItems') && (
              <StudySurface padding="lg" className="space-y-4">
                <SectionHeader
                  title="判断对错 · True / False Comprehension"
                  count={formatCount(activeReview.trueFalseItems.length)}
                  headingAs="h3"
                />
                <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
                  {activeReview.trueFalseItems.map((item, idx) => {
                    const picked = tfAnswers[item.id];
                    const answered = picked !== undefined;
                    const isRight = picked === item.isTrue;
                    return (
                      <div key={item.id} className="py-4 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <p className="text-base text-[var(--ink)] leading-relaxed">
                            <span className="font-mono text-xs text-[var(--ink-muted)] mr-2">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            {item.statement}
                          </p>
                          <div className="flex gap-2 shrink-0">
                            {([true, false] as const).map((val) => (
                              <button
                                key={String(val)}
                                type="button"
                                onClick={() => setTfAnswers((p) => ({ ...p, [item.id]: val }))}
                                className={`min-h-[44px] px-3.5 rounded-[10px] border text-sm font-semibold cursor-pointer transition-colors ${
                                  answered
                                    ? item.isTrue === val
                                      ? 'bg-[var(--jade-soft)] border-[var(--jade-fill)] text-[var(--jade-text)]'
                                      : picked === val
                                        ? 'bg-[var(--danger-soft)] border-[var(--danger-fill)] text-[var(--danger-text)]'
                                        : 'border-[var(--divider)] opacity-55'
                                    : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)]'
                                }`}
                              >
                                {val ? '√ True' : '× False'}
                              </button>
                            ))}
                          </div>
                        </div>
                        {answered && (
                          <p
                            className={`text-sm ${
                              isRight ? 'text-[var(--jade-text)]' : 'text-[var(--danger-text)]'
                            }`}
                          >
                            {item.explanation}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </StudySurface>
            )}

          {/* 12. Short Reading Passage */}
          {activeReview.shortPassage && showGroup('shortPassage') && (
            <StudySurface padding="lg" className="space-y-5">
              <SectionHeader
                title={activeReview.shortPassage.title}
                headingAs="h3"
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<Volume2 className="w-4 h-4" />}
                    onClick={() =>
                      playMandarinAudio({
                        text: activeReview.shortPassage!.paragraphs.join(' '),
                        voice: settings.voiceGender,
                      })
                    }
                  >
                    Listen all
                  </Button>
                }
              />
              <div
                lang="zh-Hans"
                className="border-y border-[var(--divider)] py-5 space-y-3 font-songti text-lg leading-[var(--leading-chinese)] text-[var(--ink)] max-w-[34em]"
              >
                {activeReview.shortPassage.paragraphs.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
              <div className="divide-y divide-[var(--divider)]">
                {activeReview.shortPassage.questions.map((q, idx) => {
                  const picked = tfAnswers[q.id];
                  const answered = picked !== undefined;
                  const isRight = picked === q.isTrue;
                  return (
                    <div key={q.id} className="py-4 space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <p className="text-base text-[var(--ink)] leading-relaxed">
                          <span className="font-mono text-xs text-[var(--ink-muted)] mr-2">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          {q.statement}
                        </p>
                        <div className="flex gap-2 shrink-0">
                          {([true, false] as const).map((val) => (
                            <button
                              key={String(val)}
                              type="button"
                              onClick={() => setTfAnswers((p) => ({ ...p, [q.id]: val }))}
                              className={`min-h-[44px] px-3.5 rounded-[10px] border text-sm font-semibold cursor-pointer transition-colors ${
                                answered
                                  ? q.isTrue === val
                                    ? 'bg-[var(--jade-soft)] border-[var(--jade-fill)] text-[var(--jade-text)]'
                                    : picked === val
                                      ? 'bg-[var(--danger-soft)] border-[var(--danger-fill)] text-[var(--danger-text)]'
                                      : 'border-[var(--divider)] opacity-55'
                                  : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)]'
                              }`}
                            >
                              {val ? '√ True' : '× False'}
                            </button>
                          ))}
                        </div>
                      </div>
                      {answered && (
                        <p
                          className={`text-sm ${
                            isRight ? 'text-[var(--jade-text)]' : 'text-[var(--danger-text)]'
                          }`}
                        >
                          {q.explanation}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </StudySurface>
          )}

          {/* 13. Integrated Cloze Passage */}
          {activeReview.clozePassage && showGroup('clozePassage') && (
            <StudySurface padding="lg" className="space-y-5">
              <SectionHeader title={activeReview.clozePassage.title} headingAs="h3" />
              <div
                lang="zh-Hans"
                className="border-y border-[var(--divider)] py-5 font-songti text-lg leading-[2.4] text-[var(--ink)] max-w-[36em]"
              >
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
                      className={`mx-1.5 px-2.5 min-h-[44px] rounded-[10px] border font-hanzi font-semibold text-base ${
                        picked
                          ? ok
                            ? 'bg-[var(--jade-soft)] border-[var(--jade-fill)] text-[var(--jade-text)]'
                            : 'bg-[var(--danger-soft)] border-[var(--danger-fill)] text-[var(--danger-text)]'
                          : 'bg-[var(--bg)] border-[var(--border)]'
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
              <div className="space-y-2 text-sm">
                {activeReview.clozePassage.segments.map((seg) => {
                  if (!seg.blank) return null;
                  const b = seg.blank;
                  const picked = clozePassageAnswers[b.id];
                  if (!picked) return null;
                  const ok = picked === b.answer;
                  return (
                    <p
                      key={b.id}
                      className={ok ? 'text-[var(--jade-text)]' : 'text-[var(--danger-text)]'}
                    >
                      <strong>{b.answer}: </strong>
                      {b.explanation}
                    </p>
                  );
                })}
              </div>
            </StudySurface>
          )}

          {/* 14. Review Zaoju Practice Links */}
          {activeReview.zaojuWords &&
            activeReview.zaojuWords.length > 0 &&
            showGroup('zaojuWords') && (
              <StudySurface padding="lg" className="space-y-4">
                <SectionHeader
                  title="造句专项练习 · Practice in 造句"
                  count={formatCount(activeReview.zaojuWords.length)}
                  headingAs="h3"
                />
                <div className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]">
                  {activeReview.zaojuWords.map((zw) => (
                    <button
                      key={zw.word}
                      type="button"
                      onClick={() => handleJumpToZaojuWord(zw.word, zw.lessonId)}
                      className="w-full min-h-[52px] py-3.5 text-left flex items-center justify-between gap-4 cursor-pointer hover:bg-[var(--surface-muted)]/40 px-2 rounded-[8px] transition-colors"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div
                          lang="zh-Hans"
                          className="font-songti text-lg font-semibold text-[var(--accent-text)]"
                        >
                          {zw.word}
                        </div>
                        <div className="text-sm text-[var(--ink-secondary-text)]">{zw.hint}</div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </StudySurface>
            )}
        </div>
      )}
    </div>
  );
}
