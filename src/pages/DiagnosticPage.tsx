import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCheck,
  CheckCircle2,
  Eye,
  Grid,
  Lightbulb,
  MousePointerClick,
  Paintbrush,
  Pencil,
  RotateCcw,
  Timer,
  Undo2,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { handleRovingTabKeyDown } from '../components/AccessibleTabs.tsx';
import { ToneColoredWord } from '../components/ToneText.tsx';
import { ZHONGWEN_BOOK_VOLUMES } from '../data/bookCatalog.ts';
import {
  ALL_LESSONS,
  PREREQS_CATALOG,
  UNIQUE_PREREQ_CATALOG,
} from '../data/curriculum.ts';
import {
  getBook1To4Lesson,
  LESSON_CURRICULUM_BRIDGES,
} from '../data/zhongwenBridge.ts';
import { playMandarinAudio } from '../lib/audio.ts';
import {
  applyBulkPrereqUpdates,
  setPrereqKnowledge,
  undoBulkPrereqUpdates,
  type AppSettings,
  type PrereqKnowledgeStatus,
  type PrereqStatusRecord,
} from '../lib/db.ts';
import {
  buildPlacementTest,
  buildPlacementUpdates,
  createPlacementSeed,
  scorePlacementTest,
  type PlacementBook,
} from '../lib/placementTest.ts';
import { getPrereqContext } from '../lib/prereqContext.ts';
import { isShortcutBlocked } from '../lib/shortcutGuard.ts';

const formatCount = (n: number) => new Intl.NumberFormat().format(n);

type FilterMode =
  | 'book5'
  | 'unit1'
  | 'unit2'
  | 'unit3'
  | 'unit4'
  | 'book1'
  | 'book2'
  | 'book3'
  | 'book4'
  | 'flagged'
  | 'all';

type DiagnosticMode = 'placement' | 'flash' | 'grid';

type BrushMode = 'click' | 'known' | 'review';

const DIAGNOSTIC_MODES: readonly DiagnosticMode[] = ['placement', 'flash', 'grid'];
const HANZI_RE = /[\u3400-\u4dbf\u4e00-\u9fff]/g;
const UNSURE_ANSWER = '__unsure__';

const BRUSH_MODES: Array<{
  id: BrushMode;
  label: string;
  icon: typeof MousePointerClick;
}> = [
  { id: 'click', label: 'Click', icon: MousePointerClick },
  { id: 'known', label: 'Paint Known', icon: Pencil },
  { id: 'review', label: 'Paint Review', icon: Paintbrush },
];

const BOOK_CHARS: Record<number, string[]> = (() => {
  const map: Record<number, string[]> = { 1: [], 2: [], 3: [], 4: [] };
  for (const item of UNIQUE_PREREQ_CATALOG) {
    map[item.book].push(item.char);
  }
  return map;
})();

const PREREQ_BY_CHAR = new Map(UNIQUE_PREREQ_CATALOG.map((item) => [item.char, item]));

/** Hanzi characters that appear in each Book 5 lesson's texts. */
const LESSON_CHAR_SETS: Array<{
  id: string;
  label: string;
  chars: Set<string>;
}> = ALL_LESSONS.map((lesson) => {
  const chars = new Set<string>();
  const sentenceGroups = [
    lesson.mainText,
    lesson.dialogue,
    lesson.readingText,
    lesson.adultDialogue,
    lesson.keySentences,
  ];
  for (const sentences of sentenceGroups) {
    for (const sentence of sentences ?? []) {
      for (const token of sentence.tokens ?? []) {
        for (const ch of token.text.match(HANZI_RE) ?? []) chars.add(ch);
      }
    }
  }
  return {
    id: lesson.id,
    label: `L${lesson.number} · ${lesson.title}`,
    chars,
  };
});

interface UndoBulkState {
  label: string;
  affectedChars: string[];
  priorRecords: PrereqStatusRecord[];
  createdLexemeIds: string[];
  at: number;
}

interface FlashSessionState {
  chars: string[];
  cursor: number;
  knownMarked: number;
  reviewMarked: number;
}

interface DiagnosticPageProps {
  prereqs: PrereqStatusRecord[];
  settings: AppSettings;
  onRefreshData: () => void;
  initialLessonFilter?: string;
  returnToLessonId?: string;
  onReturnToLesson?: (lessonId: string) => void;
  onOpenQuiz?: (quizId: string) => void;
  onOpenQuizBook?: (book: 1 | 2 | 3 | 4) => void;
}

