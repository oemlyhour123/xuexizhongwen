import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  Lightbulb,
  MousePointerClick,
  Paintbrush,
  Pencil,
  RotateCcw,
  Search,
  Undo2,
  Volume2,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { BookSeriesShelf, type BookShelfProgress } from '../components/BookSeriesShelf.tsx';
import { SealStamp } from '../components/SealStamp.tsx';
import { ToneColoredWord } from '../components/ToneText.tsx';
import {
  Button,
  DisclosureRow,
  EmptyState,
  IconButton,
  InlineNotice,
  PageHeader,
  ProgressLine,
  SectionHeader,
  SegmentedControl,
  StudyExpression,
  StudySurface,
  TextInput,
  type SegmentedOption,
} from '../components/ui/index.ts';
import {
  getBookIdFromNumber,
  ZHONGWEN_BOOK_VOLUMES,
  type ZhongwenBookNumber,
} from '../data/bookCatalog.ts';
import {
  ALL_LESSONS,
  PREREQS_CATALOG,
  UNIQUE_PREREQ_CATALOG,
  resolveCharacterLexemeId,
} from '../data/curriculum.ts';
import {
  getBook1To4Lesson,
  getLessonBridgeStats,
  LESSON_CURRICULUM_BRIDGES,
  type PrereqStatus,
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
import { computePlacementRecommendation } from '../lib/placementRecommendation.ts';
import {
  buildPlacementTest,
  buildPlacementUpdates,
  createPlacementSeed,
  scorePlacementTest,
  type PlacementBook,
} from '../lib/placementTest.ts';
import { getPrereqContext } from '../lib/prereqContext.ts';
import { isShortcutBlocked } from '../lib/shortcutGuard.ts';
import {
  isFoundationBook,
  parseCanonicalLessonId,
} from '../lib/studyContext.ts';
import type { BookId, BookNumber, PrereqChar } from '../types/curriculum.ts';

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

const UNSURE_ANSWER = '__unsure__';
const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;
const EMPTY_PREREQ_MAP = new Map<string, PrereqStatus>();
const FOUNDATION_LESSON_ID_RE = /^b([1-4])-lesson-(\d+)$/i;
const BOOK5_LESSON_ID_RE = /^lesson-(\d+)$/i;

interface ScopedLessonFilter {
  kind: 'foundation' | 'book5';
  bookId: BookId;
  bookNumber: BookNumber;
  lessonNumber: number;
  canonicalLessonId: string;
}

function parseScopedLessonFilter(
  rawFilter: string | undefined,
  activeBookId?: BookId
): ScopedLessonFilter | null {
  if (!rawFilter || rawFilter === 'all') return null;
  const trimmed = rawFilter.trim();
  if (FOUNDATION_LESSON_ID_RE.test(trimmed)) {
    const parsed = parseCanonicalLessonId(trimmed);
    return {
      kind: 'foundation',
      bookId: parsed.bookId,
      bookNumber: parsed.bookNumber,
      lessonNumber: parsed.lessonNumber,
      canonicalLessonId: parsed.canonicalLessonId,
    };
  }
  if (BOOK5_LESSON_ID_RE.test(trimmed)) {
    if (activeBookId && isFoundationBook(activeBookId)) {
      const parsed = parseCanonicalLessonId(trimmed, activeBookId);
      return {
        kind: 'foundation',
        bookId: parsed.bookId,
        bookNumber: parsed.bookNumber,
        lessonNumber: parsed.lessonNumber,
        canonicalLessonId: parsed.canonicalLessonId,
      };
    }
    const parsed = parseCanonicalLessonId(trimmed, 'b5');
    return {
      kind: 'book5',
      bookId: 'b5',
      bookNumber: 5,
      lessonNumber: parsed.lessonNumber,
      canonicalLessonId: parsed.canonicalLessonId,
    };
  }
  return null;
}

function getFoundationLessonEntries(bookNumber: 1 | 2 | 3 | 4, lessonNumber: number): PrereqChar[] {
  const seen = new Set<string>();
  const out: PrereqChar[] = [];
  for (const item of PREREQS_CATALOG) {
    if (item.book !== bookNumber || item.lesson !== lessonNumber) continue;
    if (seen.has(item.char)) continue;
    seen.add(item.char);
    out.push(item);
  }
  return out;
}

const MODE_OPTIONS: readonly SegmentedOption<DiagnosticMode>[] = [
  { id: 'placement', label: 'Placement', ariaLabel: 'Placement diagnostic' },
  { id: 'flash', label: 'Flash-Check', ariaLabel: 'Rapid Flash-Check' },
  { id: 'grid', label: 'Catalog', ariaLabel: 'Prerequisite Catalog' },
];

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
  const seen: Record<number, Set<string>> = {
    1: new Set(),
    2: new Set(),
    3: new Set(),
    4: new Set(),
  };
  for (const item of PREREQS_CATALOG) {
    if (seen[item.book].has(item.char)) continue;
    seen[item.book].add(item.char);
    map[item.book].push(item.char);
  }
  return map;
})();

const BOOK_ENTRIES: Record<1 | 2 | 3 | 4, PrereqChar[]> = (() => {
  const map: Record<1 | 2 | 3 | 4, PrereqChar[]> = { 1: [], 2: [], 3: [], 4: [] };
  const seen: Record<1 | 2 | 3 | 4, Set<string>> = {
    1: new Set(),
    2: new Set(),
    3: new Set(),
    4: new Set(),
  };
  for (const item of PREREQS_CATALOG) {
    const book = item.book as 1 | 2 | 3 | 4;
    if (seen[book].has(item.char)) continue;
    seen[book].add(item.char);
    map[book].push(item);
  }
  return map;
})();

const PREREQ_BY_CHAR = new Map(UNIQUE_PREREQ_CATALOG.map((item) => [item.char, item]));

/** Canonical Book 5 bridge prerequisite characters unified with Dashboard (getLessonBridgeStats). */
const LESSON_CHAR_SETS: Array<{
  id: string;
  label: string;
  chars: Set<string>;
}> = ALL_LESSONS.map((lesson) => ({
  id: lesson.id,
  label: `L${lesson.number} · ${lesson.title}`,
  chars: new Set(getLessonBridgeStats(lesson.id, EMPTY_PREREQ_MAP).uniqueB14Chars),
}));

interface UndoBulkState {
  label: string;
  affectedChars: string[];
  priorRecords: PrereqStatusRecord[];
  createdLexemeIds: string[];
  appliedAt?: string;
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
  activeBookId?: BookId;
  initialLessonFilter?: string;
  returnToLessonId?: string;
  onSelectBook?: (bookId: BookId, lessonNumber?: number) => void;
  onReturnToLesson?: (lessonId: string) => void;
  onReturnToBookLesson?: (bookId: BookId, lessonNumber: number) => void;
  onOpenQuiz?: (quizId: string) => void;
  onOpenQuizBook?: (book: 1 | 2 | 3 | 4) => void;
}