export function DiagnosticPage({
  prereqs,
  settings,
  onRefreshData,
  initialLessonFilter,
  returnToLessonId,
  onReturnToLesson,
  onOpenQuiz,
  onOpenQuizBook,
}: DiagnosticPageProps) {
  // ---------------- shared ----------------
  const [viewMode, setViewMode] = useState<DiagnosticMode>(
    initialLessonFilter ? 'grid' : 'placement'
  );
  const [filter, setFilter] = useState<FilterMode>('book5');
  const [lessonFilter, setLessonFilter] = useState<string>(initialLessonFilter || 'all');
  const [undoState, setUndoState] = useState<UndoBulkState | null>(null);

  // ---------------- flash-check ----------------
  const [search, setSearch] = useState('');
  const [peekPinyin, setPeekPinyin] = useState(false);
  const [contextHints, setContextHints] = useState(true);
  const [flashSession, setFlashSession] = useState<FlashSessionState | null>(null);

  // ---------------- placement ----------------
  const [placementSeed, setPlacementSeed] = useState<number>(() => createPlacementSeed());
  const placementItems = useMemo(() => buildPlacementTest(placementSeed), [placementSeed]);
  const [placementIndex, setPlacementIndex] = useState(0);
  const [placementAnswers, setPlacementAnswers] = useState<Record<string, string>>({});
  const [placementDone, setPlacementDone] = useState(false);
  const [placementSelectedBooks, setPlacementSelectedBooks] = useState<PlacementBook[]>([]);
  const [preserveFlaggedOnPlacement, setPreserveFlaggedOnPlacement] = useState(true);
  const [placementApplied, setPlacementApplied] = useState<string | null>(null);
  const [applyingPlacement, setApplyingPlacement] = useState(false);

  // ---------------- catalog grid ----------------
  useEffect(() => {
    if (initialLessonFilter) {
      setViewMode('grid');
      setFilter('book5');
      setLessonFilter(initialLessonFilter);
    }
  }, [initialLessonFilter]);

  const [brushMode, setBrushMode] = useState<BrushMode>('click');
  const [draftChars, setDraftChars] = useState<Set<string>>(() => new Set());
  const brushDownRef = useRef(false);
  const draftRef = useRef<Set<string>>(new Set());
  const pendingTouchBrushRef = useRef<{
    char: string;
    startX: number;
    startY: number;
    pointerId: number;
    armed: boolean;
  } | null>(null);

  const statusMap = useMemo(
    () => new Map<string, PrereqKnowledgeStatus>(prereqs.map((p) => [p.char, p.status])),
    [prereqs]
  );

  // Shared filtered list used by BOTH Grid and Flash-Check (including lessonFilter!)
  const filteredChars = useMemo(() => {
    const q = search.trim().toLowerCase();
    const lessonSet =
      lessonFilter !== 'all'
        ? LESSON_CHAR_SETS.find((l) => l.id === lessonFilter)?.chars
        : undefined;

    return UNIQUE_PREREQ_CATALOG.filter((item) => {
      const st = statusMap.get(item.char) ?? 'unknown';
      if (filter === 'book5' && !item.inBook5) return false;
      if (filter === 'unit1' && !item.inUnits?.includes(1)) return false;
      if (filter === 'unit2' && !item.inUnits?.includes(2)) return false;
      if (filter === 'unit3' && !item.inUnits?.includes(3)) return false;
      if (filter === 'unit4' && !item.inUnits?.includes(4)) return false;
      if (filter === 'book1' && item.book !== 1) return false;
      if (filter === 'book2' && item.book !== 2) return false;
      if (filter === 'book3' && item.book !== 3) return false;
      if (filter === 'book4' && item.book !== 4) return false;
      if (filter === 'flagged' && st !== 'needs-review') return false;
      if (lessonSet && !lessonSet.has(item.char)) return false;
      if (q) {
        const hit =
          item.char.includes(q) ||
          (item.traditional?.includes(q) ?? false) ||
          item.pinyin.toLowerCase().includes(q) ||
          item.gloss.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [filter, lessonFilter, search, statusMap]);

  const gridChars = filteredChars;

  // Freeze Flash-Check session membership cleanly whenever entering Flash-Check or changing scope filters
  const buildFrozenFlashSession = useCallback((): FlashSessionState => {
    const unknown = filteredChars.filter((c) => (statusMap.get(c.char) ?? 'unknown') === 'unknown');
    const source = unknown.length > 0 ? unknown : filteredChars;
    return {
      chars: source.map((c) => c.char),
      cursor: 0,
      knownMarked: 0,
      reviewMarked: 0,
    };
  }, [filteredChars, statusMap]);

  useEffect(() => {
    if (viewMode === 'flash') {
      setFlashSession(buildFrozenFlashSession());
      setPeekPinyin(false);
    }
    // Intentionally reset frozen session ONLY when entering flash mode or changing scope filters (NOT on every mark!)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, filter, lessonFilter]);

  const activeFlashChar =
    flashSession && flashSession.cursor < flashSession.chars.length
      ? flashSession.chars[flashSession.cursor]
      : undefined;
  const activeFlashCard = activeFlashChar ? PREREQ_BY_CHAR.get(activeFlashChar) : undefined;
  const activeContext = activeFlashCard ? getPrereqContext(activeFlashCard.char) : null;
  const flashDone = Boolean(
    flashSession && flashSession.chars.length > 0 && flashSession.cursor >= flashSession.chars.length
  );

  // ---------------- transactional bulk status + sync-safe undo ----------------
  const applyBulkStatus = useCallback(
    async (chars: string[], status: PrereqKnowledgeStatus, label: string) => {
      const uniqueChars = Array.from(new Set(chars));
      if (uniqueChars.length === 0) return;
      const result = await applyBulkPrereqUpdates(
        uniqueChars.map((char) => ({ char, status }))
      );
      setUndoState({
        label,
        affectedChars: result.affectedChars,
        priorRecords: result.priorRecords,
        createdLexemeIds: result.createdLexemeIds,
        at: Date.now(),
      });
      onRefreshData();
    },
    [onRefreshData]
  );

  const handleUndo = async () => {
    if (!undoState) return;
    await undoBulkPrereqUpdates(
      undoState.affectedChars,
      undoState.priorRecords,
      undoState.createdLexemeIds
    );
    setUndoState(null);
    setPlacementApplied(null);
    onRefreshData();
  };

  const handleBulkKnownChars = async (chars: string[], label: string) => {
    await applyBulkStatus(chars, 'known', label);
  };

  const handleGridMark = async (char: string, status: PrereqKnowledgeStatus) => {
    await setPrereqKnowledge(char, status);
    onRefreshData();
  };

  const handleFlashMark = useCallback(
    async (char: string, status: PrereqKnowledgeStatus) => {
      await setPrereqKnowledge(char, status);
      setPeekPinyin(false);
      setFlashSession((prev) =>
        prev
          ? {
              ...prev,
              cursor: Math.min(prev.chars.length, prev.cursor + 1),
              knownMarked: prev.knownMarked + (status === 'known' ? 1 : 0),
              reviewMarked: prev.reviewMarked + (status === 'needs-review' ? 1 : 0),
            }
          : prev
      );
      onRefreshData();
    },
    [onRefreshData]
  );

  useEffect(() => {
    if (viewMode !== 'flash' || !activeFlashCard) return;
    const onKey = (e: KeyboardEvent) => {
      if (isShortcutBlocked(e)) return;
      const key = e.key.toLowerCase();
      if (key === 'k') {
        void handleFlashMark(activeFlashCard.char, 'known');
      } else if (key === 'r') {
        void handleFlashMark(activeFlashCard.char, 'needs-review');
      } else if (key === 'c') {
        setContextHints((v) => !v);
      } else if (e.code === 'Space') {
        e.preventDefault();
        setPeekPinyin((v) => !v);
        playMandarinAudio({ text: activeFlashCard.char, voice: settings.voiceGender });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewMode, activeFlashCard, settings.voiceGender, handleFlashMark]);

  // ---------------- placement logic ----------------
  const placementResult = useMemo(
    () => scorePlacementTest(placementItems, placementAnswers),
    [placementItems, placementAnswers]
  );

  const placementPassedChars = useMemo(() => {
    const missedSet = new Set(placementResult.missedChars);
    return placementItems.map((item) => item.char).filter((ch) => !missedSet.has(ch));
  }, [placementItems, placementResult.missedChars]);

  const placementUpdates = useMemo(
    () =>
      buildPlacementUpdates(
        placementSelectedBooks,
        placementResult.missedChars,
        UNIQUE_PREREQ_CATALOG,
        {
          existingStatuses: statusMap,
          preserveFlagged: preserveFlaggedOnPlacement,
          passedChars: placementPassedChars,
        }
      ),
    [
      placementSelectedBooks,
      placementResult.missedChars,
      statusMap,
      preserveFlaggedOnPlacement,
      placementPassedChars,
    ]
  );

  const selectPlacementOption = useCallback(
    (value: string) => {
      const item = placementItems[placementIndex];
      if (!item) return;
      const nextAnswers = { ...placementAnswers, [item.char]: value };
      setPlacementAnswers(nextAnswers);
      if (placementIndex + 1 >= placementItems.length) {
        const result = scorePlacementTest(placementItems, nextAnswers);
        setPlacementSelectedBooks(result.recommendedKnownBooks);
        setPlacementDone(true);
      } else {
        setPlacementIndex(placementIndex + 1);
      }
    },
    [placementItems, placementIndex, placementAnswers]
  );

  const resetPlacement = () => {
    setPlacementSeed((prev) => createPlacementSeed(prev));
    setPlacementIndex(0);
    setPlacementAnswers({});
    setPlacementDone(false);
    setPlacementSelectedBooks([]);
    setPlacementApplied(null);
  };

  const togglePlacementBook = (book: PlacementBook) => {
    setPlacementApplied(null);
    setPlacementSelectedBooks((prev) =>
      prev.includes(book)
        ? prev.filter((b) => b !== book)
        : [...prev, book].sort((a, b) => a - b)
    );
  };

  const handleApplyPlacement = async () => {
    const updates = placementUpdates;
    const entries: Array<{ char: string; status: PrereqKnowledgeStatus }> = [
      ...updates.knownChars.map((char) => ({ char, status: 'known' as const })),
      ...updates.reviewChars.map((char) => ({ char, status: 'needs-review' as const })),
    ];
    if (entries.length === 0) return;
    setApplyingPlacement(true);
    try {
      const txResult = await applyBulkPrereqUpdates(entries);
      setUndoState({
        label: `Placement profile (${formatCount(updates.knownChars.length)} known, ${formatCount(updates.reviewChars.length)} review)`,
        affectedChars: txResult.affectedChars,
        priorRecords: txResult.priorRecords,
        createdLexemeIds: txResult.createdLexemeIds,
        at: Date.now(),
      });
      setPlacementApplied(
        `Applied: ${formatCount(updates.knownChars.length)} characters marked Known (${formatCount(
          updates.directlyTestedKnownChars.length
        )} tested, ${formatCount(updates.inferredKnownChars.length)} inferred), ${formatCount(
          updates.reviewChars.length
        )} flagged Review and enrolled in FSRS${
          updates.preservedFlaggedChars.length > 0
            ? ` · ${formatCount(updates.preservedFlaggedChars.length)} existing flags preserved`
            : ''
        }.`
      );
      onRefreshData();
    } finally {
      setApplyingPlacement(false);
    }
  };

  useEffect(() => {
    if (viewMode !== 'placement' || placementDone) return;
    const item = placementItems[placementIndex];
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (isShortcutBlocked(e)) return;
      if (['1', '2', '3', '4'].includes(e.key)) {
        const opt = item.options[Number(e.key) - 1];
        if (opt) selectPlacementOption(opt);
      } else if (e.key === '0' || e.key.toLowerCase() === 'u') {
        selectPlacementOption(UNSURE_ANSWER);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewMode, placementDone, placementIndex, placementItems, selectPlacementOption]);

  // ---------------- grid brush logic ----------------
  const addDraftChar = (char: string) => {
    if (!brushDownRef.current || draftRef.current.has(char)) return;
    draftRef.current.add(char);
    setDraftChars(new Set(draftRef.current));
  };

  const startBrush = (char: string, e: ReactPointerEvent<HTMLDivElement>) => {
    if (brushMode === 'click') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerType === 'touch') {
      pendingTouchBrushRef.current = {
        char,
        startX: e.clientX,
        startY: e.clientY,
        pointerId: e.pointerId,
        armed: false,
      };
      return;
    }
    e.preventDefault();
    brushDownRef.current = true;
    draftRef.current = new Set([char]);
    setDraftChars(new Set(draftRef.current));
  };

  const draftEnter = (char: string) => {
    if (brushMode === 'click' || !brushDownRef.current) return;
    addDraftChar(char);
  };

  const handleGridPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (brushMode === 'click') return;
    const pending = pendingTouchBrushRef.current;
    if (pending && !pending.armed) {
      if (pending.pointerId !== e.pointerId) return;
      const dx = Math.abs(e.clientX - pending.startX);
      const dy = Math.abs(e.clientY - pending.startY);
      if (dy > 10 && dy > dx) {
        pendingTouchBrushRef.current = null;
        return;
      }
      if (dx >= 12 && dx > dy) {
        pending.armed = true;
        brushDownRef.current = true;
        draftRef.current = new Set([pending.char]);
        setDraftChars(new Set(draftRef.current));
      } else {
        return;
      }
    }
    if (!brushDownRef.current) return;
    const el = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest('[data-prereq-char]') as HTMLElement | null;
    const ch = el?.dataset.prereqChar;
    if (ch) addDraftChar(ch);
  };

  useEffect(() => {
    const status: PrereqKnowledgeStatus =
      brushMode === 'review' ? 'needs-review' : 'known';
    const handlePointerUp = () => {
      const pending = pendingTouchBrushRef.current;
      pendingTouchBrushRef.current = null;
      if (
        pending &&
        !pending.armed &&
        !brushDownRef.current &&
        brushMode !== 'click'
      ) {
        const label = `Brush ${brushMode === 'review' ? 'Review' : 'Known'} (1)`;
        void applyBulkStatus([pending.char], status, label);
        return;
      }
      if (!brushDownRef.current) return;
      brushDownRef.current = false;
      const chars = Array.from(draftRef.current);
      draftRef.current = new Set();
      setDraftChars(new Set());
      if (chars.length === 0 || brushMode === 'click') return;
      const label = `Brush ${brushMode === 'review' ? 'Review' : 'Known'} (${formatCount(chars.length)})`;
      void applyBulkStatus(chars, status, label);
    };
    const handlePointerCancel = () => {
      pendingTouchBrushRef.current = null;
      brushDownRef.current = false;
      draftRef.current = new Set();
      setDraftChars(new Set());
    };
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    return () => {
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
    };
  }, [brushMode, applyBulkStatus]);

  const changeBrushMode = (mode: BrushMode) => {
    pendingTouchBrushRef.current = null;
    brushDownRef.current = false;
    draftRef.current = new Set();
    setDraftChars(new Set());
    setBrushMode(mode);
  };

  // ---------------- header counters ----------------
  const knownCount = UNIQUE_PREREQ_CATALOG.filter((c) => statusMap.get(c.char) === 'known').length;
  const reviewCount = UNIQUE_PREREQ_CATALOG.filter((c) => statusMap.get(c.char) === 'needs-review').length;
  const book5Total = UNIQUE_PREREQ_CATALOG.filter((c) => c.inBook5).length;
  const book5Cleared = UNIQUE_PREREQ_CATALOG.filter(
    (c) => c.inBook5 && statusMap.get(c.char) === 'known'
  ).length;
  const unitCount = (n: number) =>
    UNIQUE_PREREQ_CATALOG.filter((c) => c.inUnits?.includes(n)).length;

  const activePlacementItem = !placementDone ? placementItems[placementIndex] : undefined;
  const activePlacementContext = activePlacementItem
    ? activePlacementItem.contextWords.length > 0
      ? activePlacementItem.contextWords
      : getPrereqContext(activePlacementItem.char).compounds
    : [];

  const returnLessonMeta = returnToLessonId
    ? ALL_LESSONS.find((l) => l.id === returnToLessonId)
    : undefined;

  return (
    <div className="space-y-3.5">
      {/* Return to Lesson breadcrumb when launched from a specific lesson */}
      {returnLessonMeta && onReturnToLesson && (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onReturnToLesson(returnLessonMeta.id)}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-muted)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>
              Return to Lesson {returnLessonMeta.number} ·{' '}
              <span lang="zh-Hans">{returnLessonMeta.title}</span>
            </span>
          </button>
        </div>
      )}

      {/* Header Summary */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold">
            Books 1–4 Readiness Bridge ({formatCount(PREREQS_CATALOG.length)} entries)
          </h1>
          <p className="text-xs text-[var(--ink-muted)] mt-1">
            Book 5 removes Pinyin on prior characters. Triage what you know: <strong>Known</strong>{' '}
            hides Pinyin in Adaptive Reader; <strong>Need Review</strong> keeps Pinyin visible + adds to FSRS.
          </p>
        </div>
        <div className="flex gap-3 text-center shrink-0">
          <div className="px-3 py-2 rounded-xl bg-[var(--jade-soft)]">
            <div className="font-mono font-bold text-base text-[var(--jade-text)]">
              {formatCount(book5Cleared)}/{formatCount(book5Total)}
            </div>
            <div className="text-xs text-[var(--ink-muted)]">Book 5 Ready</div>
          </div>
          <div className="px-3 py-2 rounded-xl bg-[var(--surface-muted)]">
            <div className="font-mono font-bold text-base">{formatCount(knownCount)}</div>
            <div className="text-xs text-[var(--ink-muted)]">Known</div>
          </div>
          <div className="px-3 py-2 rounded-xl bg-[var(--amber-soft)]">
            <div className="font-mono font-bold text-base text-[var(--amber-text)]">
              {formatCount(reviewCount)}
            </div>
            <div className="text-xs text-[var(--ink-muted)]">Flagged</div>
          </div>
        </div>
      </div>

      {/* Books 1-4 Volume Readiness Strip */}
      <div className="flex overflow-x-auto gap-2.5 pb-1 -mx-1 px-1 snap-x md:grid md:grid-cols-2 lg:grid-cols-4 md:overflow-visible md:mx-0 md:px-0">
        {ZHONGWEN_BOOK_VOLUMES.slice(0, 4).map((vol) => {
          const chars = BOOK_CHARS[vol.book] ?? [];
          const known = chars.filter((ch) => statusMap.get(ch) === 'known').length;
          const flagged = chars.filter((ch) => statusMap.get(ch) === 'needs-review').length;
          const pct = chars.length ? Math.round((known / chars.length) * 100) : 0;
          const isFiltered = viewMode !== 'placement' && filter === `book${vol.book}`;
          return (
            <article
              key={vol.book}
              style={
                isFiltered
                  ? {
                      borderColor: `var(${vol.accentVar})`,
                      boxShadow: `0 0 0 1px var(${vol.accentVar}), var(--shadow-subtle)`,
                    }
                  : undefined
              }
              className="relative overflow-hidden rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-3.5 pl-5 flex flex-col justify-between gap-3 book-volume-card min-w-[220px] snap-start md:min-w-0 shrink-0"
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 w-1.5"
                style={{ backgroundColor: `var(${vol.accentVar})` }}
              />
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span
                      lang="zh-Hans"
                      className="font-songti text-base font-bold leading-none"
                      style={{ color: `var(${vol.textVar})` }}
                    >
                      {vol.titleZh}
                    </span>
                    <span className="text-xs font-semibold text-[var(--ink)]">{vol.titleEn}</span>
                  </div>
                  {flagged > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md bg-[var(--amber-soft)] text-[var(--amber-text)] text-xs font-semibold tabular-nums whitespace-nowrap">
                      {flagged} flagged
                    </span>
                  )}
                </div>
                <p
                  className="text-xs text-[var(--ink-muted)] truncate"
                  title={vol.theme}
                >
                  {vol.theme}
                </p>
                <div className="h-[4px] w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                  <div
                    className="h-full w-full origin-left rounded-full transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none"
                    style={{
                      transform: `scaleX(${Math.min(1, Math.max(0, pct / 100))})`,
                      backgroundColor: `var(${vol.accentVar})`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                  <span>
                    {formatCount(known)}/{formatCount(chars.length)} known
                  </span>
                  <span className="font-semibold text-[var(--ink)]">{pct}%</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setFilter(`book${vol.book}` as FilterMode);
                    if (viewMode === 'placement') setViewMode('grid');
                  }}
                  className="flex-1 min-h-[44px] px-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)] text-xs font-semibold text-[var(--ink)] transition-colors"
                >
                  Chars
                </button>
                {onOpenQuizBook && (
                  <button
                    type="button"
                    onClick={() => onOpenQuizBook(vol.book as 1 | 2 | 3 | 4)}
                    style={{
                      backgroundColor: `var(${vol.softVar})`,
                      color: `var(${vol.textVar})`,
                    }}
                    className="flex-1 min-h-[44px] px-2 rounded-xl text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap"
                  >
                    Quizzes (17)
                  </button>
                )}
                {onOpenQuiz && (
                  <button
                    type="button"
                    onClick={() => onOpenQuiz(vol.masteryQuizId)}
                    className="min-h-[44px] px-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors"
                  >
                    Test
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Mode Switcher (3-way) + shared filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap rounded-xl bg-[var(--surface)] border border-[var(--border)] p-1 gap-1 self-start"
          role="tablist"
          aria-label="Diagnostic mode"
        >
          {(
            [
              { id: 'placement', label: '3-Min Placement', icon: Timer },
              { id: 'flash', label: 'Rapid Flash-Check', icon: Zap },
              { id: 'grid', label: 'Catalog Grid', icon: Grid },
            ] as const
          ).map((m) => {
            const Icon = m.icon;
            const active = viewMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                data-tab-id={m.id}
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                data-mode={m.id}
                onKeyDown={(e) =>
                  handleRovingTabKeyDown(e, DIAGNOSTIC_MODES, viewMode, (next) =>
                    setViewMode(next as DiagnosticMode)
                  )
                }
                onClick={() => setViewMode(m.id)}
                className={`inline-flex items-center gap-1 px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-semibold ${
                  active ? 'bg-[var(--ink)] text-[var(--bg)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {m.label}
              </button>
            );
          })}
        </div>

        {viewMode !== 'placement' && (
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'book5', label: `Book 5 Prereqs (${formatCount(book5Total)})` },
                { id: 'unit1', label: `U1 (${formatCount(unitCount(1))})` },
                { id: 'unit2', label: `U2 (${formatCount(unitCount(2))})` },
                { id: 'unit3', label: `U3 (${formatCount(unitCount(3))})` },
                { id: 'unit4', label: `U4 (${formatCount(unitCount(4))})` },
                { id: 'book1', label: 'Book 1' },
                { id: 'book2', label: 'Book 2' },
                { id: 'book3', label: 'Book 3' },
                { id: 'book4', label: 'Book 4' },
                { id: 'flagged', label: `Flagged (${formatCount(reviewCount)})` },
                { id: 'all', label: `All (${formatCount(UNIQUE_PREREQ_CATALOG.length)})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-3 py-1.5 min-h-[44px] rounded-xl text-xs font-semibold border ${
                  filter === f.id
                    ? 'bg-[var(--seal-fill)] text-white border-[var(--seal-fill)]'
                    : 'bg-[var(--surface)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Undo banner (bulk / placement / brush updates) */}
      {undoState && (
        <div
          role="status"
          data-undo-banner
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--amber)] bg-[var(--amber-soft)] px-3.5 py-2.5 text-xs toast-enter"
        >
          <span className="font-semibold text-[var(--amber-text)]">
            Bulk update applied: {undoState.label} · {formatCount(undoState.affectedChars.length)} chars
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleUndo()}
              data-undo-bulk
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-11 rounded-lg bg-[var(--surface)] border border-[var(--amber)] text-xs font-semibold text-[var(--amber-text)] hover:bg-[var(--surface-muted)]"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Undo Last Bulk Update
            </button>
            <button
              type="button"
              onClick={() => setUndoState(null)}
              aria-label="Dismiss undo banner"
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ============================ 3-MIN PLACEMENT ============================ */}
      {viewMode === 'placement' &&
        (placementDone ? (
          <div className="space-y-4" data-placement-summary>
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-6 space-y-5 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold">Books 1–4 Readiness Profile</h2>
                  <p className="text-xs text-[var(--ink-muted)] mt-1">
                    {placementResult.totalCorrect} / {placementResult.totalItems} correct · Books
                    scoring 80% or higher are pre-ticked. Untick any book you don&apos;t want marked
                    Known.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetPlacement}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold hover:bg-[var(--surface-muted)]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retake Placement (Fresh Sample)
                </button>
              </div>

              <div className="space-y-3">
                {placementResult.books.map((b) => {
                  const checked = placementSelectedBooks.includes(b.book);
                  return (
                    <div
                      key={b.book}
                      style={{ borderLeftColor: `var(--book-${b.book})` }}
                      className={`rounded-xl border border-l-4 p-3 flex flex-col sm:flex-row sm:items-center gap-3 ${
                        b.recommendedKnown
                          ? 'border-[var(--jade)] bg-[var(--jade-soft)]/40'
                          : 'border-[var(--border)] bg-[var(--surface)]'
                      }`}
                    >
                      <label className="flex items-center gap-2.5 min-h-[44px] py-1.5 min-w-[190px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePlacementBook(b.book)}
                          data-placement-book={b.book}
                          className="w-4 h-4 accent-[var(--jade-fill)]"
                        />
                        <span className="text-sm font-semibold">Book {b.book}</span>
                        {b.recommendedKnown && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--jade-text)]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            ≥80%
                          </span>
                        )}
                      </label>
                      <div className="flex-1 min-w-0">
                        <div
                          className="h-2 rounded-full bg-[var(--surface-muted)] overflow-hidden"
                          role="progressbar"
                          aria-label={`Book ${b.book} readiness`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={b.pct}
                        >
                          <div
                            className={`h-full w-full origin-left transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none rounded-full ${
                              b.recommendedKnown ? 'bg-[var(--jade-fill)]' : 'bg-[var(--amber-fill)]'
                            }`}
                            style={{ transform: `scaleX(${Math.max(0, Math.min(1, b.pct / 100))})` }}
                          />
                        </div>
                      </div>
                      <div className="font-mono text-xs font-semibold tabular-nums sm:w-28 sm:text-right">
                        {b.correct}/{b.total} · {b.pct}%
                      </div>
                      {(onOpenQuizBook || onOpenQuiz) && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {onOpenQuizBook && (
                            <button
                              type="button"
                              onClick={() => onOpenQuizBook(b.book)}
                              style={{
                                backgroundColor: `var(--book-${b.book}-soft)`,
                                color: `var(--book-${b.book}-text)`,
                              }}
                              className="inline-flex items-center justify-center min-h-[44px] px-3 rounded-xl text-xs font-semibold hover:opacity-90 transition-opacity"
                            >
                              Quizzes
                            </button>
                          )}
                          {onOpenQuiz && (
                            <button
                              type="button"
                              onClick={() => onOpenQuiz(`b${b.book}-final-test`)}
                              className="inline-flex items-center justify-center min-h-[44px] px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)] hover:bg-[var(--surface-muted)] text-xs font-semibold text-[var(--ink)] transition-colors"
                            >
                              Mastery Test
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <label className="min-h-[44px] flex items-center gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={preserveFlaggedOnPlacement}
                  onChange={(e) => setPreserveFlaggedOnPlacement(e.target.checked)}
                  className="w-4 h-4 accent-[var(--amber-fill)]"
                />
                <span>
                  Preserve my existing manually flagged <strong>Need Review</strong> characters
                  (recommended)
                </span>
              </label>

              <div className="rounded-xl bg-[var(--surface-muted)] px-3.5 py-3 text-xs text-[var(--ink-muted)] space-y-1">
                <div>
                  Will mark <strong>{formatCount(placementUpdates.knownChars.length)}</strong>{' '}
                  characters Known (
                  <strong>{formatCount(placementUpdates.directlyTestedKnownChars.length)}</strong>{' '}
                  directly tested +{' '}
                  <strong>{formatCount(placementUpdates.inferredKnownChars.length)}</strong>{' '}
                  inferred from selected books) and{' '}
                  <strong>{formatCount(placementUpdates.reviewChars.length)}</strong> missed
                  characters for Review (enrolled in FSRS).
                </div>
                {placementUpdates.preservedFlaggedChars.length > 0 && (
                  <div className="text-[var(--amber-text)] font-medium">
                    Keeping {formatCount(placementUpdates.preservedFlaggedChars.length)} previously
                    flagged Need Review character
                    {placementUpdates.preservedFlaggedChars.length === 1 ? '' : 's'} untouched.
                  </div>
                )}
              </div>

              {placementApplied && (
                <div
                  role="status"
                  className="rounded-xl border border-[var(--jade)] bg-[var(--jade-soft)] px-3.5 py-2.5 text-xs font-semibold text-[var(--jade-text)]"
                >
                  {placementApplied}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-apply-placement
                  onClick={() => void handleApplyPlacement()}
                  disabled={
                    applyingPlacement ||
                    (placementUpdates.knownChars.length === 0 &&
                      placementUpdates.reviewChars.length === 0)
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-11 rounded-xl bg-[var(--jade-fill)] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-50"
                >
                  <CheckCheck className="w-4 h-4" />
                  {applyingPlacement ? 'Applying…' : 'Apply Placement Profile'}
                </button>
                <button
                  type="button"
                  onClick={resetPlacement}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold hover:bg-[var(--surface-muted)]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retake Placement
                </button>
                <button
                  type="button"
                  onClick={() => void handleUndo()}
                  disabled={!undoState}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-40"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  Undo Last Bulk Update
                </button>
              </div>
            </div>
          </div>
        ) : activePlacementItem ? (
          <div
            key={activePlacementItem.char}
            className="max-w-xl mx-auto rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-6 sm:p-8 space-y-5 shadow-xs card-swap-enter editorial-sheet"
            data-placement-char={activePlacementItem.char}
          >
            <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
              <span>
                {(() => {
                  const placementMeta = getBook1To4Lesson(
                    activePlacementItem.book,
                    activePlacementItem.lesson
                  );
                  return `Book ${activePlacementItem.book} · L${activePlacementItem.lesson}${
                    placementMeta ? ` 《${placementMeta.title}》` : ''
                  }`;
                })()}
              </span>
              <span className="font-mono font-semibold tabular-nums" data-placement-progress>
                {placementIndex + 1} / {placementItems.length}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
              <div
                className="h-full w-full origin-left rounded-full bg-[var(--seal-fill)] transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none"
                style={{
                  transform: `scaleX(${Math.max(
                    0,
                    Math.min(1, placementIndex / Math.max(1, placementItems.length))
                  )})`,
                }}
              />
            </div>

            <div className="text-center space-y-3">
              <div lang="zh-Hans" className="font-kaiti text-7xl sm:text-8xl font-bold leading-none py-2">
                {activePlacementItem.char}
              </div>
              <button
                type="button"
                onClick={() =>
                  playMandarinAudio({
                    text: activePlacementItem.char,
                    voice: settings.voiceGender,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-11 rounded-xl bg-[var(--surface-muted)] text-xs font-semibold hover:bg-[var(--border)]/60"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Hear it
              </button>
              {activePlacementContext.length > 0 && (
                <div className="flex justify-center">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-xs text-[var(--ink-muted)]">
                    <span lang="zh-Hans">例词</span>:{' '}
                    <span lang="zh-Hans" className="font-hanzi text-[var(--ink)]">
                      {activePlacementContext.slice(0, 2).join(' · ')}
                    </span>
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5" role="group" aria-label="Placement options">
              {activePlacementItem.options.map((opt, idx) => (
                <button
                  key={opt}
                  type="button"
                  data-placement-option={idx}
                  onClick={() => selectPlacementOption(opt)}
                  className="w-full flex items-center gap-3 text-left px-4 py-3 min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--seal)] hover:bg-[var(--surface-muted)] transition-colors"
                >
                  <span className="w-6 h-6 shrink-0 rounded-full border border-[var(--border)] flex items-center justify-center text-xs font-mono font-semibold text-[var(--ink-muted)]">
                    {idx + 1}
                  </span>
                  <span className="text-sm leading-snug">{opt}</span>
                </button>
              ))}
              <button
                type="button"
                data-placement-unsure
                onClick={() => selectPlacementOption(UNSURE_ANSWER)}
                className="w-full flex items-center gap-3 text-left px-4 py-3 min-h-11 rounded-xl border border-dashed border-[var(--amber)] bg-[var(--amber-soft)]/50 hover:bg-[var(--amber-soft)] transition-colors"
              >
                <span className="w-6 h-6 shrink-0 rounded-full border border-[var(--amber)] flex items-center justify-center text-xs font-mono font-semibold text-[var(--amber-text)]">
                  0
                </span>
                <span className="text-sm font-semibold text-[var(--amber-text)]">
                  Unsure / Need Review
                </span>
                <span className="ml-auto text-xs font-mono text-[var(--ink-muted)]">U</span>
              </button>
            </div>

            <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
              <button
                type="button"
                disabled={placementIndex === 0}
                onClick={() => setPlacementIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 min-h-11 px-2 disabled:opacity-40"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Previous
              </button>
              <span className="hidden fine-pointer:inline">Keys 1–4 choose · 0 / U = unsure</span>
            </div>
          </div>
        ) : null)}

      {/* ============================ RAPID FLASH-CHECK ============================ */}
      {viewMode === 'flash' && (
        <div className="space-y-3">
          {/* Shared Lesson Filter bar inside Flash-Check */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
              <span className="font-semibold whitespace-nowrap">Book 5 Lesson Filter</span>
              <select
                aria-label="Flash-Check lesson filter"
                value={lessonFilter}
                onChange={(e) => setLessonFilter(e.target.value)}
                className="px-3 py-2 min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink)]"
              >
                <option value="all">All Lessons</option>
                {LESSON_CHAR_SETS.map((lesson) => (
                  <option key={lesson.id} value={lesson.id}>
                    {lesson.label}
                  </option>
                ))}
              </select>
            </label>
            {flashSession && flashSession.chars.length > 0 && (
              <span className="text-xs font-mono text-[var(--ink-muted)] tabular-nums">
                Completed {formatCount(flashSession.cursor)} / {formatCount(flashSession.chars.length)}
              </span>
            )}
          </div>

          {flashDone && flashSession ? (
            <div className="max-w-lg mx-auto rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-8 text-center space-y-4 shadow-xs">
              <CheckCircle2 className="w-8 h-8 text-[var(--jade-text)] mx-auto" />
              <h2 className="text-lg font-bold">Flash-Check Session Complete</h2>
              <p className="text-xs text-[var(--ink-muted)]">
                Triaged all <strong>{formatCount(flashSession.chars.length)}</strong> characters:{' '}
                <strong className="text-[var(--jade-text)]">
                  {formatCount(flashSession.knownMarked)} Known
                </strong>{' '}
                ·{' '}
                <strong className="text-[var(--amber-text)]">
                  {formatCount(flashSession.reviewMarked)} Need Review (enrolled in FSRS)
                </strong>
                .
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setFlashSession(buildFrozenFlashSession())}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Start Another Pass
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold"
                >
                  <Grid className="w-3.5 h-3.5" />
                  Inspect in Catalog Grid
                </button>
              </div>
            </div>
          ) : activeFlashCard && flashSession ? (
            (() => {
              const flashMeta = getBook1To4Lesson(activeFlashCard.book, activeFlashCard.lesson);
              return (
                <div
                  key={activeFlashCard.char}
                  className="max-w-lg mx-auto rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-6 sm:p-8 text-center space-y-4 shadow-xs card-swap-enter editorial-sheet"
                >
                  <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
                    <span>
                      Book {activeFlashCard.book} · L{activeFlashCard.lesson}
                      {flashMeta ? ` 《${flashMeta.title}》` : ''}
                      {activeFlashCard.inUnits && activeFlashCard.inUnits.length > 0 && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-[var(--seal-soft)] text-[var(--seal-text)] font-semibold">
                          In Book 5 ({activeFlashCard.inUnits.map((u) => `U${u}`).join(', ')})
                        </span>
                      )}
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatCount(flashSession.cursor + 1)} /{' '}
                      {formatCount(flashSession.chars.length)}
                    </span>
                  </div>

                  <div className="h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                    <div
                      className="h-full w-full origin-left rounded-full bg-[var(--jade-fill)] transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none"
                      style={{
                        transform: `scaleX(${Math.max(
                          0,
                          Math.min(1, flashSession.cursor / Math.max(1, flashSession.chars.length))
                        )})`,
                      }}
                    />
                  </div>

                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => setContextHints((v) => !v)}
                      aria-pressed={contextHints}
                      data-context-hints
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-11 rounded-xl border text-xs font-semibold transition-colors ${
                        contextHints
                          ? 'bg-[var(--amber-soft)] border-[var(--amber)]/60 text-[var(--amber-text)]'
                          : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
                      }`}
                    >
                      <Lightbulb className="w-3.5 h-3.5" />
                      Context Hints <span className="hidden fine-pointer:inline">[C]</span> ·{' '}
                      {contextHints ? 'On' : 'Off'}
                    </button>
                  </div>

                  <div lang="zh-Hans" className="font-hanzi text-7xl font-bold py-2">
                    <ToneColoredWord
                      text={activeFlashCard.char}
                      tones={[activeFlashCard.tone]}
                      enabled={settings.toneColors && peekPinyin}
                    />
                  </div>

                  {contextHints &&
                    activeContext &&
                    (activeContext.isPolyphone || activeContext.compounds.length > 0) && (
                      <div className="space-y-2" data-flash-context>
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                          {activeContext.isPolyphone && (
                            <span
                              data-polyphone-badge
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--amber-soft)] border border-[var(--amber)] text-xs font-bold text-[var(--amber-text)]"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              <span lang="zh-Hans">多音字</span>
                            </span>
                          )}
                          {activeContext.compounds.length > 0 && (
                            <>
                              <span lang="zh-Hans" className="text-xs text-[var(--ink-muted)]">
                                例词:
                              </span>
                              {activeContext.compounds.map((comp) => (
                                <span
                                  key={comp}
                                  lang="zh-Hans"
                                  className="px-2.5 py-1 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] font-hanzi text-sm"
                                >
                                  {comp}
                                </span>
                              ))}
                            </>
                          )}
                        </div>
                        {activeContext.isPolyphone &&
                          peekPinyin &&
                          (activeContext.polyphoneReadings?.length ?? 0) > 0 && (
                            <div
                              className="flex flex-wrap items-center justify-center gap-1.5"
                              data-polyphone-readings
                            >
                              {activeContext.polyphoneReadings!.map((reading) => (
                                <span
                                  key={reading.pinyin}
                                  className="px-2.5 py-1 rounded-lg bg-[var(--amber-soft)] border border-[var(--amber)]/40 text-xs"
                                >
                                  <span className="font-mono font-semibold text-[var(--amber-text)]">
                                    {reading.pinyin}
                                  </span>
                                  <span className="text-[var(--ink-muted)]"> · </span>
                                  <span lang="zh-Hans" className="font-hanzi">
                                    {reading.sample}
                                  </span>
                                </span>
                              ))}
                            </div>
                          )}
                      </div>
                    )}

                  {peekPinyin ? (
                    <div className="space-y-1">
                      <div className="font-mono text-lg font-semibold text-[var(--seal-text)]">
                        {activeFlashCard.pinyin}
                        {activeFlashCard.traditional && (
                          <span lang="zh-Hant" className="ml-2 text-sm text-[var(--ink-muted)] font-hanzi">
                            (繁: {activeFlashCard.traditional})
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-[var(--ink-muted)]">{activeFlashCard.gloss}</div>
                      {flashMeta?.keySentence && (
                        <div lang="zh-Hans" className="text-xs text-[var(--ink-muted)] pt-1 font-hanzi">
                          From 《{flashMeta.title}》: {flashMeta.keySentence}
                        </div>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setPeekPinyin(true);
                        playMandarinAudio({ text: activeFlashCard.char, voice: settings.voiceGender });
                      }}
                      className="inline-flex items-center gap-1.5 min-h-11 px-3.5 py-1.5 rounded-xl bg-[var(--surface-muted)] text-xs font-medium"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Peek Pinyin &amp; Audio{' '}
                      <span className="hidden fine-pointer:inline">[Space]</span>
                    </button>
                  )}

                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => void handleFlashMark(activeFlashCard.char, 'needs-review')}
                      className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-3 rounded-xl bg-[var(--amber-soft)] border border-[var(--amber)] text-[var(--amber-text)] text-xs font-bold"
                    >
                      <AlertTriangle className="w-4 h-4" />
                      Need Pinyin + FSRS <span className="hidden fine-pointer:inline">[R]</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleFlashMark(activeFlashCard.char, 'known')}
                      className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-3 rounded-xl bg-[var(--jade-soft)] border border-[var(--jade)] text-[var(--jade-text)] text-xs font-bold"
                    >
                      <Check className="w-4 h-4" />
                      I Know This <span className="hidden fine-pointer:inline">[K]</span>
                    </button>
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-8 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-[var(--jade-text)] mx-auto" />
              <p className="text-sm font-semibold">No matching characters in this filter.</p>
            </div>
          )}
        </div>
      )}

      {/* ============================ CATALOG GRID ============================ */}
      {viewMode === 'grid' && (
        <div className="@container space-y-3">
          {/* Search + lesson filter */}
          <div className="flex flex-wrap items-center gap-2 justify-between">
            <label htmlFor="diagnostic-search" className="sr-only">
              Search Hanzi, Pinyin, or English gloss
            </label>
            <input
              id="diagnostic-search"
              type="search"
              inputMode="search"
              enterKeyHint="search"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Hanzi, Pinyin, or English gloss..."
              className="w-full sm:w-72 px-3.5 py-2 min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--surface)]"
            />
            <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
              <span className="font-semibold whitespace-nowrap">Book 5 Lesson Prereq Filter</span>
              <select
                data-lesson-filter
                aria-label="Book 5 Lesson Prereq Filter"
                value={lessonFilter}
                onChange={(e) => setLessonFilter(e.target.value)}
                className="px-3 py-2 min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink)]"
              >
                <option value="all">All Lessons</option>
                {LESSON_CHAR_SETS.map((lesson) => (
                  <option key={lesson.id} value={lesson.id}>
                    {lesson.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {lessonFilter !== 'all' &&
            (() => {
              const preds = LESSON_CURRICULUM_BRIDGES[lessonFilter]?.predecessors ?? [];
              const predSummary = preds
                .map((p) => {
                  const meta = getBook1To4Lesson(p.book, p.lesson);
                  return `B${p.book}·L${p.lesson}${meta ? ` 《${meta.title}》` : ''}`;
                })
                .join(' · ');
              return (
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[var(--ink-muted)]">
                    {predSummary ? `Builds on ${predSummary}` : `Filtered to ${lessonFilter}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLessonFilter('all')}
                    className="inline-flex items-center min-h-[44px] px-2.5 rounded-lg text-[var(--accent-text)] font-semibold hover:bg-[var(--surface-muted)] transition-colors"
                  >
                    Clear lesson filter
                  </button>
                </div>
              );
            })()}

          {/* Quick Bulk-Mark Bar + Brush Mode */}
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                Quick Bulk-Mark
              </span>
              {[1, 2, 3, 4].map((book) => (
                <button
                  key={book}
                  type="button"
                  data-bulk-book={book}
                  onClick={() =>
                    void handleBulkKnownChars(BOOK_CHARS[book] ?? [], `Book ${book} Known`)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-11 rounded-xl bg-[var(--jade-soft)] border border-[var(--jade)]/50 text-xs font-semibold text-[var(--jade-text)] hover:bg-[var(--jade-soft)]/70"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Mark Book {book} Known
                </button>
              ))}
              <button
                type="button"
                data-bulk-filtered
                onClick={() =>
                  void handleBulkKnownChars(
                    gridChars.map((c) => c.char),
                    `Filtered (${formatCount(gridChars.length)}) Known`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-11 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs font-semibold hover:bg-[var(--border)]/50"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark Filtered ({formatCount(gridChars.length)}) Known
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-[var(--ink-muted)]">
                Brush Mode
              </span>
              <div className="inline-flex rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] p-0.5 gap-0.5">
                {BRUSH_MODES.map((m) => {
                  const Icon = m.icon;
                  const active = brushMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      data-brush-mode={m.id}
                      aria-pressed={active}
                      onClick={() => changeBrushMode(m.id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 min-h-11 rounded-lg text-xs font-semibold transition-colors ${
                        active
                          ? m.id === 'review'
                            ? 'bg-[var(--amber-fill)] text-white'
                            : m.id === 'known'
                              ? 'bg-[var(--jade-fill)] text-white'
                              : 'bg-[var(--ink)] text-[var(--bg)]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {m.label}
                    </button>
                  );
                })}
              </div>
              {brushMode !== 'click' && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-[var(--ink-muted)]">
                    Tap a character, drag sideways or with Apple Pencil to paint{' '}
                    {brushMode === 'review' ? 'Review (enrolls in FSRS)' : 'Known'} — vertical
                    swipe scrolls.
                  </span>
                  <button
                    type="button"
                    onClick={() => changeBrushMode('click')}
                    className="min-h-11 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-xs font-semibold text-[var(--ink)]"
                  >
                    Done Painting
                  </button>
                </div>
              )}
            </div>
          </div>

          <div
            className={`grid grid-cols-2 @[520px]:grid-cols-3 @[680px]:grid-cols-4 @[860px]:grid-cols-6 gap-2.5 ${
              brushMode !== 'click' ? 'select-none touch-pan-y' : ''
            }`}
            onPointerMove={handleGridPointerMove}
          >
            {gridChars.map((item) => {
              const st = statusMap.get(item.char) ?? 'unknown';
              const isDraft = draftChars.has(item.char);
              const painting = brushMode !== 'click';
              const tileMeta = getBook1To4Lesson(item.book, item.lesson);
              const tileTooltip = `Book ${item.book} · L${item.lesson}${
                tileMeta ? ` 《${tileMeta.title}》` : ''
              } — ${item.pinyin} (${item.gloss})`;
              return (
                <div
                  key={item.char}
                  data-prereq-char={item.char}
                  data-status={st}
                  title={tileTooltip}
                  onPointerDown={painting ? (e) => startBrush(item.char, e) : undefined}
                  onPointerEnter={painting ? () => draftEnter(item.char) : undefined}
                  className={`rounded-xl border p-3 flex flex-col justify-between gap-2 transition-shadow ${
                    painting ? 'cursor-crosshair' : ''
                  } ${
                    st === 'known'
                      ? 'bg-[var(--jade-soft)]/50 border-[var(--jade)]/40'
                      : st === 'needs-review'
                        ? 'bg-[var(--amber-soft)]/60 border-[var(--amber)]/50'
                        : 'bg-[var(--surface)] border-[var(--border)]'
                  } ${
                    isDraft
                      ? brushMode === 'review'
                        ? 'ring-2 ring-[var(--amber-fill)] bg-[var(--amber-soft)]'
                        : 'ring-2 ring-[var(--jade-fill)] bg-[var(--jade-soft)]'
                      : ''
                  }`}
                >
                  <div className={painting ? 'pointer-events-none' : ''}>
                    <div className="flex items-start justify-between">
                      <button
                        type="button"
                        onClick={() =>
                          playMandarinAudio({ text: item.char, voice: settings.voiceGender })
                        }
                        className="min-w-[44px] min-h-[44px] flex flex-col justify-center text-left"
                        aria-label={`Hear ${item.char}, ${item.pinyin}, Book ${item.book} Lesson ${item.lesson}`}
                      >
                        <span lang="zh-Hans" className="font-hanzi text-2xl font-bold">
                          {item.char}
                        </span>
                        <span className="block text-xs font-mono text-[var(--seal-text)]">
                          {item.pinyin}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          playMandarinAudio({ text: item.char, voice: settings.voiceGender })
                        }
                        className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 inline-flex items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]"
                        aria-label={`Speak ${item.char}`}
                      >
                        <Volume2 className="w-3 h-3" />
                      </button>
                    </div>
                    <span className="mt-1.5 inline-block px-1.5 py-0.5 rounded bg-[var(--surface-muted)] text-[0.6875rem] font-mono text-[var(--ink-muted)] shrink-0">
                      B{item.book}·L{item.lesson}
                    </span>

                    <div
                      className="text-[0.6875rem] text-[var(--ink-muted)] leading-snug break-words mt-2"
                      title={item.gloss}
                    >
                      {item.gloss}
                    </div>

                    <div className="grid grid-cols-2 gap-1 pt-2">
                      <button
                        type="button"
                        onClick={() => void handleGridMark(item.char, 'known')}
                        className={`min-h-[44px] py-2 rounded text-[0.6875rem] font-semibold ${
                          st === 'known'
                            ? 'bg-[var(--jade-fill)] text-white'
                            : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                        }`}
                      >
                        Known
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleGridMark(item.char, 'needs-review')}
                        className={`min-h-[44px] py-2 rounded text-[0.6875rem] font-semibold ${
                          st === 'needs-review'
                            ? 'bg-[var(--amber-fill)] text-white'
                            : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                        }`}
                      >
                        Review
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {gridChars.length === 0 && (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-8 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-[var(--jade-text)] mx-auto" />
              <p className="text-sm font-semibold">No matching characters in this filter.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