export function DiagnosticPage({
  prereqs,
  settings,
  onRefreshData,
  activeBookId,
  initialLessonFilter,
  returnToLessonId,
  onSelectBook,
  onReturnToLesson,
  onReturnToBookLesson,
  onOpenQuiz,
  onOpenQuizBook,
}: DiagnosticPageProps) {
  // ---------------- shared ----------------
  const initialScoped = parseScopedLessonFilter(initialLessonFilter, activeBookId);
  const [viewMode, setViewMode] = useState<DiagnosticMode>(
    initialScoped ? 'grid' : 'placement'
  );
  const [filter, setFilter] = useState<FilterMode>(
    initialScoped?.kind === 'foundation'
      ? (`book${initialScoped.bookNumber}` as FilterMode)
      : 'book5'
  );
  const [lessonFilter, setLessonFilter] = useState<string>(
    initialScoped ? initialScoped.canonicalLessonId : 'all'
  );
  const [undoState, setUndoState] = useState<UndoBulkState | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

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
    const scoped = parseScopedLessonFilter(initialLessonFilter, activeBookId);
    if (scoped) {
      setViewMode('grid');
      setFilter(
        scoped.kind === 'foundation'
          ? (`book${scoped.bookNumber}` as FilterMode)
          : 'book5'
      );
      setLessonFilter(scoped.canonicalLessonId);
    }
  }, [initialLessonFilter, activeBookId]);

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

  const activeScopedLesson = useMemo(
    () => parseScopedLessonFilter(lessonFilter, activeBookId),
    [lessonFilter, activeBookId]
  );

  // Shared filtered list used by BOTH Grid and Flash-Check (including Book 5 & Foundation lessonFilter!)
  const filteredChars = useMemo(() => {
    const q = search.trim().toLowerCase();

    let source: PrereqChar[];
    if (activeScopedLesson?.kind === 'foundation') {
      source = getFoundationLessonEntries(
        activeScopedLesson.bookNumber as 1 | 2 | 3 | 4,
        activeScopedLesson.lessonNumber
      );
    } else if (
      lessonFilter === 'all' &&
      (filter === 'book1' || filter === 'book2' || filter === 'book3' || filter === 'book4')
    ) {
      source = BOOK_ENTRIES[Number(filter.slice(4)) as 1 | 2 | 3 | 4];
    } else {
      source = UNIQUE_PREREQ_CATALOG;
    }

    const book5LessonSet =
      activeScopedLesson?.kind === 'book5'
        ? LESSON_CHAR_SETS.find((l) => l.id === activeScopedLesson.canonicalLessonId)?.chars
        : undefined;

    return source.filter((item) => {
      const st = statusMap.get(item.char) ?? 'unknown';
      if (activeScopedLesson?.kind === 'foundation') {
        if (filter === 'flagged' && st !== 'needs-review') return false;
      } else {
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
        if (book5LessonSet && !book5LessonSet.has(item.char)) return false;
      }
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
  }, [activeScopedLesson, filter, lessonFilter, search, statusMap]);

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
      setSaveError(null);
      try {
        const result = await applyBulkPrereqUpdates(
          uniqueChars.map((char) => ({ char, status }))
        );
        setUndoState({
          label,
          affectedChars: result.affectedChars,
          priorRecords: result.priorRecords,
          createdLexemeIds: result.createdLexemeIds,
          appliedAt: result.appliedAt,
          at: Date.now(),
        });
        onRefreshData();
      } catch (err) {
        setSaveError(
          err instanceof Error
            ? `Could not save update: ${err.message}`
            : 'Could not save bulk prerequisite update. Please try again.'
        );
      }
    },
    [onRefreshData]
  );

  const handleUndo = async () => {
    if (!undoState) return;
    setSaveError(null);
    try {
      await undoBulkPrereqUpdates(
        undoState.affectedChars,
        undoState.priorRecords,
        undoState.createdLexemeIds,
        undoState.appliedAt
      );
      setUndoState(null);
      setPlacementApplied(null);
      onRefreshData();
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? `Could not undo last update: ${err.message}`
          : 'Could not undo the last bulk update. Please try again.'
      );
    }
  };

  const handleBulkKnownChars = async (chars: string[], label: string) => {
    await applyBulkStatus(chars, 'known', label);
  };

  const handleGridMark = async (char: string, status: PrereqKnowledgeStatus) => {
    setSaveError(null);
    try {
      await setPrereqKnowledge(char, status);
      onRefreshData();
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? `Could not update ${char}: ${err.message}`
          : `Could not update ${char}. Please try again.`
      );
    }
  };

  const handleFlashMark = useCallback(
    async (char: string, status: PrereqKnowledgeStatus) => {
      setSaveError(null);
      try {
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
      } catch (err) {
        setSaveError(
          err instanceof Error
            ? `Could not save ${char}: ${err.message}`
            : `Could not save status for ${char}. Please try again.`
        );
      }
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
        playMandarinAudio({
          text: activeFlashCard.char,
          voice: settings.voiceGender,
          expectedPinyin: activeFlashCard.pinyin,
          tones: [activeFlashCard.tone],
          lexemeId: resolveCharacterLexemeId(activeFlashCard.char),
          preferNeural: true,
          strictCompleteWord: true,
        });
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

  const placementRecommendation = useMemo(
    () => computePlacementRecommendation(placementResult),
    [placementResult]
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
    setSaveError(null);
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
    setSaveError(null);
    try {
      const txResult = await applyBulkPrereqUpdates(entries);
      setUndoState({
        label: `Placement profile (${formatCount(updates.knownChars.length)} known, ${formatCount(updates.reviewChars.length)} review)`,
        affectedChars: txResult.affectedChars,
        priorRecords: txResult.priorRecords,
        createdLexemeIds: txResult.createdLexemeIds,
        appliedAt: txResult.appliedAt,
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
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? `Could not apply placement profile: ${err.message}`
          : 'Could not apply placement profile. Please try again.'
      );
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

  const resetAllFilters = () => {
    setSearch('');
    setFilter('all');
    setLessonFilter('all');
  };

  // ---------------- derived summaries ----------------
  const knownCount = useMemo(
    () => UNIQUE_PREREQ_CATALOG.filter((c) => statusMap.get(c.char) === 'known').length,
    [statusMap]
  );
  const reviewCount = useMemo(
    () => UNIQUE_PREREQ_CATALOG.filter((c) => statusMap.get(c.char) === 'needs-review').length,
    [statusMap]
  );
  const book5Total = useMemo(
    () => UNIQUE_PREREQ_CATALOG.filter((c) => c.inBook5).length,
    []
  );
  const book5Cleared = useMemo(
    () =>
      UNIQUE_PREREQ_CATALOG.filter((c) => c.inBook5 && statusMap.get(c.char) === 'known').length,
    [statusMap]
  );
  const unitCounts = useMemo(
    () => ({
      1: UNIQUE_PREREQ_CATALOG.filter((c) => c.inUnits?.includes(1)).length,
      2: UNIQUE_PREREQ_CATALOG.filter((c) => c.inUnits?.includes(2)).length,
      3: UNIQUE_PREREQ_CATALOG.filter((c) => c.inUnits?.includes(3)).length,
      4: UNIQUE_PREREQ_CATALOG.filter((c) => c.inUnits?.includes(4)).length,
    }),
    []
  );

  const bookProgress = useMemo<Partial<Record<ZhongwenBookNumber, BookShelfProgress>>>(() => {
    const map: Partial<Record<ZhongwenBookNumber, BookShelfProgress>> = {};
    for (const vol of ZHONGWEN_BOOK_VOLUMES.slice(0, 4)) {
      const chars = BOOK_CHARS[vol.book] ?? [];
      const known = chars.filter((ch) => statusMap.get(ch) === 'known').length;
      const flagged = chars.filter((ch) => statusMap.get(ch) === 'needs-review').length;
      const pct = chars.length ? Math.round((known / chars.length) * 100) : 0;
      map[vol.book] = {
        completed: known,
        total: chars.length,
        metricLabel:
          flagged > 0
            ? `${formatCount(known)}/${formatCount(chars.length)} · ${pct}% · ${flagged} flagged`
            : `${formatCount(known)}/${formatCount(chars.length)} known · ${pct}%`,
      };
    }
    return map;
  }, [statusMap]);

  const activeSelectedBook =
    viewMode !== 'placement' && /^book[1-4]$/.test(filter)
      ? (Number(filter.slice(4)) as ZhongwenBookNumber)
      : undefined;

  const activePlacementItem = !placementDone ? placementItems[placementIndex] : undefined;
  const activePlacementContext = activePlacementItem
    ? activePlacementItem.contextWords.length > 0
      ? activePlacementItem.contextWords
      : getPrereqContext(activePlacementItem.char).compounds
    : [];

  const returnScoped = useMemo(
    () => parseScopedLessonFilter(returnToLessonId, activeBookId),
    [returnToLessonId, activeBookId]
  );

  const returnLessonMeta =
    returnScoped?.kind === 'book5'
      ? ALL_LESSONS.find((l) => l.id === returnScoped.canonicalLessonId)
      : undefined;

  const canReturnToLesson =
    (returnScoped?.kind === 'foundation' && Boolean(onReturnToBookLesson)) ||
    (returnScoped?.kind === 'book5' && Boolean(returnLessonMeta && onReturnToLesson));

  const returnButtonLabel =
    returnScoped?.kind === 'foundation'
      ? `Return to Book ${returnScoped.bookNumber} Lesson ${returnScoped.lessonNumber}`
      : returnLessonMeta
        ? `Return to Lesson ${returnLessonMeta.number}`
        : 'Return to lesson';

  const handleReturnNavigation = () => {
    if (returnScoped?.kind === 'foundation' && onReturnToBookLesson) {
      onReturnToBookLesson(returnScoped.bookId, returnScoped.lessonNumber);
    } else if (returnLessonMeta && onReturnToLesson) {
      onReturnToLesson(returnLessonMeta.id);
    }
  };

  const activeLessonMeta =
    activeScopedLesson?.kind === 'book5'
      ? ALL_LESSONS.find((l) => l.id === activeScopedLesson.canonicalLessonId)
      : undefined;

  const activeFoundationLessonMeta =
    activeScopedLesson?.kind === 'foundation'
      ? getBook1To4Lesson(
          activeScopedLesson.bookNumber as 1 | 2 | 3 | 4,
          activeScopedLesson.lessonNumber
        )
      : undefined;

  const foundationDropdownBook: (1 | 2 | 3 | 4) | null =
    activeScopedLesson?.kind === 'foundation'
      ? (activeScopedLesson.bookNumber as 1 | 2 | 3 | 4)
      : activeBookId && isFoundationBook(activeBookId)
        ? (Number(activeBookId.slice(1)) as 1 | 2 | 3 | 4)
        : null;

  const filterOptions: ReadonlyArray<{ id: FilterMode; label: string }> = [
    { id: 'book5', label: `Book 5 Prereqs (${formatCount(book5Total)})` },
    { id: 'unit1', label: `U1 (${formatCount(unitCounts[1])})` },
    { id: 'unit2', label: `U2 (${formatCount(unitCounts[2])})` },
    { id: 'unit3', label: `U3 (${formatCount(unitCounts[3])})` },
    { id: 'unit4', label: `U4 (${formatCount(unitCounts[4])})` },
    { id: 'book1', label: 'Book 1' },
    { id: 'book2', label: 'Book 2' },
    { id: 'book3', label: 'Book 3' },
    { id: 'book4', label: 'Book 4' },
    { id: 'flagged', label: `Flagged (${formatCount(reviewCount)})` },
    { id: 'all', label: `All (${formatCount(UNIQUE_PREREQ_CATALOG.length)})` },
  ];

  const handleShelfSelect = (book: ZhongwenBookNumber) => {
    setFilter(`book${book}` as FilterMode);
    if (
      activeScopedLesson?.kind === 'foundation' &&
      activeScopedLesson.bookNumber !== book
    ) {
      setLessonFilter('all');
    } else if (activeScopedLesson?.kind === 'book5') {
      setLessonFilter('all');
    }
    if (viewMode === 'placement') setViewMode('grid');
  };

  const handleLessonFilterChange = (nextValue: string) => {
    setLessonFilter(nextValue);
    const parsed = parseScopedLessonFilter(nextValue, activeBookId);
    if (parsed?.kind === 'foundation') {
      setFilter(`book${parsed.bookNumber}` as FilterMode);
    } else if (parsed?.kind === 'book5') {
      setFilter('book5');
    }
  };

  const handleScopeFilterClick = (nextFilter: FilterMode) => {
    setFilter(nextFilter);
    if (activeScopedLesson?.kind === 'foundation' && nextFilter !== 'flagged') {
      setLessonFilter('all');
    }
  };

  const hideStudyExpressionDuringPlacement =
    viewMode === 'placement' && !placementDone;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PageHeader
        eyebrow="Books 1–4 readiness"
        title="Foundations"
        description={
          <>
            Book 5 removes Pinyin on earlier characters. Mark characters <strong>Known</strong> to
            hide Pinyin in the reader, or <strong>Review</strong> to keep Pinyin visible and study
            them in FSRS.
          </>
        }
        meta={
          <div className="space-y-1.5">
            <span className="font-mono tabular-nums block">
              <strong className="text-[var(--jade-text)]">
                {formatCount(book5Cleared)}/{formatCount(book5Total)}
              </strong>{' '}
              Book 5 ready · {formatCount(knownCount)} known ·{' '}
              <span className={reviewCount > 0 ? 'text-[var(--amber-text)] font-medium' : ''}>
                {formatCount(reviewCount)} flagged
              </span>{' '}
              · {formatCount(PREREQS_CATALOG.length)} entries
            </span>
            {!hideStudyExpressionDuringPlacement && (
              <StudyExpression
                context="readiness-review"
                scriptMode={settings.scriptMode}
              />
            )}
          </div>
        }
        action={
          canReturnToLesson ? (
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<ArrowLeft className="w-4 h-4" />}
              onClick={handleReturnNavigation}
            >
              {returnButtonLabel}
            </Button>
          ) : undefined
        }
      />

      {/* Books 1–4 readiness shelf */}
      <section aria-label="Books 1 to 4 readiness" className="space-y-2">
        <BookSeriesShelf
          books={[1, 2, 3, 4]}
          selectedBook={activeSelectedBook}
          onSelectBook={handleShelfSelect}
          progressByBook={bookProgress}
          variant="cards"
          ariaLabel="Books 1 to 4 readiness volumes"
        />

        {(onOpenQuizBook || onOpenQuiz) && (
          <DisclosureRow
            title="Volume quizzes & mastery tests"
            subtitle="Jump directly to any Book 1–4 quiz set or final mastery test"
          >
            <div className="divide-y divide-[var(--divider)]">
              {ZHONGWEN_BOOK_VOLUMES.slice(0, 4).map((vol) => (
                <div
                  key={vol.book}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full shrink-0 self-center"
                      style={{ backgroundColor: `var(${vol.accentVar})` }}
                    />
                    <span
                      lang="zh-Hans"
                      className="font-songti text-base font-semibold"
                      style={{ color: `var(${vol.textVar})` }}
                    >
                      {vol.titleZh}
                    </span>
                    <span className="text-sm font-medium text-[var(--ink)]">{vol.titleEn}</span>
                    <span className="text-xs text-[var(--ink-muted)] truncate hidden sm:inline">
                      {vol.theme}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {onOpenQuizBook && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onOpenQuizBook(vol.book as 1 | 2 | 3 | 4)}
                      >
                        Quizzes (17)
                      </Button>
                    )}
                    {onOpenQuiz && (
                      <Button
                        variant="quiet"
                        size="sm"
                        onClick={() => onOpenQuiz(vol.masteryQuizId)}
                      >
                        Mastery Test
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </DisclosureRow>
        )}
      </section>

      {/* Primary Mode Switcher (Placement / Flash-Check / Catalog) */}
      <SegmentedControl
        options={MODE_OPTIONS}
        value={viewMode}
        onChange={setViewMode}
        ariaLabel="Foundations study mode"
        mode="underline"
        semantics="tabs"
      />

      {/* Contextual Error Alert */}
      {saveError && (
        <InlineNotice
          tone="danger"
          role="alert"
          title="Save failed"
          action={
            <IconButton label="Dismiss error message" onClick={() => setSaveError(null)}>
              <X className="w-4 h-4" />
            </IconButton>
          }
        >
          {saveError}
        </InlineNotice>
      )}

      {/* Undo banner (bulk / placement / brush updates) */}
      {undoState && (
        <div data-undo-banner className="toast-enter">
          <InlineNotice
            tone="warning"
            role="status"
            action={
              <div className="flex items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  data-undo-bulk
                  leadingIcon={<Undo2 className="w-4 h-4" />}
                  onClick={() => void handleUndo()}
                >
                  Undo last update
                </Button>
                <IconButton label="Dismiss undo banner" onClick={() => setUndoState(null)}>
                  <X className="w-4 h-4" />
                </IconButton>
              </div>
            }
          >
            <strong className="text-[var(--amber-text)]">
              {formatCount(undoState.affectedChars.length)} characters updated
            </strong>{' '}
            — {undoState.label}
          </InlineNotice>
        </div>
      )}

      {/* Shared Lesson Filter Banner (when active in Flash-Check or Catalog) */}
      {viewMode !== 'placement' && lessonFilter !== 'all' && (() => {
        const preds =
          activeScopedLesson?.kind === 'book5'
            ? LESSON_CURRICULUM_BRIDGES[activeScopedLesson.canonicalLessonId]?.predecessors ?? []
            : [];
        const predSummary = preds
          .map((p) => {
            const meta = getBook1To4Lesson(p.book, p.lesson);
            return `B${p.book}·L${p.lesson}${meta ? ` 《${meta.title}》` : ''}`;
          })
          .join(' · ');
        const canBannerReturnFoundation =
          activeScopedLesson?.kind === 'foundation' && Boolean(onReturnToBookLesson);
        return (
          <InlineNotice
            tone="info"
            action={
              <div className="flex flex-wrap items-center gap-2">
                {canReturnToLesson ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                    onClick={handleReturnNavigation}
                  >
                    {returnScoped?.kind === 'foundation'
                      ? `B${returnScoped.bookNumber} Lesson ${returnScoped.lessonNumber}`
                      : returnLessonMeta
                        ? `Lesson ${returnLessonMeta.number}`
                        : 'Return'}
                  </Button>
                ) : canBannerReturnFoundation && activeScopedLesson ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                    onClick={() =>
                      onReturnToBookLesson?.(
                        activeScopedLesson.bookId,
                        activeScopedLesson.lessonNumber
                      )
                    }
                  >
                    B{activeScopedLesson.bookNumber} Lesson {activeScopedLesson.lessonNumber}
                  </Button>
                ) : null}
                <Button variant="quiet" size="sm" onClick={() => setLessonFilter('all')}>
                  Clear lesson filter
                </Button>
              </div>
            }
          >
            {activeFoundationLessonMeta && activeScopedLesson?.kind === 'foundation' ? (
              <>
                Filtered to Book {activeScopedLesson.bookNumber} Lesson{' '}
                {activeScopedLesson.lessonNumber}{' '}
                <span lang="zh-Hans" className="font-hanzi font-medium">
                  《{activeFoundationLessonMeta.title}》
                </span>
                {' · '}
                {formatCount(filteredChars.length)} exact lesson character
                {filteredChars.length === 1 ? '' : 's'}
              </>
            ) : activeLessonMeta ? (
              <>
                Filtered to Lesson {activeLessonMeta.number}{' '}
                <span lang="zh-Hans" className="font-hanzi font-medium">
                  《{activeLessonMeta.title}》
                </span>
                {predSummary ? ` · Builds on ${predSummary}` : ''}
              </>
            ) : predSummary ? (
              `Builds on ${predSummary}`
            ) : (
              `Filtered to ${lessonFilter}`
            )}
          </InlineNotice>
        );
      })()}

      {/* ============================ PLACEMENT ============================ */}
      {viewMode === 'placement' &&
        (placementDone ? (
          <div className="max-w-3xl mx-auto space-y-5" data-placement-summary>
            <StudySurface elevated padding="lg" className="space-y-6">
              <SectionHeader
                title="Your readiness profile"
                description={`You answered ${placementResult.totalCorrect} of ${placementResult.totalItems} sampled items correctly. Volumes scoring 80% or higher are recommended as Known.`}
                action={
                  <div className="flex items-center gap-2">
                    {placementApplied && (
                      <SealStamp
                        label="已应用"
                        size="md"
                        variant="solid"
                        scriptMode={settings.scriptMode}
                        ariaLabel="Placement profile applied"
                        animate
                      />
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      leadingIcon={<RotateCcw className="w-3.5 h-3.5" />}
                      onClick={resetPlacement}
                    >
                      Retake (fresh sample)
                    </Button>
                  </div>
                }
              />

              {/* Transparent Starting-Volume Recommendation Card */}
              <div
                data-placement-recommendation={placementRecommendation.suggestedBookId}
                className="rounded-[14px] border border-[var(--border)] bg-[var(--surface-muted)] p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs font-semibold text-[var(--seal-text)]">
                      Suggested starting volume
                    </div>
                    <h3 className="text-base sm:text-lg font-semibold text-[var(--ink)] leading-snug">
                      {placementRecommendation.headline}
                    </h3>
                    <p className="text-sm text-[var(--ink-secondary-text)] leading-relaxed">
                      {placementRecommendation.rationale}
                    </p>
                  </div>
                  {onSelectBook && (
                    <Button
                      variant="primary"
                      size="md"
                      data-start-suggested-book={placementRecommendation.suggestedBookId}
                      onClick={() => onSelectBook(placementRecommendation.suggestedBookId, 1)}
                      className="shrink-0"
                    >
                      Start suggested Book {placementRecommendation.suggestedBook}
                    </Button>
                  )}
                </div>

                <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                  {placementRecommendation.caveat}
                </p>

                {onSelectBook && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--divider)]">
                    <span className="text-xs text-[var(--ink-muted)] mr-1">
                      Or choose another volume:
                    </span>
                    {([1, 2, 3, 4, 5] as const).map((bookNum) => {
                      const targetId = getBookIdFromNumber(bookNum);
                      const isSuggested = bookNum === placementRecommendation.suggestedBook;
                      return (
                        <Button
                          key={bookNum}
                          variant={isSuggested ? 'secondary' : 'quiet'}
                          size="sm"
                          onClick={() => onSelectBook(targetId, 1)}
                        >
                          Book {bookNum}
                        </Button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Four readiness rows */}
              <div className="divide-y divide-[var(--divider)] border-y border-[var(--divider)]">
                {placementResult.books.map((b) => {
                  const checked = placementSelectedBooks.includes(b.book);
                  return (
                    <div
                      key={b.book}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center gap-3"
                    >
                      <label className="flex items-center gap-3 min-h-[44px] py-1 min-w-[180px] cursor-pointer">
                        <span
                          aria-hidden="true"
                          className="w-1 h-7 rounded-full shrink-0"
                          style={{ backgroundColor: `var(--book-${b.book})` }}
                        />
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePlacementBook(b.book)}
                          data-placement-book={b.book}
                          className="w-4 h-4 accent-[var(--jade-fill)] shrink-0"
                        />
                        <span className="text-sm font-semibold text-[var(--ink)]">
                          Book {b.book}
                        </span>
                        {b.recommendedKnown && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--jade-text)]">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            ≥80%
                          </span>
                        )}
                      </label>

                      <div className="flex-1 min-w-0">
                        <ProgressLine
                          value={b.pct}
                          max={100}
                          label={`Book ${b.book} readiness`}
                          colorVar={b.recommendedKnown ? '--jade-fill' : '--amber-fill'}
                          size="normal"
                        />
                      </div>

                      <div className="font-mono text-xs font-semibold tabular-nums text-[var(--ink)] sm:w-28 sm:text-right">
                        {b.correct}/{b.total} · {b.pct}%
                      </div>

                      {(onOpenQuizBook || onOpenQuiz) && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {onOpenQuizBook && (
                            <Button
                              variant="quiet"
                              size="sm"
                              onClick={() => onOpenQuizBook(b.book)}
                            >
                              Quizzes
                            </Button>
                          )}
                          {onOpenQuiz && (
                            <Button
                              variant="quiet"
                              size="sm"
                              onClick={() => onOpenQuiz(`b${b.book}-final-test`)}
                            >
                              Mastery Test
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Explicit explanation of inferred readiness + preserve flagged toggle */}
              <div className="space-y-3">
                <p className="text-sm text-[var(--ink-secondary-text)] leading-[var(--leading-body)]">
                  Selecting a volume applies <strong>inferred readiness</strong> to all characters in
                  that book beyond the directly tested sample. Missed items are always flagged for
                  review and enrolled in FSRS.
                </p>

                <label className="min-h-[44px] inline-flex items-center gap-2.5 text-sm text-[var(--ink)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={preserveFlaggedOnPlacement}
                    onChange={(e) => setPreserveFlaggedOnPlacement(e.target.checked)}
                    className="w-4 h-4 accent-[var(--amber-fill)] shrink-0"
                  />
                  <span>
                    Preserve my existing manually flagged <strong>Need Review</strong> characters
                    (recommended)
                  </span>
                </label>

                <div className="rounded-[12px] bg-[var(--surface-muted)] px-4 py-3 text-sm text-[var(--ink-secondary-text)] space-y-1">
                  <div>
                    Preview:{' '}
                    <strong className="text-[var(--ink)]">
                      {formatCount(placementUpdates.knownChars.length)}
                    </strong>{' '}
                    Known (
                    <strong className="text-[var(--ink)]">
                      {formatCount(placementUpdates.directlyTestedKnownChars.length)}
                    </strong>{' '}
                    directly tested +{' '}
                    <strong className="text-[var(--ink)]">
                      {formatCount(placementUpdates.inferredKnownChars.length)}
                    </strong>{' '}
                    inferred) ·{' '}
                    <strong className="text-[var(--amber-text)]">
                      {formatCount(placementUpdates.reviewChars.length)}
                    </strong>{' '}
                    flagged for Review (FSRS).
                  </div>
                  {placementUpdates.preservedFlaggedChars.length > 0 && (
                    <div className="text-xs font-medium text-[var(--amber-text)]">
                      Keeping {formatCount(placementUpdates.preservedFlaggedChars.length)} previously
                      flagged character
                      {placementUpdates.preservedFlaggedChars.length === 1 ? '' : 's'} untouched.
                    </div>
                  )}
                </div>
              </div>

              {placementApplied && (
                <InlineNotice tone="success" role="status">
                  {placementApplied}
                </InlineNotice>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <Button
                  variant="primary"
                  size="md"
                  data-apply-placement
                  busy={applyingPlacement}
                  busyLabel="Applying…"
                  leadingIcon={<CheckCheck className="w-4 h-4" />}
                  onClick={() => void handleApplyPlacement()}
                  disabled={
                    placementUpdates.knownChars.length === 0 &&
                    placementUpdates.reviewChars.length === 0
                  }
                >
                  Apply Placement Profile
                </Button>
                <Button
                  variant="secondary"
                  size="md"
                  leadingIcon={<RotateCcw className="w-4 h-4" />}
                  onClick={resetPlacement}
                >
                  Retake Placement
                </Button>
                {undoState && (
                  <Button
                    variant="quiet"
                    size="md"
                    leadingIcon={<Undo2 className="w-4 h-4" />}
                    onClick={() => void handleUndo()}
                  >
                    Undo last update
                  </Button>
                )}
              </div>
            </StudySurface>
          </div>
        ) : activePlacementItem ? (
          <div className="max-w-xl mx-auto">
            <StudySurface
              key={activePlacementItem.char}
              elevated
              padding="lg"
              className="space-y-6 card-swap-enter"
              data-placement-char={activePlacementItem.char}
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-[var(--ink-muted)]">
                  <span>
                    <strong className="text-[var(--ink)] font-medium">3-minute placement</strong>
                    {' · '}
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
                  <span
                    className="font-mono font-semibold tabular-nums text-[var(--ink)]"
                    data-placement-progress
                  >
                    Question {String(placementIndex + 1).padStart(2, '0')} of{' '}
                    {placementItems.length}
                  </span>
                </div>
                <ProgressLine
                  value={placementIndex}
                  max={placementItems.length}
                  label="Placement diagnostic progress"
                  colorVar="--seal-fill"
                  size="normal"
                />
              </div>

              <div className="text-center space-y-3 py-2">
                <div
                  lang="zh-Hans"
                  className="font-kaiti text-[clamp(4.5rem,10vw,6rem)] font-semibold leading-none text-[var(--ink)]"
                >
                  {activePlacementItem.char}
                </div>
                <div className="flex flex-col items-center gap-2.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<Volume2 className="w-4 h-4" />}
                    onClick={() =>
                      playMandarinAudio({
                        text: activePlacementItem.char,
                        voice: settings.voiceGender,
                        expectedPinyin: activePlacementItem.pinyin,
                        lexemeId: resolveCharacterLexemeId(activePlacementItem.char),
                        preferNeural: true,
                        strictCompleteWord: true,
                      })
                    }
                  >
                    Listen
                  </Button>
                  {activePlacementContext.length > 0 && (
                    <p className="text-xs text-[var(--ink-muted)]">
                      <span lang="zh-Hans">例词</span>:{' '}
                      <span lang="zh-Hans" className="font-hanzi text-sm text-[var(--ink)]">
                        {activePlacementContext.slice(0, 2).join(' · ')}
                      </span>
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-2.5" role="group" aria-label="Placement options">
                {activePlacementItem.options.map((opt, idx) => (
                  <button
                    key={opt}
                    type="button"
                    data-placement-option={idx}
                    onClick={() => selectPlacementOption(opt)}
                    className="w-full min-h-[48px] flex items-center gap-3.5 text-left px-4 py-3 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)] hover:bg-[var(--surface-muted)] cursor-pointer transition-[border-color,background-color] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                  >
                    <span className="w-7 h-7 shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] flex items-center justify-center text-xs font-mono font-semibold text-[var(--ink-muted)]">
                      {OPTION_LETTERS[idx] ?? idx + 1}
                    </span>
                    <span className="text-sm sm:text-[0.9375rem] text-[var(--ink)] leading-snug">
                      {opt}
                    </span>
                  </button>
                ))}

                <button
                  type="button"
                  data-placement-unsure
                  onClick={() => selectPlacementOption(UNSURE_ANSWER)}
                  className="w-full min-h-[48px] flex items-center gap-3.5 text-left px-4 py-3 rounded-[12px] border border-dashed border-[var(--amber)] bg-[var(--amber-soft)] hover:border-[var(--amber-fill)] cursor-pointer transition-[border-color,background-color] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  <span className="w-7 h-7 shrink-0 rounded-full border border-[var(--amber)] flex items-center justify-center text-xs font-mono font-semibold text-[var(--amber-text)]">
                    0
                  </span>
                  <span className="text-sm sm:text-[0.9375rem] font-medium text-[var(--amber-text)]">
                    I&apos;m unsure — mark for review
                  </span>
                  <span className="hidden fine-pointer:inline ml-auto text-xs font-mono text-[var(--ink-muted)]">
                    U
                  </span>
                </button>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[var(--divider)]">
                <Button
                  variant="quiet"
                  size="sm"
                  disabled={placementIndex === 0}
                  leadingIcon={<ArrowLeft className="w-4 h-4" />}
                  onClick={() => setPlacementIndex((i) => Math.max(0, i - 1))}
                >
                  Previous
                </Button>
                <span className="hidden fine-pointer:inline text-xs text-[var(--ink-muted)]">
                  Keys 1–4 choose · 0 / U = unsure
                </span>
              </div>
            </StudySurface>
          </div>
        ) : null)}

      {/* ============================ FLASH-CHECK ============================ */}
      {viewMode === 'flash' && (
        <div className="space-y-5">
          {/* Shared scope + lesson filter bar */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                <span className="font-semibold whitespace-nowrap">Lesson filter</span>
                <select
                  aria-label="Flash-Check lesson filter"
                  value={lessonFilter}
                  onChange={(e) => handleLessonFilterChange(e.target.value)}
                  className="px-3 py-2 min-h-[44px] rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  <option value="all">All Lessons</option>
                  {foundationDropdownBook !== null && (
                    <optgroup label={`Book ${foundationDropdownBook} Lessons`}>
                      {Array.from({ length: 12 }, (_, idx) => {
                        const lessonNum = idx + 1;
                        const id = `b${foundationDropdownBook}-lesson-${lessonNum}`;
                        const meta = getBook1To4Lesson(foundationDropdownBook, lessonNum);
                        return (
                          <option key={id} value={id}>
                            B{foundationDropdownBook}·L{lessonNum}
                            {meta ? ` · ${meta.title}` : ''}
                          </option>
                        );
                      })}
                    </optgroup>
                  )}
                  <optgroup label="Book 5 Lessons">
                    {LESSON_CHAR_SETS.map((lesson) => (
                      <option key={lesson.id} value={lesson.id}>
                        {lesson.label}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>

              {flashSession && flashSession.chars.length > 0 && (
                <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                  {formatCount(flashSession.cursor)} / {formatCount(flashSession.chars.length)}{' '}
                  completed
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Character scope filter">
              {filterOptions.map((f) => {
                const active = filter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleScopeFilterClick(f.id)}
                    className={`min-h-[44px] px-3 rounded-[10px] text-xs font-semibold border cursor-pointer transition-colors duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] ${
                      active
                        ? 'bg-[var(--seal-fill)] text-[var(--ink-on-fill)] border-[var(--seal-fill)]'
                        : 'bg-[var(--surface)] text-[var(--ink-secondary-text)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          {flashDone && flashSession ? (
            <div className="max-w-lg mx-auto">
              <StudySurface elevated padding="lg" className="text-center space-y-5">
                <div className="flex justify-center">
                  <SealStamp
                    label="完成"
                    size="md"
                    variant="solid"
                    scriptMode={settings.scriptMode}
                    ariaLabel="Flash-Check complete"
                    animate
                  />
                </div>
                <div className="space-y-2">
                  <h2 className="text-xl font-semibold text-[var(--ink)]">
                    Flash-Check complete
                  </h2>
                  <p className="text-sm text-[var(--ink-secondary-text)] leading-[var(--leading-body)]">
                    Reviewed all <strong>{formatCount(flashSession.chars.length)}</strong>{' '}
                    characters:{' '}
                    <strong className="text-[var(--jade-text)]">
                      {formatCount(flashSession.knownMarked)} known
                    </strong>{' '}
                    ·{' '}
                    <strong className="text-[var(--amber-text)]">
                      {formatCount(flashSession.reviewMarked)} need review (enrolled in FSRS)
                    </strong>
                    .
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2.5 pt-1">
                  <Button
                    variant="primary"
                    size="md"
                    leadingIcon={<RotateCcw className="w-4 h-4" />}
                    onClick={() => setFlashSession(buildFrozenFlashSession())}
                  >
                    Start another pass
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => setViewMode('grid')}
                  >
                    Open Catalog
                  </Button>
                </div>
              </StudySurface>
            </div>
          ) : activeFlashCard && flashSession ? (
            (() => {
              const flashMeta = getBook1To4Lesson(activeFlashCard.book, activeFlashCard.lesson);
              return (
                <div className="max-w-lg mx-auto">
                  <StudySurface
                    key={activeFlashCard.char}
                    elevated
                    padding="lg"
                    className="text-center space-y-5 card-swap-enter"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-baseline justify-between gap-2 text-xs text-[var(--ink-muted)]">
                        <span className="truncate text-left">
                          B{activeFlashCard.book} · Lesson {activeFlashCard.lesson}
                          {flashMeta ? ` 《${flashMeta.title}》` : ''}
                          {activeFlashCard.inUnits && activeFlashCard.inUnits.length > 0 && (
                            <span className="ml-2 text-[var(--seal-text)] font-semibold">
                              Book 5 ({activeFlashCard.inUnits.map((u) => `U${u}`).join(', ')})
                            </span>
                          )}
                        </span>
                        <span className="font-mono font-semibold tabular-nums shrink-0 text-[var(--ink)]">
                          {formatCount(flashSession.cursor + 1)} /{' '}
                          {formatCount(flashSession.chars.length)}
                        </span>
                      </div>
                      <ProgressLine
                        value={flashSession.cursor}
                        max={flashSession.chars.length}
                        label="Flash-Check session progress"
                        colorVar="--jade-fill"
                        size="normal"
                      />
                    </div>

                    <div className="py-3 space-y-3">
                      <div
                        lang="zh-Hans"
                        className="font-hanzi text-[clamp(4.5rem,12vw,6rem)] font-semibold leading-none text-[var(--ink)]"
                      >
                        <ToneColoredWord
                          text={activeFlashCard.char}
                          tones={[activeFlashCard.tone]}
                          enabled={settings.toneColors && peekPinyin}
                        />
                      </div>

                      {peekPinyin ? (
                        <div className="space-y-1.5 pt-1">
                          <div className="flex items-center justify-center gap-2">
                            <span
                              lang="zh-Latn"
                              className="font-pinyin text-xl font-semibold text-[var(--seal-text)]"
                            >
                              {activeFlashCard.pinyin}
                            </span>
                            {activeFlashCard.traditional && (
                              <span
                                lang="zh-Hant"
                                className="text-sm text-[var(--ink-muted)] font-hanzi"
                              >
                                (繁: {activeFlashCard.traditional})
                              </span>
                            )}
                            <IconButton
                              label={`Hear ${activeFlashCard.char}`}
                              onClick={() =>
                                playMandarinAudio({
                                  text: activeFlashCard.char,
                                  voice: settings.voiceGender,
                                  expectedPinyin: activeFlashCard.pinyin,
                                  tones: [activeFlashCard.tone],
                                  lexemeId: resolveCharacterLexemeId(activeFlashCard.char),
                                  preferNeural: true,
                                  strictCompleteWord: true,
                                })
                              }
                            >
                              <Volume2 className="w-4 h-4" />
                            </IconButton>
                          </div>
                          <div className="text-sm sm:text-base text-[var(--ink-secondary-text)]">
                            {activeFlashCard.gloss}
                          </div>
                          {flashMeta?.keySentence && (
                            <p
                              lang="zh-Hans"
                              className="text-xs text-[var(--ink-muted)] font-hanzi pt-1"
                            >
                              《{flashMeta.title}》: {flashMeta.keySentence}
                            </p>
                          )}
                          <div className="pt-1">
                            <Button
                              variant="quiet"
                              size="sm"
                              leadingIcon={<EyeOff className="w-4 h-4" />}
                              onClick={() => setPeekPinyin(false)}
                            >
                              Hide Pinyin
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="pt-1">
                          <Button
                            variant="secondary"
                            size="sm"
                            leadingIcon={<Eye className="w-4 h-4" />}
                            onClick={() => {
                              setPeekPinyin(true);
                              playMandarinAudio({
                                text: activeFlashCard.char,
                                voice: settings.voiceGender,
                                expectedPinyin: activeFlashCard.pinyin,
                                tones: [activeFlashCard.tone],
                                lexemeId: resolveCharacterLexemeId(activeFlashCard.char),
                                preferNeural: true,
                                strictCompleteWord: true,
                              });
                            }}
                          >
                            Peek Pinyin{' '}
                            <span className="hidden fine-pointer:inline">[Space]</span>
                          </Button>
                        </div>
                      )}
                    </div>

                    {/* Optional context disclosure */}
                    {activeContext &&
                      (activeContext.isPolyphone || activeContext.compounds.length > 0) && (
                        <div className="space-y-2.5 border-t border-[var(--divider)] pt-3">
                          <button
                            type="button"
                            onClick={() => setContextHints((v) => !v)}
                            aria-pressed={contextHints}
                            aria-expanded={contextHints}
                            data-context-hints
                            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-[10px] text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer transition-colors"
                          >
                            <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              Context <span className="hidden fine-pointer:inline">[C]</span> ·{' '}
                              {contextHints ? 'On' : 'Off'}
                            </span>
                          </button>

                          {contextHints && (
                            <div className="space-y-2" data-flash-context>
                              <div className="flex flex-wrap items-center justify-center gap-1.5">
                                {activeContext.isPolyphone && (
                                  <span
                                    data-polyphone-badge
                                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--amber-soft)] border border-[var(--amber)] text-xs font-semibold text-[var(--amber-text)]"
                                  >
                                    <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                    <span lang="zh-Hans">多音字</span>
                                  </span>
                                )}
                                {activeContext.compounds.map((comp) => (
                                  <span
                                    key={comp}
                                    lang="zh-Hans"
                                    className="px-2.5 py-1 rounded-full bg-[var(--surface-muted)] font-hanzi text-sm text-[var(--ink)]"
                                  >
                                    {comp}
                                  </span>
                                ))}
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
                                        className="px-2.5 py-1 rounded-[8px] bg-[var(--amber-soft)] border border-[var(--amber)] text-xs"
                                      >
                                        <span className="font-mono font-semibold text-[var(--amber-text)]">
                                          {reading.pinyin}
                                        </span>
                                        <span className="text-[var(--ink-muted)]"> · </span>
                                        <span lang="zh-Hans" className="font-hanzi text-[var(--ink)]">
                                          {reading.sample}
                                        </span>
                                      </span>
                                    ))}
                                  </div>
                                )}
                            </div>
                          )}
                        </div>
                      )}

                    {/* Equal-width assessment actions */}
                    <div className="grid grid-cols-2 gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => void handleFlashMark(activeFlashCard.char, 'needs-review')}
                        className="min-h-[52px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-[12px] bg-[var(--amber-soft)] border border-[var(--amber)] text-[var(--amber-text)] text-sm font-semibold hover:border-[var(--amber-fill)] hover:bg-[var(--amber-fill)] hover:text-[var(--ink-on-fill)] cursor-pointer transition-[background-color,border-color,color] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                          Need review <span className="hidden fine-pointer:inline">[R]</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleFlashMark(activeFlashCard.char, 'known')}
                        className="min-h-[52px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-[12px] bg-[var(--jade-soft)] border border-[var(--jade)] text-[var(--jade-text)] text-sm font-semibold hover:border-[var(--jade-fill)] hover:bg-[var(--jade-fill)] hover:text-[var(--ink-on-fill)] cursor-pointer transition-[background-color,border-color,color] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                      >
                        <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                          I know this <span className="hidden fine-pointer:inline">[K]</span>
                        </span>
                      </button>
                    </div>
                  </StudySurface>
                </div>
              );
            })()
          ) : (
            <StudySurface padding="md">
              <EmptyState
                chineseMark="无"
                title="No matching characters"
                description="Try clearing the lesson filter or switching to another prerequisite scope."
                action={
                  <Button variant="secondary" size="sm" onClick={resetAllFilters}>
                    Reset filters
                  </Button>
                }
              />
            </StudySurface>
          )}
        </div>
      )}

      {/* ============================ CATALOG GRID ============================ */}
      {viewMode === 'grid' && (
        <div className="@container space-y-4">
          {/* Search + lesson filter */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
            <div className="relative w-full sm:max-w-md">
              <label htmlFor="diagnostic-search" className="sr-only">
                Search Hanzi, Pinyin, or English gloss
              </label>
              <Search
                className="w-4 h-4 text-[var(--ink-muted)] pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <TextInput
                id="diagnostic-search"
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Hanzi, Pinyin, or English gloss…"
                className="pl-9 pr-11"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-[10px] text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs text-[var(--ink-muted)] shrink-0">
              <span className="font-semibold whitespace-nowrap">Lesson filter</span>
              <select
                data-lesson-filter
                aria-label="Lesson prerequisite filter"
                value={lessonFilter}
                onChange={(e) => handleLessonFilterChange(e.target.value)}
                className="px-3 py-2 min-h-[44px] rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
              >
                <option value="all">All Lessons</option>
                {foundationDropdownBook !== null && (
                  <optgroup label={`Book ${foundationDropdownBook} Lessons`}>
                    {Array.from({ length: 12 }, (_, idx) => {
                      const lessonNum = idx + 1;
                      const id = `b${foundationDropdownBook}-lesson-${lessonNum}`;
                      const meta = getBook1To4Lesson(foundationDropdownBook, lessonNum);
                      return (
                        <option key={id} value={id}>
                          B{foundationDropdownBook}·L{lessonNum}
                          {meta ? ` · ${meta.title}` : ''}
                        </option>
                      );
                    })}
                  </optgroup>
                )}
                <optgroup label="Book 5 Lessons">
                  {LESSON_CHAR_SETS.map((lesson) => (
                    <option key={lesson.id} value={lesson.id}>
                      {lesson.label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
          </div>

          {/* Scope filters */}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Character scope filter">
            {filterOptions.map((f) => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleScopeFilterClick(f.id)}
                  className={`min-h-[44px] px-3 rounded-[10px] text-xs font-semibold border cursor-pointer transition-colors duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] ${
                    active
                      ? 'bg-[var(--seal-fill)] text-[var(--ink-on-fill)] border-[var(--seal-fill)]'
                      : 'bg-[var(--surface)] text-[var(--ink-secondary-text)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          {/* Brush Mode + Bulk Actions (open editorial strip separated by hairline rules) */}
          <div className="border-y border-[var(--divider)] py-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[var(--ink-muted)] mr-1">
                  Brush mode
                </span>
                <div
                  role="group"
                  aria-label="Catalog interaction mode"
                  className="inline-flex flex-wrap rounded-[12px] bg-[var(--surface-muted)] p-1 gap-1"
                >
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
                        className={`inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-[9px] text-xs font-semibold cursor-pointer transition-[background-color,color] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] ${
                          active
                            ? m.id === 'review'
                              ? 'bg-[var(--amber-fill)] text-[var(--ink-on-fill)]'
                              : m.id === 'known'
                                ? 'bg-[var(--jade-fill)] text-[var(--ink-on-fill)]'
                                : 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <span className="text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                Showing {formatCount(gridChars.length)} character
                {gridChars.length === 1 ? '' : 's'}
              </span>
            </div>

            {brushMode !== 'click' && (
              <InlineNotice
                tone={brushMode === 'review' ? 'warning' : 'success'}
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => changeBrushMode('click')}
                  >
                    Done Painting
                  </Button>
                }
              >
                Tap a character, drag sideways or with Apple Pencil to paint{' '}
                <strong>{brushMode === 'review' ? 'Review (enrolls in FSRS)' : 'Known'}</strong> —
                vertical swipe scrolls.
                {draftChars.size > 0 && (
                  <span className="ml-2 font-mono font-semibold">
                    ({formatCount(draftChars.size)} selected)
                  </span>
                )}
              </InlineNotice>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[var(--ink-muted)] mr-1">
                Bulk mark known
              </span>
              {[1, 2, 3, 4].map((book) => {
                const chars = BOOK_CHARS[book] ?? [];
                return (
                  <Button
                    key={book}
                    variant="secondary"
                    size="sm"
                    data-bulk-book={book}
                    disabled={chars.length === 0}
                    leadingIcon={<CheckCheck className="w-3.5 h-3.5 text-[var(--jade-text)]" />}
                    aria-label={`Mark all ${formatCount(chars.length)} Book ${book} characters known`}
                    onClick={() =>
                      void handleBulkKnownChars(chars, `Book ${book} Known`)
                    }
                  >
                    Book {book} ({formatCount(chars.length)})
                  </Button>
                );
              })}
              <Button
                variant="primary"
                size="sm"
                data-bulk-filtered
                disabled={gridChars.length === 0}
                leadingIcon={<CheckCheck className="w-3.5 h-3.5" />}
                aria-label={
                  activeFoundationLessonMeta && activeScopedLesson?.kind === 'foundation'
                    ? `Mark ${formatCount(gridChars.length)} Book ${activeScopedLesson.bookNumber} Lesson ${activeScopedLesson.lessonNumber} characters known`
                    : activeLessonMeta
                      ? `Mark ${formatCount(gridChars.length)} Lesson ${activeLessonMeta.number} prerequisite characters known`
                      : `Mark ${formatCount(gridChars.length)} filtered characters known`
                }
                onClick={() =>
                  void handleBulkKnownChars(
                    gridChars.map((c) => c.char),
                    activeFoundationLessonMeta && activeScopedLesson?.kind === 'foundation'
                      ? `B${activeScopedLesson.bookNumber} L${activeScopedLesson.lessonNumber} (${formatCount(gridChars.length)}) Known`
                      : activeLessonMeta
                        ? `Lesson ${activeLessonMeta.number} prereqs (${formatCount(gridChars.length)}) Known`
                        : `Filtered (${formatCount(gridChars.length)}) Known`
                  )
                }
              >
                {activeFoundationLessonMeta && activeScopedLesson?.kind === 'foundation'
                  ? `B${activeScopedLesson.bookNumber} L${activeScopedLesson.lessonNumber} (${formatCount(gridChars.length)})`
                  : activeLessonMeta
                    ? `Lesson ${activeLessonMeta.number} prereqs (${formatCount(gridChars.length)})`
                    : `Filtered (${formatCount(gridChars.length)})`}
              </Button>
            </div>
          </div>

          {/* Responsive Character Grid */}
          <div
            data-diagnostic-grid="true"
            className={`grid grid-cols-2 @[360px]:grid-cols-3 @[540px]:grid-cols-4 @[700px]:grid-cols-5 @[860px]:grid-cols-6 gap-2.5 ${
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
                  className={`rounded-[12px] border p-3 flex flex-col justify-between gap-2 transition-[box-shadow,border-color,background-color] duration-[var(--dur-fast)] ${
                    painting ? 'cursor-crosshair' : ''
                  } ${
                    st === 'known'
                      ? 'bg-[var(--jade-soft)] border-[var(--jade)]'
                      : st === 'needs-review'
                        ? 'bg-[var(--amber-soft)] border-[var(--amber)]'
                        : 'bg-[var(--surface)] border-[var(--border)]'
                  } ${
                    isDraft
                      ? brushMode === 'review'
                        ? 'ring-2 ring-[var(--amber-fill)] border-dashed border-[var(--amber-fill)] bg-[var(--amber-soft)]'
                        : 'ring-2 ring-[var(--jade-fill)] border-dashed border-[var(--jade-fill)] bg-[var(--jade-soft)]'
                      : ''
                  }`}
                >
                  <div className={painting ? 'pointer-events-none flex flex-col h-full' : 'flex flex-col h-full'}>
                    <div className="flex items-start justify-between gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          playMandarinAudio({
                            text: item.char,
                            voice: settings.voiceGender,
                            expectedPinyin: item.pinyin,
                            tones: [item.tone],
                            lexemeId: resolveCharacterLexemeId(item.char),
                            preferNeural: true,
                            strictCompleteWord: true,
                          })
                        }
                        className="min-w-[44px] min-h-[44px] flex flex-col justify-center text-left cursor-pointer rounded-[8px] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
                        aria-label={`Hear ${item.char}, ${item.pinyin}, Book ${item.book} Lesson ${item.lesson}`}
                      >
                        <span lang="zh-Hans" className="font-hanzi text-2xl font-semibold leading-tight">
                          <ToneColoredWord
                            text={item.char}
                            tones={[item.tone]}
                            enabled={settings.toneColors}
                          />
                        </span>
                        <span
                          lang="zh-Latn"
                          className="block text-xs font-pinyin text-[var(--seal-text)] leading-snug"
                        >
                          {item.pinyin}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          playMandarinAudio({
                            text: item.char,
                            voice: settings.voiceGender,
                            expectedPinyin: item.pinyin,
                            tones: [item.tone],
                            lexemeId: resolveCharacterLexemeId(item.char),
                            preferNeural: true,
                            strictCompleteWord: true,
                          })
                        }
                        className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 inline-flex items-center justify-center rounded-[10px] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
                        aria-label={`Speak ${item.char}`}
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="inline-block px-1.5 py-0.5 rounded bg-[var(--surface-muted)] text-[0.6875rem] font-mono text-[var(--ink-muted)] shrink-0">
                        B{item.book}·L{item.lesson}
                      </span>
                      {st === 'known' && (
                        <span className="inline-flex items-center gap-0.5 text-[0.6875rem] font-semibold text-[var(--jade-text)]">
                          <Check className="w-3 h-3" aria-hidden="true" />
                          Known
                        </span>
                      )}
                      {st === 'needs-review' && (
                        <span className="inline-flex items-center gap-0.5 text-[0.6875rem] font-semibold text-[var(--amber-text)]">
                          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                          Review
                        </span>
                      )}
                    </div>

                    <div
                      className="text-xs text-[var(--ink-muted)] leading-snug break-words mt-2 flex-1"
                      title={item.gloss}
                    >
                      {item.gloss}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 pt-2.5">
                      <button
                        type="button"
                        aria-pressed={st === 'known'}
                        onClick={() => void handleGridMark(item.char, 'known')}
                        className={`min-h-[44px] py-2 rounded-[8px] text-[0.6875rem] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] ${
                          st === 'known'
                            ? 'bg-[var(--jade-fill)] text-[var(--ink-on-fill)]'
                            : 'bg-[var(--surface-muted)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {st === 'known' && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                        Known
                      </button>
                      <button
                        type="button"
                        aria-pressed={st === 'needs-review'}
                        onClick={() => void handleGridMark(item.char, 'needs-review')}
                        className={`min-h-[44px] py-2 rounded-[8px] text-[0.6875rem] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] ${
                          st === 'needs-review'
                            ? 'bg-[var(--amber-fill)] text-[var(--ink-on-fill)]'
                            : 'bg-[var(--surface-muted)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {st === 'needs-review' && (
                          <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                        )}
                        Review
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {gridChars.length === 0 && (
            <StudySurface padding="md">
              <EmptyState
                chineseMark="无"
                title="No matching characters"
                description="No characters matched your current search and filter selection."
                action={
                  <Button variant="secondary" size="sm" onClick={resetAllFilters}>
                    Reset filters
                  </Button>
                }
              />
            </StudySurface>
          )}
        </div>
      )}
    </div>
  );
}
