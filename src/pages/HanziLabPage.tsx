import type HanziWriter from 'hanzi-writer';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  Lightbulb,
  Pencil,
  PenTool,
  Pin,
  PinOff,
  Play,
  RotateCcw,
  Save,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { handleRovingTabKeyDown } from '../components/AccessibleTabs.tsx';
import { GuidedHanziSession } from '../components/GuidedHanziSession.tsx';
import { LessonPicker } from '../components/LessonPicker.tsx';
import { SealStamp } from '../components/SealStamp.tsx';
import { StrokeGuideOverlay } from '../components/StrokeGuideOverlay.tsx';
import { resolveCanvasPalette } from '../components/StrokeQuizCanvas.tsx';
import { CharacterRail } from '../components/study/CharacterRail.tsx';
import { InteractiveSentence } from '../components/study/InteractiveSentence.tsx';
import { LessonVocabularyGrid } from '../components/study/LessonVocabularyGrid.tsx';
import { ToneColoredPinyin, ToneColoredWord } from '../components/ToneText.tsx';
import {
  Button,
  DisclosureRow,
  IconButton,
  InlineNotice,
  StatusLine,
  StudyExpression,
  StudySurface,
} from '../components/ui/index.ts';
import { BOOK5_LOOK_ALIKES, BOOK5_POLYPHONES } from '../data/book5Reviews.ts';
import {
  getHanziInLesson,
  getHanziLexemeId,
  getLessonById,
  HANZI_BY_CHAR,
  resolveLexemeId,
} from '../data/curriculum.ts';
import { getHanziComponentOrigins, getPolyphoneEvolution } from '../data/zhongwenBridge.ts';
import { playMandarinAudio } from '../lib/audio.ts';
import {
  db,
  deleteZaojuEntry,
  logStudyActivity,
  makeClientId,
  recordHanziDrillStage,
  toggleZaojuPinToFsrs,
  type AppSettings,
  type PrereqStatusRecord,
  type ZaojuEntry,
} from '../lib/db.ts';
import type { ReviewLogEntry, StudyRecord } from '../lib/fsrs.ts';
import {
  buildGuidedPracticeQueue,
  computeHanziMastery,
  deriveHanziDrillProgress,
  type GuidedPracticeStep,
} from '../lib/hanziGuidedPractice.ts';
import { offlineCharDataLoader } from '../lib/hanziLoader.ts';
import { getWordExampleSentence, getWordPinyin, getWordTones } from '../lib/hanziWordSentences.ts';
import { createHanziWriterHost, type HanziWriterHost } from '../lib/hanziWriterHost.ts';
import type { CharacterTileEntry } from '../lib/lessonVocabulary.ts';
import { matchToneNumberedPinyin, numberedToMarkedPinyin } from '../lib/pinyinTools.ts';
import {
  shouldAutoplayHanziLabRecall,
  type HanziLabStartReason,
} from '../lib/recallAutoplay.ts';
import { useRecallAutoplay } from '../lib/useRecallAutoplay.ts';
import { isShortcutBlocked } from '../lib/shortcutGuard.ts';
import {
  computeResponsiveCanvasSize,
  getStrokeDrawingWidth,
  getStrokeLeniency,
  readPenOnlyPreference,
  readWritingHandPreference,
  shouldBlockNonPenEvent,
  writePenOnlyPreference,
  writeWritingHandPreference,
  WRITING_PREFS_EVENT,
  type WritingHand,
} from '../lib/strokeCalibration.ts';
import { lintZaojuSentence } from '../lib/zaojuLinter.ts';
import type { HanziItem, ToneNum } from '../types/curriculum.ts';

type ContrastSubTab = 'lookalikes' | 'polyphones';
const LAB_TABS = [
  { id: 'stroke', label: 'Stroke Lab (写一写)', display: 'Stroke Lab' },
  { id: 'wordweb', label: 'Word-Web (读一读)', display: 'Word Web' },
  { id: 'contrast', label: 'Contrast Trainer (比一比 & 多音字)', display: 'Contrast' },
  { id: 'words', label: 'Word List', display: 'Word List' },
] as const;
type LabView = (typeof LAB_TABS)[number]['id'];
type DrillStage = 'trace' | 'ghost' | 'recall';
type LookAlikeFilter = 'all' | 'unit-1' | 'unit-2' | 'unit-3' | 'unit-4' | 'final';
type PolyUnitFilter = 'all' | 'unit-1' | 'unit-2' | 'unit-3' | 'unit-4';

const DRILL_STAGES: Array<{ id: DrillStage; label: string; short: string; hintAfter: number }> = [
  { id: 'trace', label: 'Trace', short: 'Trace', hintAfter: 1 },
  { id: 'ghost', label: 'Ghost', short: 'Ghost', hintAfter: 2 },
  { id: 'recall', label: 'Recall', short: 'Recall', hintAfter: 3 },
];

function getCanvasHexPalette(isDark: boolean) {
  return resolveCanvasPalette(isDark);
}

const formatCount = (n: number) => new Intl.NumberFormat().format(n);

function formatUnitLabel(unitId: string): string {
  if (unitId === 'final') return 'Final Review';
  const match = /^unit-(\d+)$/.exec(unitId);
  if (match) return `Unit ${match[1]}`;
  return unitId;
}

function formatRoleLabel(role: 'semantic' | 'phonetic' | 'structural'): string {
  if (role === 'semantic') return 'Semantic';
  if (role === 'phonetic') return 'Phonetic';
  return 'Structural';
}

interface HanziLabPageProps {
  initialLessonId?: string;
  initialChar?: string;
  initialMode?: 'lesson' | 'contrast';
  initialContrastSubTab?: ContrastSubTab;
  records: StudyRecord[];
  logs?: ReviewLogEntry[];
  prereqs?: PrereqStatusRecord[];
  settings: AppSettings;
  zaojuEntries?: ZaojuEntry[];
  onRefreshData: () => void;
  onFocusModeChange?: (focused: boolean) => void;
  onOpenWorkshop?: (lessonId: string) => void;
  onOpenQuiz?: (quizId: string) => void;
  onPracticeWriting: (entry: CharacterTileEntry) => void;
  onStateChange?: (next: {
    lessonId?: string;
    char?: string;
    mode?: 'lesson' | 'contrast';
    contrastSubTab?: ContrastSubTab;
  }) => void;
}

export function HanziLabPage({
  initialLessonId = 'lesson-1',
  initialChar,
  initialMode = 'lesson',
  initialContrastSubTab = 'lookalikes',
  records,
  logs,
  prereqs,
  settings,
  zaojuEntries,
  onRefreshData,
  onFocusModeChange,
  onOpenWorkshop,
  onOpenQuiz,
  onPracticeWriting,
  onStateChange,
}: HanziLabPageProps) {
  const [labView, setLabView] = useState<LabView>(
    initialMode === 'contrast' ? 'contrast' : 'stroke'
  );
  const [lessonId, setLessonId] = useState<string>(initialLessonId);
  const [selectedChar, setSelectedChar] = useState<string>(
    initialChar || getLessonById(initialLessonId).hanzi[0]?.char || '超'
  );
  const [contrastSubTab, setContrastSubTab] = useState<ContrastSubTab>(initialContrastSubTab);
  const [lookAlikeUnitFilter, setLookAlikeUnitFilter] = useState<LookAlikeFilter>('all');
  const [polyUnitFilter, setPolyUnitFilter] = useState<PolyUnitFilter>('all');

  // HanziWriter state
  const writerContainerRef = useRef<HTMLDivElement>(null);
  const canvasBoxRef = useRef<HTMLDivElement>(null);
  const writerRef = useRef<HanziWriter | null>(null);
  const writerHostRef = useRef<HanziWriterHost | null>(null);
  const pointerTypeRef = useRef<string | undefined>(undefined);
  const activeQuizLeniencyRef = useRef<number>(getStrokeLeniency());
  const activeCanvasSizeRef = useRef<number>(260);
  const currentStrokeIdxRef = useRef(0);
  const quizActiveRef = useRef(false);
  const activeDrillStageRef = useRef<DrillStage>('trace');
  const penOnlyRef = useRef(false);
  const [penOnly, setPenOnly] = useState<boolean>(() => readPenOnlyPreference());
  const [writingHand, setWritingHand] = useState<WritingHand>(() => readWritingHandPreference());
  const stageAdvanceTimerRef = useRef<number | null>(null);
  const stageHintsRef = useRef(0);
  const charSessionRef = useRef(0);
  const recallOccurrenceRef = useRef(0);
  const [recallAutoplayTrigger, setRecallAutoplayTrigger] = useState<{
    occurrence: number;
    char: string;
    lessonId: string;
    sessionId: number;
  } | null>(null);
  const [drillStage, setDrillStage] = useState<DrillStage>('trace');
  const [drillStagesDone, setDrillStagesDone] = useState<
    Record<string, { trace?: boolean; ghost?: boolean; recall?: boolean }>
  >({});
  const [stageSavedMsg, setStageSavedMsg] = useState<string | null>(null);
  const [stageError, setStageError] = useState<string | null>(null);
  const [promotedCelebration, setPromotedCelebration] = useState<string | null>(null);
  const [writeStampVisible, setWriteStampVisible] = useState(false);
  const [hasRadicalStrokes, setHasRadicalStrokes] = useState(false);
  const [hoveredComponentIdx, setHoveredComponentIdx] = useState<number | null>(null);
  const [pinnedComponentIdx, setPinnedComponentIdx] = useState<number | null>(null);
  const [showOutline, setShowOutline] = useState(true);
  const showOutlineRef = useRef(showOutline);
  showOutlineRef.current = showOutline;
  const [quizActive, setQuizActive] = useState(false);
  const [currentStrokeIdx, setCurrentStrokeIdx] = useState(0);
  const [strokeStatus, setStrokeStatus] = useState<string>('Ready — Pick a stage or tap Practice');
  const [strokeCount, setStrokeCount] = useState<number | null>(null);
  const [systemDark, setSystemDark] = useState(false);
  const [strokeMedians, setStrokeMedians] = useState<number[][][] | null>(null);
  const [overlayCanvasSize, setOverlayCanvasSize] = useState<number>(260);
  const [showStrokeGuideHint, setShowStrokeGuideHint] = useState(false);
  const [guidedSteps, setGuidedSteps] = useState<GuidedPracticeStep[] | null>(null);
  const [guidedSessionNonce, setGuidedSessionNonce] = useState(0);

  // Audio playback highlight state for compound chips
  const [playingWord, setPlayingWord] = useState<string | null>(null);

  // Focused low-scroll workspace: mobile pane tabs + per-word example sentence preview
  const [workspaceTab, setWorkspaceTab] = useState<'write' | 'details' | 'preview'>('write');
  const [desktopRightTab, setDesktopRightTab] = useState<'preview' | 'details'>('preview');
  const [contrastView, setContrastView] = useState<'quiz' | 'reference'>('quiz');
  const [railCollapsed, setRailCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('zhongwen5-hanzi-rail-collapsed') === '1';
    } catch {
      return false;
    }
  });
  const toggleRailCollapsed = useCallback(() => {
    setRailCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('zhongwen5-hanzi-rail-collapsed', next ? '1' : '0');
      } catch {
        /* ignore storage failures */
      }
      return next;
    });
  }, []);
  const [savedZaojuExpanded, setSavedZaojuExpanded] = useState(false);
  const [previewWord, setPreviewWord] = useState<string>(() => {
    const lesson = getLessonById(initialLessonId);
    const seed =
      (initialChar &&
        (getHanziInLesson(initialLessonId, initialChar) ?? HANZI_BY_CHAR.get(initialChar))) ||
      lesson.hanzi[0];
    return seed?.compounds[0]?.word ?? seed?.char ?? '超';
  });
  const [zaojuDraft, setZaojuDraft] = useState('');
  const [zaojuFeedback, setZaojuFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [zaojuSaving, setZaojuSaving] = useState(false);

  // Tone-enforced Pinyin input drill
  const [pinyinInput, setPinyinInput] = useState('');
  const [pinyinFeedback, setPinyinFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Contrast quiz state (比一比 & 多音字)
  const [contrastQuizIdx, setContrastQuizIdx] = useState(0);
  const [contrastChoice, setContrastChoice] = useState<string | null>(null);
  const [polyQuizIdx, setPolyQuizIdx] = useState(0);
  const [polyChoicePinyin, setPolyChoicePinyin] = useState<string | null>(null);

  useEffect(() => {
    if (initialMode === 'contrast') {
      setLabView('contrast');
      setGuidedSteps(null);
    } else {
      setLabView((prev) => (prev === 'contrast' ? 'stroke' : prev));
    }
  }, [initialMode]);

  useEffect(() => {
    setContrastSubTab(initialContrastSubTab);
  }, [initialContrastSubTab]);

  useEffect(() => {
    if (initialChar) {
      const lessonHit = getHanziInLesson(initialLessonId, initialChar);
      if (lessonHit) {
        setLessonId(lessonHit.lessonId);
        setSelectedChar(lessonHit.char);
        setLabView((view) => view === 'words' ? view : 'stroke');
        setGuidedSteps(null);
      } else if (HANZI_BY_CHAR.has(initialChar)) {
        const item = HANZI_BY_CHAR.get(initialChar)!;
        setLessonId(item.lessonId);
        setSelectedChar(initialChar);
        setLabView((view) => view === 'words' ? view : 'stroke');
        setGuidedSteps(null);
      }
    } else if (initialLessonId) {
      const l = getLessonById(initialLessonId);
      setLessonId(l.id);
      setSelectedChar(l.hanzi[0]?.char ?? '超');
      setGuidedSteps(null);
    }
  }, [initialChar, initialLessonId]);

  const activeLesson = useMemo(() => getLessonById(lessonId), [lessonId]);

  const allLessonHanzi = useMemo(
    () => [...activeLesson.hanzi, ...activeLesson.readingHanzi],
    [activeLesson]
  );

  const activeItem: HanziItem = useMemo(() => {
    const exactInLesson =
      activeLesson.hanzi.find((h) => h.char === selectedChar) ??
      activeLesson.readingHanzi.find((h) => h.char === selectedChar);
    if (exactInLesson) return exactInLesson;
    return activeLesson.hanzi[0];
  }, [selectedChar, activeLesson]);

  const recordMap = useMemo(() => new Map(records.map((r) => [r.lexemeId, r])), [records]);
  const allBookHanzi = useMemo(() => Array.from(HANZI_BY_CHAR.values()), []);
  const lessonMasteryCount = useMemo(
    () =>
      allLessonHanzi.filter(
        (h) => computeHanziMastery(recordMap.get(getHanziLexemeId(h))).tier === 'mastered'
      ).length,
    [allLessonHanzi, recordMap]
  );
  const prereqStatusMap = useMemo(
    () => new Map((prereqs ?? []).map((p) => [p.char, p.status])),
    [prereqs]
  );
  const componentOrigins = useMemo(() => getHanziComponentOrigins(activeItem), [activeItem]);
  const activePolyEvolution = useMemo(
    () => getPolyphoneEvolution(activeItem.char),
    [activeItem.char]
  );
  const activeLexemeId = getHanziLexemeId(activeItem);
  const activeRecord = recordMap.get(activeLexemeId);
  const activeDrillProgress = useMemo(
    () => deriveHanziDrillProgress(activeLexemeId, logs, activeRecord),
    [activeLexemeId, logs, activeRecord]
  );
  const activeDurableMastery = computeHanziMastery(activeRecord, undefined, activeDrillProgress);
  const isActiveDurableMastered = activeDurableMastery.tier === 'mastered';
  const hasActiveDurableWritingPractice =
    (activeRecord?.writingFsrsCard?.reps ?? 0) > 0 || Boolean(activeRecord?.lastWrittenAt);
  const activeCharIndex = allLessonHanzi.findIndex((h) => h.char === activeItem.char);
  const activeStages = {
    trace: Boolean(activeDrillProgress.traceAt || drillStagesDone[activeLexemeId]?.trace),
    ghost: Boolean(activeDrillProgress.ghostAt || drillStagesDone[activeLexemeId]?.ghost),
    recall: Boolean(activeDrillProgress.recallAt || drillStagesDone[activeLexemeId]?.recall),
  };
  const isActiveThreeStageKnown = Boolean(
    activeStages.trace && activeStages.ghost && activeStages.recall
  );
  const isDark =
    settings.theme === 'dark' || (settings.theme === 'system' && systemDark);

  const previewTarget = previewWord || activeItem.char;
  const previewComp = activeItem.compounds.find((c) => c.word === previewTarget);
  const previewPinyin =
    previewComp?.pinyin ??
    (previewTarget === activeItem.char ? activeItem.pinyin : getWordPinyin(previewTarget));
  const previewGloss =
    previewComp?.gloss ?? (previewTarget === activeItem.char ? activeItem.gloss : '');
  const previewTones = useMemo<ToneNum[]>(() => {
    const comp = activeItem.compounds.find((c) => c.word === previewTarget);
    if (comp) return comp.tones;
    if (previewTarget === activeItem.char) return [activeItem.tone];
    return getWordTones(previewTarget);
  }, [activeItem, previewTarget]);
  const previewSentence = useMemo(
    () => getWordExampleSentence(previewTarget, { lessonId: activeLesson.id }),
    [previewTarget, activeLesson.id]
  );
  const previewPlanWords = useMemo(
    () => Array.from(new Set([activeItem.char, ...activeItem.compounds.map((c) => c.word)])),
    [activeItem]
  );
  const previewLiveIssues = useMemo(
    () => (zaojuDraft.trim() ? lintZaojuSentence(zaojuDraft, previewTarget) : []),
    [zaojuDraft, previewTarget]
  );
  const previewZaojuEntries = useMemo(() => {
    const list = zaojuEntries ?? [];
    const words = new Set(previewPlanWords);
    return list
      .filter(
        (e) => !e.deletedAt && (words.has(e.targetWord) || e.targetWord.includes(activeItem.char))
      )
      .slice()
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [zaojuEntries, previewPlanWords, activeItem.char]);

  const selectLessonChar = useCallback(
    (ch: string) => {
      setSelectedChar(ch);
      onStateChange?.({ mode: 'lesson', lessonId, char: ch });
    },
    [lessonId, onStateChange]
  );

  const stepLessonChar = useCallback(
    (delta: number) => {
      if (allLessonHanzi.length === 0) return;
      const base = activeCharIndex >= 0 ? activeCharIndex : 0;
      const nextIdx = (base + delta + allLessonHanzi.length) % allLessonHanzi.length;
      selectLessonChar(allLessonHanzi[nextIdx].char);
    },
    [allLessonHanzi, activeCharIndex, selectLessonChar]
  );

  // Track the OS colour scheme so the stroke canvas follows a "system" theme
  useEffect(() => {
    if (settings.theme !== 'system') return;
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const sync = () => setSystemDark(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [settings.theme]);

  // ArrowLeft / ArrowRight navigation across lesson characters in Stroke Lab
  useEffect(() => {
    if (labView !== 'stroke' || guidedSteps !== null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isShortcutBlocked(e)) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepLessonChar(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepLessonChar(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [labView, stepLessonChar, guidedSteps]);

  // Signal immersive Focus Mode to App shell while Guided Practice is active.
  useEffect(() => {
    onFocusModeChange?.(guidedSteps !== null);
    return () => onFocusModeChange?.(false);
  }, [guidedSteps, onFocusModeChange]);

  // Sync "Pencil Only" palm rejection & writing-hand preferences across canvases & tabs.
  useEffect(() => {
    penOnlyRef.current = penOnly;
  }, [penOnly]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => {
      const nextPenOnly = readPenOnlyPreference();
      penOnlyRef.current = nextPenOnly;
      setPenOnly(nextPenOnly);
      setWritingHand(readWritingHandPreference());
    };
    sync();
    window.addEventListener(WRITING_PREFS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(WRITING_PREFS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // Reset per-character drill & highlight state when active character changes
  useEffect(() => {
    charSessionRef.current += 1;
    if (stageAdvanceTimerRef.current !== null) {
      window.clearTimeout(stageAdvanceTimerRef.current);
      stageAdvanceTimerRef.current = null;
    }
    stageHintsRef.current = 0;
    currentStrokeIdxRef.current = 0;
    quizActiveRef.current = false;
    activeDrillStageRef.current = 'trace';
    setDrillStage('trace');
    setShowOutline(true);
    setStageSavedMsg(null);
    setStageError(null);
    setPromotedCelebration(null);
    setWriteStampVisible(false);
    setHoveredComponentIdx(null);
    setPinnedComponentIdx(null);
    setRecallAutoplayTrigger(null);
    setHasRadicalStrokes(false);
    setStrokeMedians(null);
    setShowStrokeGuideHint(false);
    setPreviewWord(activeItem.compounds[0]?.word ?? activeItem.char);
    setZaojuDraft('');
    setZaojuFeedback(null);
    setSavedZaojuExpanded(false);
  }, [activeItem.char, lessonId]);

  useEffect(() => {
    return () => {
      if (stageAdvanceTimerRef.current !== null) {
        window.clearTimeout(stageAdvanceTimerRef.current);
        stageAdvanceTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (labView !== 'stroke') {
      if (stageAdvanceTimerRef.current !== null) {
        window.clearTimeout(stageAdvanceTimerRef.current);
        stageAdvanceTimerRef.current = null;
      }
      cancelHanziAutoplay();
      setRecallAutoplayTrigger(null);
      writerHostRef.current?.dispose();
      writerHostRef.current = null;
      writerRef.current = null;
      return;
    }
    const el = writerContainerRef.current;
    if (!el) return;
    let cancelled = false;
    setQuizActive(false);
    quizActiveRef.current = false;
    setCurrentStrokeIdx(0);
    currentStrokeIdxRef.current = 0;
    setStrokeCount(null);
    setHasRadicalStrokes(false);
    setStrokeMedians(null);
    setShowStrokeGuideHint(false);
    setStrokeStatus('Ready — Pick a stage or tap Practice');
    setPinyinInput('');
    setPinyinFeedback(null);

    const palette = getCanvasHexPalette(isDark);
    const canvasSize = computeResponsiveCanvasSize(el.clientWidth || 260, 340, 180);
    activeCanvasSizeRef.current = canvasSize;
    setOverlayCanvasSize(canvasSize);
    const initialLeniency = getStrokeLeniency(pointerTypeRef.current);
    activeQuizLeniencyRef.current = initialLeniency;
    if (!writerHostRef.current) {
      writerHostRef.current = createHanziWriterHost(el);
    }
    const writer = writerHostRef.current.ensure(activeItem.char, {
      width: canvasSize,
      height: canvasSize,
      padding: 16,
      showOutline: true,
      showCharacter: true,
      strokeAnimationSpeed: 1.2,
      delayBetweenStrokes: 180,
      strokeColor: palette.stroke,
      radicalColor: palette.radical,
      outlineColor: palette.traceOutline,
      drawingColor: palette.drawing,
      drawingWidth: getStrokeDrawingWidth(canvasSize, pointerTypeRef.current),
      leniency: initialLeniency,
      charDataLoader: (ch, onLoad, onError) => {
        offlineCharDataLoader(
          ch,
          (data) => {
            if (!cancelled) {
              setStrokeCount(data.strokes.length);
              setStrokeMedians(data.medians);
              setHasRadicalStrokes(Boolean(data.radStrokes && data.radStrokes.length > 0));
            }
            onLoad(data);
          },
          onError
        );
      },
    });

    writerRef.current = writer;

    return () => {
      cancelled = true;
      writerHostRef.current?.cancel();
    };
  }, [activeItem.char, isDark, labView, lessonId]);

  useEffect(() => {
    return () => {
      writerHostRef.current?.dispose();
      writerHostRef.current = null;
      writerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!writerRef.current) return;
    if (showOutline) void writerRef.current.showOutline();
    else void writerRef.current.hideOutline();
  }, [showOutline]);

  // Interactive radical & component stroke highlighting via resolved CSS token colors
  const activeComponentIdx = hoveredComponentIdx ?? pinnedComponentIdx;
  useEffect(() => {
    const w = writerRef.current;
    if (!w || quizActive) return;
    const palette = getCanvasHexPalette(isDark);
    if (activeComponentIdx === null || !hasRadicalStrokes) {
      void w.updateColor('radicalColor', palette.radical, { duration: 150 });
      void w.updateColor('strokeColor', palette.stroke, { duration: 150 });
      return;
    }
    const comp = activeItem.components[activeComponentIdx];
    if (!comp) return;
    const isRadicalComponent =
      comp.role === 'semantic' ||
      comp.part === activeItem.radical ||
      activeItem.radical.includes(comp.part) ||
      comp.part.includes(activeItem.radical);

    if (isRadicalComponent) {
      void w.updateColor('radicalColor', palette.radicalHighlight, { duration: 150 });
      void w.updateColor('strokeColor', palette.dimmed, { duration: 150 });
    } else {
      void w.updateColor('radicalColor', palette.dimmed, { duration: 150 });
      void w.updateColor('strokeColor', palette.phoneticHighlight, { duration: 150 });
    }
  }, [activeComponentIdx, activeItem, hasRadicalStrokes, isDark, quizActive]);

  const hanziRecallAutoplayEnabled =
    labView === 'stroke' &&
    drillStage === 'recall' &&
    quizActive &&
    guidedSteps === null &&
    recallAutoplayTrigger !== null &&
    recallAutoplayTrigger.char === activeItem.char &&
    recallAutoplayTrigger.lessonId === lessonId &&
    recallAutoplayTrigger.sessionId === charSessionRef.current;

  const hanziRecallOccurrenceKey =
    hanziRecallAutoplayEnabled && recallAutoplayTrigger
      ? `${recallAutoplayTrigger.lessonId}::${recallAutoplayTrigger.char}::${recallAutoplayTrigger.sessionId}::${recallAutoplayTrigger.occurrence}`
      : null;

  const {
    notifyManualPlayback: notifyHanziManualPlayback,
    cancelPendingAutoplay: cancelHanziAutoplay,
  } = useRecallAutoplay({
    enabled: hanziRecallAutoplayEnabled,
    occurrenceKey: hanziRecallOccurrenceKey,
    play: (onBlocked) => {
      const targetSession = recallAutoplayTrigger?.sessionId;
      if (targetSession === undefined || charSessionRef.current !== targetSession) return;
      void playMandarinAudio({
        text: activeItem.char,
        voice: settings.voiceGender,
        expectedPinyin: activeItem.pinyin,
        tones: [activeItem.tone],
        lexemeId: activeLexemeId,
        preferNeural: true,
        strictCompleteWord: true,
        silentOnAutoplayBlock: true,
        onAutoplayBlocked: onBlocked,
      });
    },
  });

  const handlePlayWord = (word: string) => {
    notifyHanziManualPlayback();
    setPlayingWord(word);
    const comp = activeItem.compounds.find((c) => c.word === word);
    const pinyin =
      comp?.pinyin ?? (word === activeItem.char ? activeItem.pinyin : getWordPinyin(word));
    const tones: ToneNum[] =
      comp?.tones ?? (word === activeItem.char ? [activeItem.tone] : getWordTones(word));
    const lexemeId = resolveLexemeId(word);
    playMandarinAudio({
      text: word,
      voice: settings.voiceGender,
      ...(pinyin ? { expectedPinyin: pinyin } : {}),
      ...(tones.length > 0 ? { tones } : {}),
      ...(lexemeId ? { lexemeId } : {}),
      preferNeural: true,
      strictCompleteWord: Boolean(lexemeId),
    }).then(
      () => setPlayingWord((prev) => (prev === word ? null : prev)),
      () => setPlayingWord((prev) => (prev === word ? null : prev))
    );
  };

  const handleSelectPreviewWord = (word: string) => {
    setPreviewWord(word);
    setZaojuDraft('');
    setZaojuFeedback(null);
    handlePlayWord(word);
  };

  const handleSavePreviewZaoju = async (e: FormEvent) => {
    e.preventDefault();
    const targetWord = previewTarget.trim();
    const trimmed = zaojuDraft.trim();
    if (!trimmed) {
      setZaojuFeedback({ ok: false, msg: `Write a sentence using “${targetWord}” first.` });
      return;
    }
    const issues = lintZaojuSentence(trimmed, targetWord);
    const errors = issues.filter((i) => i.severity === 'error');
    if (errors.length > 0) {
      setZaojuFeedback({ ok: false, msg: errors[0].message });
      return;
    }
    setZaojuSaving(true);
    try {
      await db.zaojuEntries.add({
        clientId: makeClientId(),
        lessonId: activeLesson.id,
        targetWord,
        lexemeId: resolveLexemeId(targetWord) ?? getHanziLexemeId(activeItem),
        input: trimmed,
        lintIssues: issues,
        createdAt: new Date().toISOString(),
      });
      await logStudyActivity('zaoju-' + activeLesson.id, 'output', 20, 3);
      setZaojuDraft('');
      setZaojuFeedback({ ok: true, msg: 'Saved to your 造句 notebook & logged Output time.' });
      onRefreshData();
    } catch (err) {
      setZaojuFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Could not save sentence.',
      });
    } finally {
      setZaojuSaving(false);
    }
  };

  const handleTogglePinPreviewZaoju = async (entry: ZaojuEntry) => {
    if (entry.id === undefined) return;
    const res = await toggleZaojuPinToFsrs(entry.id, !entry.pinnedToFsrs);
    if (!res.ok) {
      setZaojuFeedback({
        ok: false,
        msg: res.reason ?? `Could not link “${entry.targetWord}” to an FSRS card.`,
      });
      return;
    }
    onRefreshData();
  };

  const handleDeletePreviewZaoju = async (entry: ZaojuEntry) => {
    if (entry.id === undefined) return;
    await deleteZaojuEntry(entry.id);
    onRefreshData();
  };

  const applyStageAppearance = useCallback(
    (stage: DrillStage) => {
      const w = writerRef.current;
      const palette = getCanvasHexPalette(isDark);
      if (stage === 'trace') {
        setShowOutline(true);
        if (w) {
          void w.updateColor('outlineColor', palette.traceOutline, { duration: 120 });
          void w.showOutline();
        }
      } else if (stage === 'ghost') {
        setShowOutline(true);
        if (w) {
          void w.updateColor('outlineColor', palette.ghostOutline, { duration: 120 });
          void w.showOutline();
        }
      } else {
        setShowOutline(false);
        if (w) {
          void w.updateColor('outlineColor', palette.traceOutline, { duration: 120 });
          void w.hideOutline();
        }
      }
    },
    [isDark]
  );

  const handleAnimate = () => {
    const w = writerRef.current;
    if (!w) return;
    if (stageAdvanceTimerRef.current !== null) {
      window.clearTimeout(stageAdvanceTimerRef.current);
      stageAdvanceTimerRef.current = null;
    }
    cancelHanziAutoplay();
    setRecallAutoplayTrigger(null);
    w.cancelQuiz();
    quizActiveRef.current = false;
    setQuizActive(false);
    setShowStrokeGuideHint(false);
    setStrokeStatus('Animating stroke order…');
    w.animateCharacter({
      onComplete: () => setStrokeStatus('Stroke animation complete.'),
    });
  };

  const startStageQuiz = useCallback(
    (
      stage: DrillStage,
      startStrokeNum = 0,
      leniencyOverride?: number,
      reason: HanziLabStartReason = 'manual'
    ) => {
      const w = writerRef.current;
      if (!w) return;
      if (stageAdvanceTimerRef.current !== null) {
        window.clearTimeout(stageAdvanceTimerRef.current);
        stageAdvanceTimerRef.current = null;
      }
      setHoveredComponentIdx(null);
      setPinnedComponentIdx(null);
      setStageSavedMsg(null);
      setWriteStampVisible(false);
      const palette = getCanvasHexPalette(isDark);
      void w.updateColor('radicalColor', palette.radical, { duration: 80 });
      void w.updateColor('strokeColor', palette.stroke, { duration: 80 });
      setDrillStage(stage);
      activeDrillStageRef.current = stage;
      applyStageAppearance(stage);
      if (stage === 'recall' && startStrokeNum === 0) {
        stageHintsRef.current = 0;
      }
      const sessionAtStart = charSessionRef.current;
      if (shouldAutoplayHanziLabRecall(stage, reason)) {
        recallOccurrenceRef.current += 1;
        setRecallAutoplayTrigger({
          occurrence: recallOccurrenceRef.current,
          char: activeItem.char,
          lessonId,
          sessionId: sessionAtStart,
        });
      } else if (reason !== 'recalibrate') {
        cancelHanziAutoplay();
        setRecallAutoplayTrigger(null);
      }
      const stageMeta = DRILL_STAGES.find((s) => s.id === stage) ?? DRILL_STAGES[0];
      const leniency = leniencyOverride ?? getStrokeLeniency(pointerTypeRef.current);
      activeQuizLeniencyRef.current = leniency;
      currentStrokeIdxRef.current = startStrokeNum;
      setCurrentStrokeIdx(startStrokeNum);
      quizActiveRef.current = true;
      setQuizActive(true);
      setShowStrokeGuideHint(false);
      if (startStrokeNum === 0) {
        setStrokeStatus(
          stage === 'trace'
            ? 'Trace — follow the guided outline'
            : stage === 'ghost'
              ? 'Ghost — follow the faint scaffold'
              : 'Recall — write from memory'
        );
      }
      w.cancelQuiz();
      const started = w.quiz({
        leniency,
        quizStartStrokeNum: startStrokeNum,
        showHintAfterMisses: stageMeta.hintAfter,
        highlightOnComplete: true,
        onCorrectStroke: (data) => {
          currentStrokeIdxRef.current = data.strokeNum + 1;
          setCurrentStrokeIdx(data.strokeNum + 1);
          setShowStrokeGuideHint(false);
          setStrokeStatus(
            `${stageMeta.short}: stroke ${data.strokeNum + 1} (${data.strokesRemaining} left)`
          );
        },
        onMistake: (data) => {
          setStrokeStatus(
            `Check stroke ${data.strokeNum + 1} direction/order (mistakes: ${data.totalMistakes})`
          );
        },
        onComplete: async (summary) => {
          if (charSessionRef.current !== sessionAtStart) return;
          quizActiveRef.current = false;
          setQuizActive(false);
          const lexemeId = getHanziLexemeId(activeItem);
          setStageError(null);
          try {
            // Persist first: the UI stage badge only flips after the DB transaction succeeds.
            const res = await recordHanziDrillStage({
              lexemeId,
              stage,
              attemptId: makeClientId(),
              desiredRetention: settings.desiredRetention,
              ...(stage === 'recall'
                ? {
                    strokeResult: {
                      mistakes: summary.totalMistakes,
                      charCount: 1,
                      hintsUsed: stageHintsRef.current,
                    },
                  }
                : {}),
            });
            if (charSessionRef.current !== sessionAtStart) return;
            setDrillStagesDone((prev) => ({
              ...prev,
              [lexemeId]: { ...(prev[lexemeId] ?? {}), [stage]: true },
            }));

            if (stage === 'trace') {
              setStrokeStatus(
                `Trace complete (${summary.totalMistakes} misses) → advancing to Ghost…`
              );
              stageAdvanceTimerRef.current = window.setTimeout(() => {
                if (charSessionRef.current !== sessionAtStart) return;
                startStageQuiz('ghost', 0, undefined, 'advance');
              }, 450);
            } else if (stage === 'ghost') {
              setStrokeStatus(
                `Ghost complete (${summary.totalMistakes} misses) → advancing to Recall…`
              );
              stageAdvanceTimerRef.current = window.setTimeout(() => {
                if (charSessionRef.current !== sessionAtStart) return;
                startStageQuiz('recall', 0, undefined, 'advance');
              }, 450);
            } else {
              cancelHanziAutoplay();
              setRecallAutoplayTrigger(null);
              setWriteStampVisible(true);
              onRefreshData();
              if (res.promotedToKnown) {
                setPromotedCelebration(
                  `写会! Trace → Ghost → Recall complete — “${activeItem.char}” is now Known.`
                );
                setStageSavedMsg(`写会 · Marked Known · next in ${res.nextInterval}`);
              } else {
                setPromotedCelebration(null);
                setStageSavedMsg(`Saved to Writing FSRS · next in ${res.nextInterval}`);
              }
              setStrokeStatus(
                `Recall done · “${summary.character}” with ${formatCount(summary.totalMistakes)} ${
                  summary.totalMistakes === 1 ? 'mistake' : 'mistakes'
                }.`
              );
            }
          } catch (err) {
            if (charSessionRef.current !== sessionAtStart) return;
            const message =
              err instanceof Error ? err.message : 'Could not save your drill progress.';
            setStageError(`${stage} stage did not save: ${message}`);
            setStrokeStatus(`Could not save ${stage} progress — try again.`);
          }
        },
      });
      if (started && typeof started.catch === 'function') {
        started.catch(() => {
          /* Missing local stroke data surfaces through charDataLoader above. */
        });
      }
    },
    [activeItem, applyStageAppearance, cancelHanziAutoplay, isDark, lessonId, onRefreshData, settings.desiredRetention]
  );

  // Capture-phase palm rejection + live pointer-type recalibration (Apple Pencil / finger / mouse).
  useEffect(() => {
    if (labView !== 'stroke') return;
    const box = canvasBoxRef.current;
    if (!box) return;

    const handlePointerDown = (e: PointerEvent) => {
      pointerTypeRef.current = e.pointerType || undefined;
      if (penOnlyRef.current && shouldBlockNonPenEvent(true, e.pointerType)) {
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      const nextLeniency = getStrokeLeniency(e.pointerType);
      if (quizActiveRef.current && nextLeniency !== activeQuizLeniencyRef.current) {
        startStageQuiz(
          activeDrillStageRef.current,
          currentStrokeIdxRef.current,
          nextLeniency,
          'recalibrate'
        );
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      const touch = e.changedTouches[0] ?? e.touches[0];
      const touchType =
        touch && 'touchType' in touch
          ? (touch as Touch & { touchType?: string }).touchType
          : undefined;
      if (penOnlyRef.current && shouldBlockNonPenEvent(true, pointerTypeRef.current, touchType)) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (penOnlyRef.current && shouldBlockNonPenEvent(true, pointerTypeRef.current)) {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    };

    box.addEventListener('pointerdown', handlePointerDown, { capture: true });
    box.addEventListener('touchstart', handleTouchStart, { capture: true, passive: false });
    box.addEventListener('mousedown', handleMouseDown, { capture: true });
    return () => {
      box.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      box.removeEventListener('touchstart', handleTouchStart, { capture: true });
      box.removeEventListener('mousedown', handleMouseDown, { capture: true });
    };
  }, [labView, startStageQuiz]);

  // Live canvas sizing: debounce wrapper-box resizes and resize the hanzi-writer SVG live.
  useEffect(() => {
    if (labView !== 'stroke') return;
    const box = canvasBoxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    let timer: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      if (entry.contentRect.width < 16) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        const nextSize = computeResponsiveCanvasSize(entry.contentRect.width, 340, 180);
        if (Math.abs(nextSize - activeCanvasSizeRef.current) >= 4) {
          activeCanvasSizeRef.current = nextSize;
          writerRef.current?.updateDimensions({ width: nextSize, height: nextSize, padding: 16 });
          setOverlayCanvasSize(nextSize);
        }
      }, 120);
    });
    observer.observe(box);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [labView]);

  const handleTogglePenOnly = () => {
    const next = !penOnlyRef.current;
    penOnlyRef.current = next;
    setPenOnly(next);
    writePenOnlyPreference(next);
  };

  const handleToggleWritingHand = () => {
    const next: WritingHand = writingHand === 'left' ? 'right' : 'left';
    setWritingHand(next);
    writeWritingHandPreference(next);
  };

  const handleStartQuiz = () => {
    startStageQuiz(drillStage, 0, undefined, 'manual');
  };

  const handleSelectDrillStage = (stage: DrillStage) => {
    startStageQuiz(stage, 0, undefined, 'manual');
  };

  const handleStartGuidedPractice = () => {
    if (stageAdvanceTimerRef.current !== null) {
      window.clearTimeout(stageAdvanceTimerRef.current);
      stageAdvanceTimerRef.current = null;
    }
    cancelHanziAutoplay();
    setRecallAutoplayTrigger(null);
    writerRef.current?.cancelQuiz();
    quizActiveRef.current = false;
    setQuizActive(false);
    const queue = buildGuidedPracticeQueue(allLessonHanzi, recordMap, {
      focusChar: activeItem.char,
      maxChars: 4,
      distractorPool: allBookHanzi,
    });
    setGuidedSessionNonce((n) => n + 1);
    setGuidedSteps(queue);
  };

  const handleHintStroke = () => {
    const w = writerRef.current;
    if (quizActive) {
      if (w && typeof w.highlightStroke === 'function') {
        const targetIdx =
          strokeCount !== null && strokeCount > 0
            ? Math.min(currentStrokeIdx, strokeCount - 1)
            : currentStrokeIdx;
        if (drillStage === 'recall') {
          stageHintsRef.current += 1;
        }
        w.highlightStroke(targetIdx);
        setShowStrokeGuideHint(true);
        setStrokeStatus('Hinting next stroke…');
      }
      return;
    }
    setShowOutline((v) => {
      const next = !v;
      setStrokeStatus(next ? 'Outline guide shown' : 'Outline guide hidden');
      return next;
    });
  };

  const handleClear = () => {
    if (stageAdvanceTimerRef.current !== null) {
      window.clearTimeout(stageAdvanceTimerRef.current);
      stageAdvanceTimerRef.current = null;
    }
    cancelHanziAutoplay();
    setRecallAutoplayTrigger(null);
    const w = writerRef.current;
    const palette = getCanvasHexPalette(isDark);
    if (w) {
      w.cancelQuiz();
      void w.updateColor('outlineColor', palette.traceOutline, { duration: 100 });
      void w.updateColor('radicalColor', palette.radical, { duration: 100 });
      void w.updateColor('strokeColor', palette.stroke, { duration: 100 });
      w.showOutline();
      w.showCharacter();
    }
    quizActiveRef.current = false;
    currentStrokeIdxRef.current = 0;
    setQuizActive(false);
    setCurrentStrokeIdx(0);
    setShowStrokeGuideHint(false);
    setShowOutline(true);
    setHoveredComponentIdx(null);
    setPinnedComponentIdx(null);
    setStrokeStatus('Ready — Pick a stage or tap Practice');
  };

  const handleCheckPinyin = async (e: FormEvent) => {
    e.preventDefault();
    const res = matchToneNumberedPinyin(pinyinInput, activeItem.pinyin, activeItem.tone);
    if (res.matches) {
      setPinyinFeedback({
        ok: true,
        msg: `Correct! ${res.markedInput} (Tone ${activeItem.tone})`,
      });
      await logStudyActivity(`py-${getHanziLexemeId(activeItem)}`, 'language', 5, 4);
      onRefreshData();
    } else {
      setPinyinFeedback({
        ok: false,
        msg: `Got “${res.markedInput || pinyinInput}”. Remember tone number 1–5 (expected: ${activeItem.pinyin}).`,
      });
    }
  };

  // 比一比 Filtered pairs & quiz
  const filteredLookAlikes = useMemo(() => {
    if (lookAlikeUnitFilter === 'all') return BOOK5_LOOK_ALIKES;
    return BOOK5_LOOK_ALIKES.filter((pair) => pair.unitId === lookAlikeUnitFilter);
  }, [lookAlikeUnitFilter]);

  const contrastItems = useMemo(
    () =>
      filteredLookAlikes.flatMap((pair) => [
        {
          pair,
          targetChar: pair.chars[0],
          word: pair.sampleWords[0][0],
          pinyin: pair.pinyins[0],
          gloss: pair.glosses[0],
        },
        {
          pair,
          targetChar: pair.chars[1],
          word: pair.sampleWords[1][0],
          pinyin: pair.pinyins[1],
          gloss: pair.glosses[1],
        },
      ]),
    [filteredLookAlikes]
  );
  const currentContrastQ = contrastItems[contrastQuizIdx % Math.max(1, contrastItems.length)];

  // 多音字 Filtered items & context quiz
  const filteredPolyphones = useMemo(() => {
    if (polyUnitFilter === 'all') return BOOK5_POLYPHONES;
    return BOOK5_POLYPHONES.filter((p) => p.unitIds.includes(polyUnitFilter));
  }, [polyUnitFilter]);

  const polyQuizItems = useMemo(
    () =>
      filteredPolyphones.flatMap((poly) => poly.readings.map((reading) => ({ poly, reading }))),
    [filteredPolyphones]
  );
  const currentPolyQ = polyQuizItems[polyQuizIdx % Math.max(1, polyQuizItems.length)];

  const jumpToCharCanvas = (ch: string) => {
    const hit = HANZI_BY_CHAR.get(ch);
    if (!hit) return;
    setLessonId(hit.lessonId);
    setSelectedChar(hit.char);
    setLabView('stroke');
    setGuidedSteps(null);
    onStateChange?.({ lessonId: hit.lessonId, char: hit.char, mode: 'lesson' });
  };

  const openSentenceCharInLab = (char: string, targetLessonId?: string) => {
    const hit =
      (targetLessonId ? getHanziInLesson(targetLessonId, char) : undefined) ??
      HANZI_BY_CHAR.get(char);
    if (!hit) return;
    jumpToCharCanvas(hit.char);
  };

  const renderPreviewPanel = () => (
    <StudySurface padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--ink)]">读一读 · Words &amp; Example</h3>
        <button
          type="button"
          onClick={() => {
            setLabView('wordweb');
            onStateChange?.({ mode: 'lesson', lessonId, char: activeItem.char });
          }}
          className="min-h-[44px] px-3 rounded-[10px] text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--surface-selected)] transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          Open Word Web
        </button>
      </div>

      {/* Compound selector chips */}
      <div className="flex flex-wrap gap-1.5">
        {previewPlanWords.map((word) => {
          const comp = activeItem.compounds.find((c) => c.word === word);
          const tones: ToneNum[] =
            comp?.tones ?? (word === activeItem.char ? [activeItem.tone] : getWordTones(word));
          const selected = previewTarget === word;
          return (
            <button
              key={`preview-${word}`}
              type="button"
              data-recall-replay="true"
              onClick={() => handleSelectPreviewWord(word)}
              aria-pressed={selected}
              lang="zh-Hans"
              className={`min-h-[44px] px-3 py-1.5 rounded-[10px] border text-sm font-hanzi font-semibold transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--surface-selected)] text-[var(--accent-text)]'
                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--border-strong)]'
              }`}
            >
              <ToneColoredWord text={word} tones={tones} enabled={settings.toneColors} />
            </button>
          );
        })}
      </div>

      {/* Selected word + authentic example sentence */}
      <div className="pt-3 border-t border-[var(--divider)] space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div lang="zh-Hans" className="font-hanzi text-2xl font-semibold leading-tight">
              <ToneColoredWord
                text={previewTarget}
                tones={previewTones}
                enabled={settings.toneColors}
              />
            </div>
            <div className="text-sm text-[var(--ink-secondary-text)]">
              <ToneColoredPinyin
                pinyin={previewPinyin}
                tones={previewTones}
                text={previewTarget}
                enabled={settings.toneColors}
              />
              {previewGloss ? ` · ${previewGloss}` : ''}
            </div>
          </div>
          <IconButton
            label={`Hear ${previewTarget}`}
            variant="secondary"
            data-recall-replay="true"
            onClick={() => handlePlayWord(previewTarget)}
          >
            <Volume2 className="w-4 h-4 text-[var(--accent-text)]" />
          </IconButton>
        </div>

        {previewSentence ? (
          <div className="space-y-1.5 pt-2.5 border-t border-[var(--divider)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                Example sentence · tap any word
              </span>
            </div>
            <InteractiveSentence
              sentence={previewSentence.sentence}
              targetWord={previewSentence.word}
              preTokens={previewSentence.tokens}
              lessonId={activeLesson.id}
              scriptMode={settings.scriptMode}
              toneColors={settings.toneColors}
              voiceGender={settings.voiceGender}
              records={records}
              onRefreshData={onRefreshData}
              popoverMode="floating"
              showPinyin={Boolean(previewSentence.sentencePinyin)}
              sentencePinyin={previewSentence.sentencePinyin}
              translation={previewSentence.translation}
              showAudioButton
              onOpenInHanziLab={openSentenceCharInLab}
            />
          </div>
        ) : (
          <p className="text-xs text-[var(--ink-muted)] pt-2 border-t border-[var(--divider)]">
            No example sentence available for “{previewTarget}” yet.
          </p>
        )}
      </div>

      {/* Inline 造句 composer with live linter feedback */}
      <form
        onSubmit={handleSavePreviewZaoju}
        data-zaoju-composer="true"
        className="pt-3.5 border-t border-[var(--divider)] space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <label htmlFor="hanzi-preview-zaoju-input" className="font-semibold text-[var(--ink)]">
            造句 · Make a sentence with “{previewTarget}”
          </label>
          <span className="text-[var(--ink-muted)] tabular-nums">
            {zaojuDraft.trim().length} chars
          </span>
        </div>
        <div className="flex gap-2">
          <input
            id="hanzi-preview-zaoju-input"
            type="text"
            lang="zh-CN"
            value={zaojuDraft}
            onChange={(e) => {
              setZaojuDraft(e.target.value);
              setZaojuFeedback(null);
            }}
            placeholder={`用“${previewTarget}”写一个句子…`}
            inputMode="text"
            enterKeyHint="done"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--focus-ring)]"
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            busy={zaojuSaving}
            busyLabel="Saving…"
            leadingIcon={<Save className="w-3.5 h-3.5" />}
          >
            Save
          </Button>
        </div>
        {previewLiveIssues.length > 0 && (
          <ul className="space-y-1">
            {previewLiveIssues.slice(0, 3).map((issue, idx) => (
              <li
                key={`${issue.ruleId}-${idx}`}
                className={`text-xs leading-snug flex items-start gap-1.5 ${
                  issue.severity === 'error'
                    ? 'text-[var(--danger-text)]'
                    : 'text-[var(--amber-text)]'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong>{issue.span}</strong> {issue.message}
                  {issue.suggestion ? ` → ${issue.suggestion}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
        {zaojuFeedback && (
          <StatusLine
            tone={zaojuFeedback.ok ? 'success' : 'danger'}
            message={zaojuFeedback.msg}
          />
        )}
      </form>

      {/* Saved 造句 entries for this character — collapsed by default to keep the pane unclipped */}
      {previewZaojuEntries.length > 0 && (
        <div className="pt-3.5 border-t border-[var(--divider)] space-y-2">
          <button
            type="button"
            onClick={() => setSavedZaojuExpanded((prev) => !prev)}
            aria-expanded={savedZaojuExpanded}
            aria-controls="hanzi-saved-zaoju-list"
            className="w-full min-h-[44px] flex items-center justify-between gap-2 rounded-[10px] px-2 -mx-2 text-xs text-left hover:bg-[var(--surface-muted)] transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <span className="font-semibold text-[var(--ink)]">
              Saved 造句 for {activeItem.char}
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[var(--ink-muted)]">
              {formatCount(previewZaojuEntries.length)}
              <ChevronDown
                aria-hidden="true"
                className={`w-4 h-4 transition-[transform] duration-[var(--dur-fast)] ${
                  savedZaojuExpanded ? 'rotate-180' : ''
                }`}
              />
            </span>
          </button>
          {savedZaojuExpanded && (
            <ul
              id="hanzi-saved-zaoju-list"
              className="divide-y divide-[var(--divider)] border-t border-[var(--divider)]"
            >
              {previewZaojuEntries.slice(0, 6).map((entry) => {
                const entryErrors = (entry.lintIssues ?? []).filter((i) => i.severity === 'error');
                return (
                  <li
                    key={entry.id ?? entry.clientId ?? entry.createdAt}
                    className="py-2.5 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink-muted)] mr-2">
                          {entry.targetWord}
                        </span>
                        <span lang="zh-Hans" className="font-hanzi text-sm text-[var(--ink)] break-words">
                          {entry.input}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <IconButton
                          label={`Hear saved sentence: ${entry.input}`}
                          variant="quiet"
                          data-recall-replay="true"
                          onClick={() => handlePlayWord(entry.input)}
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </IconButton>
                        <IconButton
                          label={entry.pinnedToFsrs ? 'Unpin from FSRS' : 'Pin to FSRS'}
                          variant="quiet"
                          active={Boolean(entry.pinnedToFsrs)}
                          onClick={() => void handleTogglePinPreviewZaoju(entry)}
                        >
                          {entry.pinnedToFsrs ? (
                            <PinOff className="w-3.5 h-3.5" />
                          ) : (
                            <Pin className="w-3.5 h-3.5" />
                          )}
                        </IconButton>
                        <IconButton
                          label="Delete sentence"
                          variant="quiet"
                          onClick={() => void handleDeletePreviewZaoju(entry)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </IconButton>
                      </div>
                    </div>
                    <p
                      className={`text-xs ${
                        entryErrors.length > 0
                          ? 'text-[var(--danger-text)]'
                          : 'text-[var(--jade-text)]'
                      }`}
                    >
                      {entryErrors.length > 0 ? entryErrors[0].message : 'Clean sentence'}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </StudySurface>
  );

  const selectLabView = (view: LabView) => {
    setLabView(view);
    onStateChange?.({
      mode: view === 'contrast' ? 'contrast' : 'lesson',
      contrastSubTab: view === 'contrast' ? contrastSubTab : undefined,
      lessonId,
      char: activeItem.char,
    });
  };

  return (
    <>
      {guidedSteps && (
        <GuidedHanziSession
          key={guidedSessionNonce}
          steps={guidedSteps}
          lessonTitle={`L${activeLesson.number} · ${activeLesson.title}`}
          theme={settings.theme}
          voiceGender={settings.voiceGender}
          toneColors={settings.toneColors}
          desiredRetention={settings.desiredRetention}
          onExit={() => setGuidedSteps(null)}
          onRecallSaved={() => onRefreshData()}
        />
      )}
      <div className={guidedSteps ? 'hidden' : 'space-y-5'}>
        {/* Lesson picker and workspace modes */}
        <LessonPicker
          compact={labView === 'stroke'}
          layout="bar"
          selectedLessonId={lessonId}
          onSelectLesson={(id) => {
            const l = getLessonById(id);
            const firstChar = l.hanzi[0]?.char ?? '超';
            setLessonId(id);
            setSelectedChar(firstChar);
            setWorkspaceTab('write');
            setLabView((prev) => prev === 'contrast' ? 'stroke' : prev);
            onStateChange?.({ lessonId: id, char: firstChar, mode: 'lesson' });
          }}
          rightSlot={
            <div
              role="tablist"
              aria-label="Hanzi Lab modes"
              onKeyDown={(e) =>
                handleRovingTabKeyDown(e, LAB_TABS.map((tab) => tab.id), labView, (id) => selectLabView(id as LabView))
              }
              className="bg-[var(--surface-muted)] p-1 rounded-[12px] border border-[var(--border)] grid grid-cols-4 gap-1 w-full sm:w-auto"
            >
              {LAB_TABS.map((tab) => {
                const active = labView === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    data-tab-id={tab.id}
                    tabIndex={active ? 0 : -1}
                    aria-selected={active}
                    aria-label={tab.label}
                    onClick={() => selectLabView(tab.id)}
                    className={`min-h-[44px] rounded-[9px] text-xs px-1.5 sm:px-3 py-1.5 leading-tight transition-colors duration-[var(--dur-fast)] inline-flex items-center justify-center text-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] ${
                      active
                        ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)] font-medium border border-transparent'
                    }`}
                  >
                    {tab.display}
                  </button>
                );
              })}
            </div>
          }
        />

        {labView === 'words' ? (
          <LessonVocabularyGrid
            bookId="b5"
            lessonNumber={activeLesson.number}
            allowUnitScope
            records={records}
            scriptMode={settings.scriptMode}
            voice={settings.voiceGender}
            onRefreshData={onRefreshData}
            onPracticeWriting={(entry) => {
              if (entry.bookId === 'b5') {
                setLabView('stroke');
                setWorkspaceTab('write');
              }
              onPracticeWriting(entry);
            }}
          />
        ) : labView === 'contrast' ? (
          <div className="space-y-5">
            {/* Contrast Trainer header & sub-tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--divider)] pb-3">
              <div
                role="tablist"
                aria-label="Contrast Trainer sections"
                className="bg-[var(--surface-muted)] p-1 rounded-[12px] border border-[var(--border)] inline-grid grid-cols-2 gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={contrastSubTab === 'lookalikes'}
                  onClick={() => {
                    setContrastSubTab('lookalikes');
                    onStateChange?.({ mode: 'contrast', contrastSubTab: 'lookalikes' });
                  }}
                  className={`min-h-[44px] px-3.5 py-1.5 rounded-[9px] text-xs leading-tight transition-colors duration-[var(--dur-fast)] cursor-pointer ${
                    contrastSubTab === 'lookalikes'
                      ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)] font-medium border border-transparent'
                  }`}
                >
                  比一比 Look-Alikes ({formatCount(BOOK5_LOOK_ALIKES.length)})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={contrastSubTab === 'polyphones'}
                  onClick={() => {
                    setContrastSubTab('polyphones');
                    onStateChange?.({ mode: 'contrast', contrastSubTab: 'polyphones' });
                  }}
                  className={`min-h-[44px] px-3.5 py-1.5 rounded-[9px] text-xs leading-tight transition-colors duration-[var(--dur-fast)] cursor-pointer ${
                    contrastSubTab === 'polyphones'
                      ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)] font-medium border border-transparent'
                  }`}
                >
                  多音字 Polyphones ({formatCount(BOOK5_POLYPHONES.length)})
                </button>
              </div>

              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setLabView('stroke');
                  onStateChange?.({ mode: 'lesson', lessonId, char: activeItem?.char });
                }}
                leadingIcon={<ArrowLeft className="w-3.5 h-3.5" />}
              >
                Back to Stroke Lab
              </Button>
            </div>

            {/* Focus switcher: Quick Quiz vs Reference Cards */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Contrast Trainer view"
                className="grid grid-cols-2 gap-1 p-1 rounded-[12px] bg-[var(--surface-muted)] border border-[var(--border)] w-full sm:w-auto sm:min-w-[300px]"
              >
                {(
                  [
                    { id: 'quiz', label: 'Quick Quiz' },
                    { id: 'reference', label: 'Reference Cards' },
                  ] as const
                ).map((view) => {
                  const active = contrastView === view.id;
                  return (
                    <button
                      key={view.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setContrastView(view.id)}
                      className={`min-h-[44px] px-3 rounded-[9px] text-xs font-semibold transition-colors duration-[var(--dur-fast)] cursor-pointer ${
                        active
                          ? 'bg-[var(--surface)] text-[var(--ink)] shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                      }`}
                    >
                      {view.label}
                    </button>
                  );
                })}
              </div>

              {/* Unit Filter Pills */}
              {contrastSubTab === 'lookalikes' ? (
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'all', label: `All (${formatCount(BOOK5_LOOK_ALIKES.length)})` },
                      { id: 'unit-1', label: 'Unit 1' },
                      { id: 'unit-2', label: 'Unit 2' },
                      { id: 'unit-3', label: 'Unit 3' },
                      { id: 'unit-4', label: 'Unit 4' },
                      { id: 'final', label: 'Final' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        setLookAlikeUnitFilter(f.id);
                        setContrastQuizIdx(0);
                        setContrastChoice(null);
                      }}
                      className={`min-h-[44px] px-3 rounded-[10px] text-xs font-medium border transition-colors duration-[var(--dur-fast)] cursor-pointer ${
                        lookAlikeUnitFilter === f.id
                          ? 'bg-[var(--surface-selected)] text-[var(--accent-text)] border-[var(--accent)] font-semibold'
                          : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'all', label: `All (${formatCount(BOOK5_POLYPHONES.length)})` },
                      { id: 'unit-1', label: 'Unit 1' },
                      { id: 'unit-2', label: 'Unit 2' },
                      { id: 'unit-3', label: 'Unit 3' },
                      { id: 'unit-4', label: 'Unit 4' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        setPolyUnitFilter(f.id);
                        setPolyQuizIdx(0);
                        setPolyChoicePinyin(null);
                      }}
                      className={`min-h-[44px] px-3 rounded-[10px] text-xs font-medium border transition-colors duration-[var(--dur-fast)] cursor-pointer ${
                        polyUnitFilter === f.id
                          ? 'bg-[var(--surface-selected)] text-[var(--accent-text)] border-[var(--accent)] font-semibold'
                          : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {contrastSubTab === 'lookalikes' ? (
              <div className="space-y-5">
                {/* Contrast Discrimination Quiz */}
                <div className={contrastView === 'quiz' ? '' : 'hidden'}>
                  {currentContrastQ && (
                    <StudySurface padding="lg" elevated className="max-w-3xl mx-auto space-y-5">
                      <div className="flex items-baseline justify-between gap-3">
                        <div className="space-y-0.5">
                          <h2 className="text-base font-semibold text-[var(--ink)]">
                            比一比 · Discrimination Check
                          </h2>
                          <p className="text-xs text-[var(--ink-muted)]">
                            Select the matching character by radical and meaning.
                          </p>
                        </div>
                        <span className="font-mono tabular-nums text-xs text-[var(--ink-muted)] shrink-0">
                          {(contrastQuizIdx % contrastItems.length) + 1} / {contrastItems.length}
                        </span>
                      </div>

                      <div className="pt-4 border-t border-[var(--divider)] flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                        <div className="space-y-1">
                          <div className="text-xs text-[var(--ink-muted)]">
                            {formatUnitLabel(currentContrastQ.pair.unitId)}
                          </div>
                          <div className="text-xl font-semibold text-[var(--ink)]">
                            <span lang="zh-Latn" className="font-pinyin text-[var(--accent-text)]">
                              {currentContrastQ.pinyin}
                            </span>{' '}
                            — {currentContrastQ.gloss}
                          </div>
                          <div className="text-sm text-[var(--ink-secondary-text)]">
                            Phrase:{' '}
                            <span lang="zh-Hans" className="font-hanzi font-medium text-[var(--ink)]">
                              {currentContrastQ.word.replace(currentContrastQ.targetChar, '□')}
                            </span>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 divide-x divide-[var(--divider)] rounded-[14px] border border-[var(--border)] bg-[var(--canvas-paper)] overflow-hidden shrink-0">
                          {currentContrastQ.pair.chars.map((ch) => {
                            const chosen = contrastChoice === ch;
                            const isCorrect = ch === currentContrastQ.targetChar;
                            return (
                              <button
                                key={ch}
                                type="button"
                                lang="zh-Hans"
                                onClick={() => {
                                  setContrastChoice(ch);
                                  handlePlayWord(currentContrastQ.word);
                                }}
                                className={`w-24 h-24 font-hanzi text-5xl font-semibold flex items-center justify-center transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[var(--focus-ring)] ${
                                  contrastChoice
                                    ? isCorrect
                                      ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                                      : chosen
                                        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                        : 'text-[var(--ink-muted)]'
                                    : 'text-[var(--ink)] hover:bg-[var(--surface-selected)]'
                                }`}
                              >
                                {ch}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {contrastChoice && (
                        <div className="panel-reveal pt-3 border-t border-[var(--divider)] flex flex-wrap items-center justify-between gap-3">
                          <InlineNotice
                            tone={
                              contrastChoice === currentContrastQ.targetChar ? 'success' : 'danger'
                            }
                            className="flex-1 min-w-[220px]"
                          >
                            {currentContrastQ.pair.distinctionHint}
                          </InlineNotice>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              setContrastChoice(null);
                              setContrastQuizIdx((i) => i + 1);
                            }}
                          >
                            Next Pair
                          </Button>
                        </div>
                      )}
                    </StudySurface>
                  )}
                </div>

                {/* Look-Alike (比一比) Reference Cards */}
                <div
                  className={`${
                    contrastView === 'reference' ? '' : 'hidden'
                  } grid grid-cols-1 md:grid-cols-2 gap-4`}
                >
                  {filteredLookAlikes.map((pair) => {
                    const rad0 = HANZI_BY_CHAR.get(pair.chars[0])?.radical;
                    const rad1 = HANZI_BY_CHAR.get(pair.chars[1])?.radical;
                    const radicalsDiffer = Boolean(rad0 && rad1 && rad0 !== rad1);
                    const rads = [rad0, rad1];
                    return (
                      <div
                        key={pair.id}
                        className="rounded-[16px] bg-[var(--surface)] border border-[var(--border)] overflow-hidden flex flex-col"
                      >
                        <div className="grid grid-cols-2 divide-x divide-[var(--divider)] flex-1">
                          {[0, 1].map((idx) => {
                            const ch = pair.chars[idx];
                            const hasLessonEntry = HANZI_BY_CHAR.has(ch);
                            const radical = rads[idx];
                            return (
                              <div key={idx} className="p-4 flex flex-col gap-2.5">
                                <div className="flex items-start justify-between gap-2">
                                  <button
                                    type="button"
                                    disabled={!hasLessonEntry}
                                    onClick={() => jumpToCharCanvas(ch)}
                                    title={
                                      hasLessonEntry
                                        ? `Open ${ch} in Stroke Lab`
                                        : 'Not in Book 5 stroke library'
                                    }
                                    lang="zh-Hans"
                                    className={`min-h-[56px] min-w-[56px] px-2 rounded-[12px] border border-[var(--border)] bg-[var(--canvas-paper)] font-hanzi text-4xl font-semibold inline-flex items-center justify-center transition-colors duration-[var(--dur-fast)] ${
                                      hasLessonEntry
                                        ? 'hover:border-[var(--accent)] hover:bg-[var(--surface-selected)] cursor-pointer'
                                        : 'cursor-default text-[var(--ink-muted)]'
                                    }`}
                                  >
                                    {ch}
                                  </button>
                                  {radical && (
                                    <span
                                      className={`inline-flex items-center px-2 py-0.5 rounded-[6px] text-xs font-medium shrink-0 ${
                                        radicalsDiffer || !(rad0 && rad1)
                                          ? 'bg-[var(--seal-soft)] text-[var(--seal-text)]'
                                          : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                                      }`}
                                    >
                                      {radical}
                                    </span>
                                  )}
                                </div>

                                <div>
                                  <div lang="zh-Latn" className="font-pinyin text-sm font-semibold text-[var(--accent-text)]">
                                    {pair.pinyins[idx]}
                                  </div>
                                  <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                                    {pair.glosses[idx]}
                                  </div>
                                </div>

                                <div className="flex flex-wrap gap-1.5 mt-auto pt-1">
                                  {pair.sampleWords[idx].map((word) => {
                                    const isPlaying = playingWord === word;
                                    return (
                                      <button
                                        key={word}
                                        type="button"
                                        onClick={() => handlePlayWord(word)}
                                        className={`min-h-[44px] px-2.5 py-1.5 rounded-[10px] border text-xs font-hanzi font-medium inline-flex items-center gap-1.5 transition-colors duration-[var(--dur-fast)] cursor-pointer ${
                                          isPlaying
                                            ? 'border-[var(--accent)] bg-[var(--surface-selected)] text-[var(--accent-text)]'
                                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--border-strong)]'
                                        }`}
                                      >
                                        <span>{word}</span>
                                        <Volume2
                                          className={`w-3.5 h-3.5 shrink-0 ${
                                            isPlaying
                                              ? 'text-[var(--accent-text)]'
                                              : 'text-[var(--ink-muted)]'
                                          }`}
                                          aria-hidden="true"
                                        />
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="px-4 py-3 border-t border-[var(--divider)] bg-[var(--bg)] text-xs text-[var(--ink-secondary-text)] flex flex-wrap items-baseline justify-between gap-2">
                          <span className="leading-relaxed">
                            <strong className="text-[var(--ink)] font-semibold">Distinction:</strong>{' '}
                            {pair.distinctionHint}
                          </span>
                          <span className="text-xs font-medium text-[var(--ink-muted)] shrink-0">
                            {formatUnitLabel(pair.unitId)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* 多音字 POLYPHONE CONTRAST TRAINER */
              <div className="space-y-5">
                {/* Context Pronunciation Quiz */}
                <div className={contrastView === 'quiz' ? '' : 'hidden'}>
                  {currentPolyQ && (
                    <StudySurface padding="lg" elevated className="max-w-3xl mx-auto space-y-5">
                      <div className="flex items-baseline justify-between gap-3">
                        <div className="space-y-0.5">
                          <h2 className="text-base font-semibold text-[var(--ink)]">
                            多音字 · Context Pronunciation Check
                          </h2>
                          <p className="text-xs text-[var(--ink-muted)]">
                            Choose the reading required by meaning and sentence context.
                          </p>
                        </div>
                        <span className="font-mono tabular-nums text-xs text-[var(--ink-muted)] shrink-0">
                          {(polyQuizIdx % polyQuizItems.length) + 1} / {polyQuizItems.length}
                        </span>
                      </div>

                      <div className="pt-4 border-t border-[var(--divider)] flex flex-col md:flex-row md:items-center justify-between gap-5">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
                            <span className="px-2 py-0.5 rounded-[6px] bg-[var(--amber-soft)] text-[var(--amber-text)] font-medium">
                              {currentPolyQ.reading.lessonRef}
                            </span>
                            <span>Meaning cue: {currentPolyQ.reading.gloss}</span>
                          </div>
                          <div className="flex items-center gap-3 flex-wrap">
                            <span
                              lang="zh-Hans"
                              className="font-hanzi text-4xl font-semibold text-[var(--seal-text)]"
                            >
                              {currentPolyQ.poly.char}
                            </span>
                            <span lang="zh-Hans" className="font-hanzi text-lg text-[var(--ink)]">
                              {currentPolyQ.reading.contextBlankPrompt}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2 shrink-0">
                          {currentPolyQ.poly.readings.map((r) => {
                            const picked = polyChoicePinyin === r.pinyin;
                            const isRight = r.pinyin === currentPolyQ.reading.pinyin;
                            return (
                              <button
                                key={r.pinyin}
                                type="button"
                                onClick={async () => {
                                  setPolyChoicePinyin(r.pinyin);
                                  handlePlayWord(currentPolyQ.reading.contextSentence);
                                  await logStudyActivity(
                                    `poly-${currentPolyQ.poly.char}`,
                                    'language',
                                    6,
                                    isRight ? 4 : 2
                                  );
                                  onRefreshData();
                                }}
                                className={`min-h-[48px] px-4 py-2 rounded-[10px] border text-sm font-pinyin font-semibold transition-colors duration-[var(--dur-fast)] cursor-pointer ${
                                  polyChoicePinyin
                                    ? isRight
                                      ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade-text)]'
                                      : picked
                                        ? 'bg-[var(--danger-soft)] border-[var(--danger-fill)] text-[var(--danger-text)]'
                                        : 'border-[var(--divider)] bg-[var(--surface)] text-[var(--ink-muted)]'
                                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] hover:bg-[var(--surface-selected)]'
                                }`}
                              >
                                {r.pinyin}{' '}
                                <span className="text-xs">T{r.tone}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {polyChoicePinyin && (
                        <div className="panel-reveal pt-3 border-t border-[var(--divider)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <InlineNotice
                            tone={
                              polyChoicePinyin === currentPolyQ.reading.pinyin
                                ? 'success'
                                : 'danger'
                            }
                            className="flex-1"
                          >
                            <div className="space-y-1">
                              <InteractiveSentence
                                sentence={currentPolyQ.reading.contextSentence}
                                targetWord={currentPolyQ.poly.char}
                                lessonId={activeLesson.id}
                                scriptMode={settings.scriptMode}
                                toneColors={settings.toneColors}
                                voiceGender={settings.voiceGender}
                                records={records}
                                onRefreshData={onRefreshData}
                                popoverMode="inline"
                                onOpenInHanziLab={openSentenceCharInLab}
                              />
                              <div className="text-xs text-[var(--ink-muted)]">
                                {currentPolyQ.poly.summaryHint}
                              </div>
                            </div>
                          </InlineNotice>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              setPolyChoicePinyin(null);
                              setPolyQuizIdx((i) => i + 1);
                            }}
                          >
                            Next Sentence
                          </Button>
                        </div>
                      )}
                    </StudySurface>
                  )}
                </div>

                {/* Book 5 Polyphone Reference Cards */}
                <div
                  className={`${
                    contrastView === 'reference' ? '' : 'hidden'
                  } grid grid-cols-1 md:grid-cols-2 gap-4`}
                >
                  {filteredPolyphones.map((poly) => {
                    const inCanvas = HANZI_BY_CHAR.has(poly.char);
                    const evo = getPolyphoneEvolution(poly.char);
                    return (
                      <div
                        key={poly.id}
                        className="rounded-[16px] bg-[var(--surface)] border border-[var(--border)] overflow-hidden"
                      >
                        <div className="p-4 flex items-start gap-3.5 border-b border-[var(--divider)]">
                          <button
                            type="button"
                            disabled={!inCanvas}
                            onClick={() => jumpToCharCanvas(poly.char)}
                            title={inCanvas ? 'Open in Stroke Lab' : 'Book 5 review polyphone'}
                            lang="zh-Hans"
                            className={`min-h-[54px] min-w-[54px] px-2 rounded-[12px] border border-[var(--border)] bg-[var(--canvas-paper)] font-hanzi text-3xl font-semibold flex items-center justify-center shrink-0 transition-colors duration-[var(--dur-fast)] ${
                              inCanvas
                                ? 'hover:border-[var(--accent)] hover:bg-[var(--surface-selected)] cursor-pointer'
                                : 'cursor-default'
                            }`}
                          >
                            {poly.char}
                          </button>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap gap-1.5">
                              {poly.unitIds.map((u) => (
                                <span
                                  key={u}
                                  className="px-2 py-0.5 rounded-[6px] bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink-muted)]"
                                >
                                  {formatUnitLabel(u)}
                                </span>
                              ))}
                              {evo && evo.priorEntries.length > 0 && (
                                <span className="px-2 py-0.5 rounded-[6px] bg-[var(--amber-soft)] text-[var(--amber-text)] text-xs font-medium">
                                  From B{evo.priorEntries[0].book}·L{evo.priorEntries[0].lesson}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[var(--ink-secondary-text)] leading-snug">
                              {poly.summaryHint}
                            </p>
                            {evo && (
                              <p className="text-xs text-[var(--amber-text)] leading-snug">
                                Books 1–4 Bridge: {evo.summary}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="divide-y divide-[var(--divider)]">
                          {poly.readings.map((r) => (
                            <div key={r.pinyin} className="p-4 space-y-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-baseline gap-2 min-w-0">
                                  <span
                                    lang="zh-Latn"
                                    className={`font-pinyin font-semibold text-sm tone-${r.tone}`}
                                  >
                                    {r.pinyin}
                                  </span>
                                  <span className="text-xs text-[var(--ink-muted)] truncate">
                                    {r.gloss}
                                  </span>
                                </div>
                                <IconButton
                                  label={`Play ${r.pinyin} example`}
                                  variant="quiet"
                                  onClick={() => handlePlayWord(r.contextSentence)}
                                >
                                  <Volume2 className="w-4 h-4 text-[var(--accent-text)]" />
                                </IconButton>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {r.exampleWords.map((ew) => {
                                  const isPlaying = playingWord === ew;
                                  return (
                                    <button
                                      key={ew}
                                      type="button"
                                      onClick={() => handlePlayWord(ew)}
                                      className={`min-h-[44px] px-3 py-1.5 rounded-[10px] border text-xs font-hanzi font-medium inline-flex items-center gap-1.5 transition-colors duration-[var(--dur-fast)] cursor-pointer ${
                                        isPlaying
                                          ? 'border-[var(--accent)] bg-[var(--surface-selected)] text-[var(--accent-text)]'
                                          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--border-strong)]'
                                      }`}
                                    >
                                      <span>{ew}</span>
                                      <Volume2
                                        className={`w-3.5 h-3.5 shrink-0 ${
                                          isPlaying
                                            ? 'text-[var(--accent-text)]'
                                            : 'text-[var(--ink-muted)]'
                                        }`}
                                        aria-hidden="true"
                                      />
                                    </button>
                                  );
                                })}
                              </div>
                              <div className="space-y-1 text-[var(--ink-muted)]">
                                <InteractiveSentence
                                  sentence={r.contextSentence}
                                  targetWord={poly.char}
                                  lessonId={activeLesson.id}
                                  scriptMode={settings.scriptMode}
                                  toneColors={settings.toneColors}
                                  voiceGender={settings.voiceGender}
                                  records={records}
                                  onRefreshData={onRefreshData}
                                  popoverMode="inline"
                                  onOpenInHanziLab={openSentenceCharInLab}
                                />
                                <span className="font-mono text-xs">({r.lessonRef})</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : labView === 'wordweb' ? (
          /* View 2: Interactive 读一读 Word Web */
          <div className="space-y-5">
            {/* Horizontal character selector strip */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                <span className="font-medium">
                  第{activeLesson.number}课 · {activeLesson.title} ({formatCount(allLessonHanzi.length)} characters)
                </span>
                <span>
                  Main {formatCount(activeLesson.hanzi.length)}
                  {activeLesson.readingHanzi.length > 0
                    ? ` · Reading ${formatCount(activeLesson.readingHanzi.length)}`
                    : ''}
                </span>
              </div>
              <div className="flex items-stretch gap-2 overflow-x-auto scrollbar-none pb-1">
                {allLessonHanzi.map((h) => {
                  const active = activeItem.char === h.char;
                  const lexId = getHanziLexemeId(h);
                  const isReading = Boolean(h.isReadingOnly);
                  const mastered =
                    computeHanziMastery(recordMap.get(lexId)).tier === 'mastered';
                  return (
                    <button
                      key={isReading ? `web-read-${h.char}` : `web-${lexId}`}
                      type="button"
                      onClick={() => {
                        setSelectedChar(h.char);
                        onStateChange?.({ mode: 'lesson', lessonId, char: h.char });
                      }}
                      className={`min-h-[54px] min-w-[54px] shrink-0 px-3 py-2 rounded-[10px] border text-center transition-colors duration-[var(--dur-fast)] flex flex-col items-center justify-center cursor-pointer ${
                        active
                          ? 'bg-[var(--surface-selected)] border-[var(--accent)]'
                          : mastered
                            ? 'bg-[var(--mastery-gold-soft)] border-[var(--mastery-gold-border)]'
                            : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <span
                        lang="zh-Hans"
                        className={`font-hanzi text-2xl leading-none font-medium ${
                          settings.toneColors ? `tone-${h.tone}` : ''
                        }`}
                      >
                        {h.char}
                      </span>
                      <span lang="zh-Latn" className="text-xs font-pinyin text-[var(--ink-muted)] mt-1 leading-none">
                        {h.pinyin}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Centered calm Word Web focal study sheet */}
            <StudySurface padding="lg" elevated className="max-w-3xl mx-auto space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="flex items-start gap-5">
                  <div
                    lang="zh-Hans"
                    className={`font-hanzi text-6xl font-semibold leading-none ${
                      settings.toneColors ? `tone-${activeItem.tone}` : 'text-[var(--ink)]'
                    }`}
                  >
                    {activeItem.char}
                  </div>
                  <div className="space-y-1.5 pt-1">
                    <div className="flex flex-wrap items-baseline gap-2.5">
                      <span lang="zh-Latn" className="font-pinyin text-lg font-semibold text-[var(--accent-text)]">
                        {activeItem.pinyin}
                      </span>
                      {activeItem.traditional !== activeItem.char && (
                        <span
                          lang="zh-Hant"
                          className="font-hanzi text-lg text-[var(--ink-muted)]"
                          title="Traditional form"
                        >
                          ({activeItem.traditional})
                        </span>
                      )}
                    </div>
                    <div className="text-base font-medium text-[var(--ink)]">{activeItem.gloss}</div>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-[6px] bg-[var(--seal-soft)] text-[var(--seal-text)] font-medium">
                        {activeItem.radical} · {activeItem.radicalName}
                      </span>
                      {activeItem.isReadingOnly && (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-[6px] bg-[var(--surface-muted)] text-[var(--ink-muted)] font-medium">
                          Reading 生字
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <IconButton
                    label={`Hear pronunciation for ${activeItem.char}`}
                    variant="secondary"
                    onClick={() => handlePlayWord(activeItem.char)}
                  >
                    <Volume2 className="w-5 h-5 text-[var(--accent-text)]" />
                  </IconButton>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setLabView('stroke');
                      onStateChange?.({ mode: 'lesson', lessonId, char: activeItem.char });
                    }}
                    leadingIcon={<Pencil className="w-3.5 h-3.5" />}
                  >
                    Stroke Lab
                  </Button>
                </div>
              </div>

              <div className="pt-5 border-t border-[var(--divider)] space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[var(--ink)]">
                    读一读 · Compound Web
                  </h2>
                  <span className="text-xs text-[var(--ink-muted)]">Select a compound below</span>
                </div>

                {activeItem.compounds.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                    {activeItem.compounds.map((comp) => {
                      const isPlaying = playingWord === comp.word;
                      const isSelected = previewTarget === comp.word;
                      return (
                        <button
                          key={comp.word}
                          type="button"
                          onClick={() => {
                            setPreviewWord(comp.word);
                            handlePlayWord(comp.word);
                          }}
                          className={`min-h-[56px] rounded-[12px] border px-3.5 py-2.5 flex items-center justify-between gap-2.5 transition-colors duration-[var(--dur-fast)] text-left cursor-pointer ${
                            isSelected || isPlaying
                              ? 'border-[var(--accent)] bg-[var(--surface-selected)]'
                              : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <div className="min-w-0">
                            <span
                              lang="zh-Hans"
                              className="block font-hanzi text-lg font-semibold leading-tight"
                            >
                              <ToneColoredWord
                                text={comp.word}
                                tones={comp.tones}
                                enabled={settings.toneColors}
                              />
                            </span>
                            <span className="block text-xs text-[var(--ink-muted)] truncate mt-0.5">
                              {comp.pinyin} · {comp.gloss}
                            </span>
                          </div>
                          <Volume2
                            className={`w-4 h-4 shrink-0 ${
                              isPlaying ? 'text-[var(--accent-text)]' : 'text-[var(--ink-muted)]'
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="py-6 text-center text-sm text-[var(--ink-muted)]">
                    No morphological compounds listed for “{activeItem.char}” in this lesson.
                  </div>
                )}
              </div>
            </StudySurface>

            {/* Shared preview, example sentence & inline 造句 composer */}
            <div className="max-w-3xl mx-auto">{renderPreviewPanel()}</div>

            {/* Collapsed disclosure for all lesson compounds */}
            <div className="max-w-3xl mx-auto">
              <DisclosureRow
                title="All Lesson Compounds · 本课词语网"
                subtitle={`L${activeLesson.number} · ${formatCount(allLessonHanzi.length)} characters`}
                defaultOpen={false}
              >
                <div className="divide-y divide-[var(--divider)]">
                  {allLessonHanzi.map((h) => {
                    const isSelected = h.char === activeItem.char;
                    return (
                      <div
                        key={`all-${h.isReadingOnly ? 'read-' : ''}${h.char}`}
                        className={`py-3 flex flex-col sm:flex-row sm:items-center gap-3 ${
                          isSelected ? 'bg-[var(--accent-soft)] -mx-2 px-2 rounded-[10px]' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedChar(h.char);
                            onStateChange?.({ mode: 'lesson', lessonId, char: h.char });
                          }}
                          className="min-h-[44px] sm:w-32 shrink-0 flex items-center gap-2.5 text-left rounded-[10px] px-2 py-1 hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
                        >
                          <span
                            lang="zh-Hans"
                            className={`font-hanzi text-2xl font-semibold leading-none ${
                              settings.toneColors ? `tone-${h.tone}` : ''
                            }`}
                          >
                            {h.char}
                          </span>
                          <span className="min-w-0">
                            <span lang="zh-Latn" className="block font-pinyin text-xs text-[var(--ink)] truncate">
                              {h.pinyin}
                            </span>
                            <span className="block text-xs text-[var(--ink-muted)] truncate">
                              {h.gloss}
                            </span>
                          </span>
                        </button>

                        <div className="flex flex-wrap gap-1.5 flex-1">
                          {h.compounds.length > 0 ? (
                            h.compounds.map((comp) => {
                              const isPlaying = playingWord === comp.word;
                              return (
                                <button
                                  key={`${h.char}-${comp.word}`}
                                  type="button"
                                  onClick={() => handlePlayWord(comp.word)}
                                  className={`min-h-[44px] px-3 py-1.5 rounded-[10px] border inline-flex items-center gap-2 text-xs transition-colors cursor-pointer ${
                                    isPlaying
                                      ? 'border-[var(--accent)] bg-[var(--surface-selected)] text-[var(--accent-text)]'
                                      : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] text-[var(--ink)]'
                                  }`}
                                >
                                  <span lang="zh-Hans" className="font-hanzi text-sm font-semibold">
                                    <ToneColoredWord
                                      text={comp.word}
                                      tones={comp.tones}
                                      enabled={settings.toneColors}
                                    />
                                  </span>
                                  <span className="text-[var(--ink-muted)]">{comp.gloss}</span>
                                  <Volume2
                                    className={`w-3.5 h-3.5 shrink-0 ${
                                      isPlaying
                                        ? 'text-[var(--accent-text)]'
                                        : 'text-[var(--ink-muted)]'
                                    }`}
                                    aria-hidden="true"
                                  />
                                </button>
                              );
                            })
                          ) : (
                            <span className="min-h-[44px] inline-flex items-center text-xs text-[var(--ink-muted)]">
                              No listed compounds
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </DisclosureRow>
            </div>
          </div>
        ) : (
          /* View 1: Stroke Lab (写一写) — Writing-First Calligraphy Desk */
          <div data-hanzi-workspace="true" className="@container/workspace">
            <div className="@container flex flex-col space-y-3 @[860px]/workspace:h-[calc(100dvh-var(--safe-top)-var(--safe-bottom)-11.25rem)] @[860px]/workspace:max-h-[960px] @[860px]/workspace:overflow-hidden">
              {/* Mobile-only compact horizontal mastery strip */}
              <div className="@[860px]:hidden">
                <CharacterRail
                  layout="mobile"
                  lessonNumber={activeLesson.number}
                  mainHanzi={activeLesson.hanzi}
                  readingHanzi={activeLesson.readingHanzi}
                  selectedChar={activeItem.char}
                  recordMap={recordMap}
                  drillStagesDone={drillStagesDone}
                  toneColors={settings.toneColors}
                  masteredCount={lessonMasteryCount}
                  totalCount={allLessonHanzi.length}
                  onSelectChar={selectLessonChar}
                  onStepChar={stepLessonChar}
                  onStartGuidedPractice={handleStartGuidedPractice}
                />
              </div>

              {/* Mobile-only workspace pane switcher (Write / Details / Words) */}
              <div className="@[860px]:hidden">
                <div
                  role="tablist"
                  aria-label="Hanzi workspace panes"
                  className="grid grid-cols-3 gap-1 border-b border-[var(--divider)]"
                >
                  {(
                    [
                      { id: 'write' as const, label: 'Write' },
                      { id: 'details' as const, label: 'Details' },
                      { id: 'preview' as const, label: 'Words' },
                    ] as const
                  ).map((t) => {
                    const active = workspaceTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setWorkspaceTab(t.id)}
                        className={`min-h-[44px] -mb-px px-2 text-sm border-b-2 transition-[border-color,color] duration-[180ms] ease-[var(--ease-out)] cursor-pointer ${
                          active
                            ? 'border-[var(--accent-fill)] text-[var(--accent-text)] font-semibold'
                            : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] font-medium'
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Responsive 3-column calligraphy desk */}
              <div className="grid grid-cols-1 @[860px]:grid-cols-12 gap-5 @[860px]/workspace:min-h-0 @[860px]/workspace:flex-1 @[860px]/workspace:grid-rows-1">
                {/* Left Rail: Desktop sticky CharacterRail */}
                <aside
                  className={`hidden @[860px]:block @[860px]/workspace:flex @[860px]/workspace:flex-col @[860px]:sticky @[860px]:top-[calc(var(--safe-top)+1rem)] @[860px]/workspace:min-h-0 @[860px]/workspace:overflow-hidden ${
                    railCollapsed
                      ? '@[860px]:col-span-1 @[1060px]:col-span-1'
                      : '@[860px]:col-span-3 @[1060px]:col-span-3'
                  } ${
                    writingHand === 'left' ? '@[860px]:order-3' : '@[860px]:order-1'
                  }`}
                >
                  <CharacterRail
                    layout="desktop"
                    collapsed={railCollapsed}
                    onToggleCollapsed={toggleRailCollapsed}
                    lessonNumber={activeLesson.number}
                    mainHanzi={activeLesson.hanzi}
                    readingHanzi={activeLesson.readingHanzi}
                    selectedChar={activeItem.char}
                    recordMap={recordMap}
                    drillStagesDone={drillStagesDone}
                    toneColors={settings.toneColors}
                    masteredCount={lessonMasteryCount}
                    totalCount={allLessonHanzi.length}
                    onSelectChar={selectLessonChar}
                    onStepChar={stepLessonChar}
                    onStartGuidedPractice={handleStartGuidedPractice}
                    scrollClassName="@[860px]:max-h-[calc(100dvh-9.5rem)] overflow-y-auto overscroll-contain pr-1 space-y-2"
                  />
                </aside>

                {/* Center: Writing-First 米字格 Calligraphy Desk */}
                <section
                  className={`${
                    workspaceTab === 'write' ? '' : 'hidden @[860px]:block'
                  } ${
                    railCollapsed
                      ? '@[860px]:col-span-5 @[1060px]:col-span-6'
                      : '@[860px]:col-span-4 @[1060px]:col-span-5'
                  } @[860px]:sticky @[860px]:top-[calc(var(--safe-top)+1rem)] @[860px]/workspace:min-h-0 @[860px]/workspace:overflow-y-auto @[860px]/workspace:overscroll-contain ${
                    writingHand === 'left' ? '@[860px]:order-1' : '@[860px]:order-2'
                  }`}
                >
                  <StudySurface padding="md" elevated className="@container flex flex-col items-center space-y-4 @[860px]/workspace:space-y-2">
                    {/* Compact active character header directly above canvas */}
                    <div className="w-full flex items-center justify-between gap-3">
                      <div className="flex items-baseline gap-2.5 min-w-0">
                        <span
                          lang="zh-Hans"
                          className={`font-hanzi text-3xl font-semibold leading-none shrink-0 ${
                            settings.toneColors ? `tone-${activeItem.tone}` : 'text-[var(--ink)]'
                          }`}
                        >
                          {activeItem.char}
                        </span>
                        <span lang="zh-Latn" className="font-pinyin text-base font-medium text-[var(--accent-text)] shrink-0">
                          {activeItem.pinyin}
                        </span>
                        <span className="text-sm text-[var(--ink-muted)] truncate">
                          {activeItem.gloss}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isActiveDurableMastered ? (
                          <SealStamp
                            label="写会"
                            scriptMode={settings.scriptMode}
                            ariaLabel="Stroke mastery earned"
                            size="sm"
                            animate={writeStampVisible}
                          />
                        ) : hasActiveDurableWritingPractice ? (
                          <SealStamp
                            label="已练"
                            scriptMode={settings.scriptMode}
                            ariaLabel="Writing practice saved"
                            size="sm"
                          />
                        ) : null}
                        <div className="hidden @[860px]/workspace:flex items-center gap-1 shrink-0">
                          <IconButton
                            label="Pencil Only"
                            variant="secondary"
                            active={penOnly}
                            onClick={handleTogglePenOnly}
                          >
                            <PenTool className="w-4 h-4" aria-hidden="true" />
                          </IconButton>
                          <IconButton
                            label={`Writing hand: ${
                              writingHand === 'left' ? 'Left-Handed' : 'Right-Handed'
                            }`}
                            variant="secondary"
                            active={writingHand === 'left'}
                            onClick={handleToggleWritingHand}
                          >
                            <span className="text-xs font-semibold leading-none" aria-hidden="true">
                              {writingHand === 'left' ? 'L' : 'R'}
                            </span>
                          </IconButton>
                        </div>
                        <IconButton
                          label={`Hear ${activeItem.char}`}
                          variant="quiet"
                          data-recall-replay="true"
                          onClick={() => handlePlayWord(activeItem.char)}
                        >
                          <Volume2 className="w-4 h-4 text-[var(--accent-text)]" />
                        </IconButton>
                      </div>
                    </div>

                    {/* Reserved square 米字格 drawing surface */}
                    <div
                      ref={canvasBoxRef}
                      className="relative w-[var(--canvas-desk-size)] max-w-full xl:max-w-[340px] aspect-square shrink-0 rounded-[14px] border border-[var(--border-strong)] bg-[var(--canvas-paper)] overflow-hidden flex items-center justify-center"
                    >
                      <svg
                        viewBox="0 0 260 260"
                        aria-hidden="true"
                        className="absolute inset-0 w-full h-full pointer-events-none"
                      >
                        <line x1="130" y1="0" x2="130" y2="260" stroke="var(--canvas-grid)" strokeWidth="1" strokeDasharray="4 4" />
                        <line x1="0" y1="130" x2="260" y2="130" stroke="var(--canvas-grid)" strokeWidth="1" strokeDasharray="4 4" />
                        <line x1="0" y1="0" x2="260" y2="260" stroke="var(--canvas-grid)" strokeWidth="1" strokeDasharray="4 4" />
                        <line x1="260" y1="0" x2="0" y2="260" stroke="var(--canvas-grid)" strokeWidth="1" strokeDasharray="4 4" />
                      </svg>

                      <div
                        ref={writerContainerRef}
                        className="hanzi-canvas relative z-10 w-full h-full [&>svg]:w-full [&>svg]:h-full"
                      />
                      <StrokeGuideOverlay
                        medians={strokeMedians}
                        strokeIndex={currentStrokeIdx}
                        size={overlayCanvasSize}
                        padding={16}
                        visible={
                          quizActive &&
                          (drillStage === 'trace' ||
                            drillStage === 'ghost' ||
                            showStrokeGuideHint)
                        }
                      />
                    </div>

                    {/* Quiet metadata line beneath canvas */}
                    <div className="w-full flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-[var(--ink-muted)]">
                      <span>
                        Radical: <strong className="font-hanzi text-[var(--ink)]">{activeItem.radical}</strong>{' '}
                        {activeItem.radicalName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {strokeCount ? `${formatCount(strokeCount)} strokes` : 'Loading…'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Write FSRS:{' '}
                        {activeRecord?.writingFsrsCard
                          ? `${activeRecord.writingFsrsCard.stability.toFixed(1)}d`
                          : 'New'}
                      </span>
                    </div>

                    {/* 3-Stage Sequence: Trace → Ghost → Recall */}
                    <div
                      role="group"
                      aria-label="3-stage workbook writing drill"
                      className="w-full grid grid-cols-3 gap-1 bg-[var(--surface-muted)] p-1 rounded-[12px] border border-[var(--border)]"
                    >
                      {DRILL_STAGES.map((s) => {
                        const done = Boolean(activeStages[s.id]);
                        const active = drillStage === s.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => handleSelectDrillStage(s.id)}
                            aria-pressed={active}
                            className={`min-h-[44px] px-2 rounded-[9px] text-xs leading-tight font-semibold inline-flex items-center justify-center gap-1.5 transition-colors duration-[var(--dur-fast)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] ${
                              active
                                ? 'bg-[var(--surface-raised)] text-[var(--accent-text)] shadow-[var(--shadow-subtle)] border border-[var(--accent)]'
                                : done
                                  ? 'text-[var(--jade-text)] hover:bg-[var(--surface)] border border-transparent'
                                  : 'text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)] border border-transparent'
                            }`}
                          >
                            {done && (
                              <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span>{s.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Durable mastery path: Trace → Ghost → Recall = Known (写会) */}
                    <div
                      role="status"
                      aria-label="Trace to Ghost to Recall mastery path"
                      className="w-full flex flex-wrap items-center justify-center gap-1.5 text-xs text-[var(--ink-muted)]"
                    >
                      {DRILL_STAGES.map((s, idx) => (
                        <span key={`path-${s.id}`} className="inline-flex items-center gap-1.5">
                          <span
                            className={
                              activeStages[s.id]
                                ? 'font-semibold text-[var(--jade-text)]'
                                : undefined
                            }
                          >
                            {s.label}
                          </span>
                          <span aria-hidden="true">{idx < DRILL_STAGES.length - 1 ? '→' : '='}</span>
                        </span>
                      ))}
                      <strong
                        className={
                          isActiveThreeStageKnown
                            ? 'text-[var(--mastery-gold-text)]'
                            : 'text-[var(--ink-muted)]'
                        }
                      >
                        Known (写会)
                      </strong>
                    </div>

                    {/* Primary practice controls */}
                    <div className="grid grid-cols-2 @[340px]:grid-cols-4 gap-2 w-full">
                      <button
                        type="button"
                        onClick={handleAnimate}
                        className="min-h-[44px] px-2.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink)] inline-flex items-center justify-center gap-1.5 transition-colors duration-[var(--dur-fast)] cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Animate</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleStartQuiz}
                        className="min-h-[44px] px-2.5 rounded-[10px] bg-[var(--accent-fill)] hover:bg-[var(--accent-hover)] text-[var(--ink-on-fill)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors duration-[var(--dur-fast)] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{quizActive ? 'Restart' : 'Practice'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleHintStroke}
                        className={`min-h-[44px] px-2.5 rounded-[10px] border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors duration-[var(--dur-fast)] cursor-pointer ${
                          !quizActive && showOutline
                            ? 'border-[var(--accent)] bg-[var(--surface-selected)] text-[var(--accent-text)] font-semibold'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]'
                        }`}
                      >
                        <Lightbulb className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Hint Stroke</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleClear}
                        className="min-h-[44px] px-2.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)] text-xs font-medium text-[var(--ink)] inline-flex items-center justify-center gap-1.5 transition-colors duration-[var(--dur-fast)] cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Clear</span>
                      </button>
                    </div>

                    {/* Quiet writing preferences — compact text row on mobile; inline icon toggles in the desktop header */}
                    <div className="grid grid-cols-1 @[860px]/workspace:grid-cols-2 gap-2 w-full @[860px]/workspace:hidden">
                      <button
                        type="button"
                        onClick={handleTogglePenOnly}
                        aria-pressed={penOnly}
                        className={`min-h-[44px] px-2.5 rounded-[10px] border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors duration-[var(--dur-fast)] cursor-pointer ${
                          penOnly
                            ? 'border-[var(--accent)] bg-[var(--surface-selected)] text-[var(--accent-text)] font-semibold'
                            : 'border-[var(--border)] bg-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <PenTool className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Pencil Only{penOnly ? ' · On' : ''}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleToggleWritingHand}
                        aria-pressed={writingHand === 'left'}
                        className={`hidden @[860px]/workspace:inline-flex min-h-[44px] px-2.5 rounded-[10px] border text-xs font-medium items-center justify-center gap-1.5 transition-colors duration-[var(--dur-fast)] cursor-pointer ${
                          writingHand === 'left'
                            ? 'border-[var(--accent)] bg-[var(--surface-selected)] text-[var(--accent-text)] font-semibold'
                            : 'border-[var(--border)] bg-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <span>{writingHand === 'left' ? 'Left-Handed' : 'Right-Handed'}</span>
                      </button>
                    </div>

                    {/* Single unobtrusive status line */}
                    <div className="w-full pt-2 border-t border-[var(--divider)] space-y-1">
                      <StatusLine
                        tone={stageError ? 'danger' : stageSavedMsg ? 'success' : 'neutral'}
                        message={strokeStatus}
                        className="justify-center"
                      />
                      {stageError && (
                        <p
                          role="alert"
                          className="text-xs text-[var(--danger-text)] font-semibold text-center"
                        >
                          {stageError}
                        </p>
                      )}
                      {promotedCelebration && (
                        <div
                          role="status"
                          className="rounded-[10px] border border-[var(--mastery-gold-border)] bg-[var(--mastery-gold-soft)] px-3 py-2 text-xs font-semibold text-[var(--mastery-gold-text)] text-center"
                        >
                          {promotedCelebration}
                        </div>
                      )}
                      {stageSavedMsg && (
                        <p className="text-xs text-[var(--jade-text)] font-semibold text-center">
                          {stageSavedMsg}
                        </p>
                      )}
                    </div>
                  </StudySurface>
                </section>

                {/* Right Pane: Words & 造句 vs Components & Pinyin */}
                <div
                  className={`${
                    railCollapsed
                      ? '@[860px]:col-span-6 @[1060px]:col-span-5'
                      : '@[860px]:col-span-5 @[1060px]:col-span-4'
                  } space-y-4 @[860px]/workspace:min-h-0 @[860px]/workspace:overflow-y-auto @[860px]/workspace:overscroll-contain @[860px]/workspace:pr-1 ${
                    writingHand === 'left' ? '@[860px]:order-2' : '@[860px]:order-3'
                  }`}
                >
                  {/* Desktop right-pane underline switcher */}
                  <div
                    role="tablist"
                    aria-label="Character pane"
                    className="hidden @[860px]:grid grid-cols-2 border-b border-[var(--divider)] sticky top-0 z-[var(--z-sticky)] bg-[var(--bg)]"
                  >
                    {(
                      [
                        { id: 'preview', label: 'Words & 造句' },
                        { id: 'details', label: 'Components & Pinyin' },
                      ] as const
                    ).map((pane) => {
                      const active = desktopRightTab === pane.id;
                      return (
                        <button
                          key={pane.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setDesktopRightTab(pane.id)}
                          className={`min-h-[44px] -mb-px px-3 text-sm border-b-2 transition-[border-color,color] duration-[180ms] ease-[var(--ease-out)] cursor-pointer ${
                            active
                              ? 'border-[var(--accent-fill)] text-[var(--accent-text)] font-semibold'
                              : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] font-medium'
                          }`}
                        >
                          {pane.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Components, Etymology & Pinyin Check panel */}
                  <div
                    className={`${
                      workspaceTab === 'details' ? 'block' : 'hidden'
                    } ${
                      desktopRightTab === 'details' ? '@[860px]:block' : '@[860px]:hidden'
                    }`}
                  >
                    <StudySurface padding="md" className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-baseline gap-2.5 flex-wrap">
                            <span
                              lang="zh-Hans"
                              className={`font-hanzi text-5xl font-semibold leading-none ${
                                settings.toneColors ? `tone-${activeItem.tone}` : ''
                              }`}
                            >
                              {activeItem.char}
                            </span>
                            {activeItem.traditional !== activeItem.char && (
                              <span
                                lang="zh-Hant"
                                className="font-hanzi text-2xl text-[var(--ink-muted)]"
                                title="Traditional form"
                              >
                                ({activeItem.traditional})
                              </span>
                            )}
                            <span lang="zh-Latn" className="font-pinyin text-lg font-semibold text-[var(--accent-text)]">
                              {activeItem.pinyin}
                            </span>
                          </div>
                          <div className="text-base font-medium text-[var(--ink)]">
                            {activeItem.gloss}
                          </div>
                          <div className="text-xs text-[var(--ink-muted)]">
                            Radical: {activeItem.radical} · {activeItem.radicalName}
                          </div>
                        </div>
                        <IconButton
                          label="Hear character pronunciation"
                          variant="secondary"
                          data-recall-replay="true"
                          onClick={() => handlePlayWord(activeItem.char)}
                        >
                          <Volume2 className="w-5 h-5 text-[var(--accent-text)]" />
                        </IconButton>
                      </div>

                      {activeItem.polyphoneAlert && (
                        <InlineNotice tone="warning">{activeItem.polyphoneAlert}</InlineNotice>
                      )}

                      {activePolyEvolution && (
                        <p className="text-xs text-[var(--ink-secondary-text)] leading-relaxed border-l-2 border-[var(--amber)] pl-3">
                          <strong className="text-[var(--amber-text)]">Books 1–4 → Book 5:</strong>{' '}
                          {activePolyEvolution.summary}
                        </p>
                      )}

                      {/* Functional Component Breakdown */}
                      <div className="pt-3 border-t border-[var(--divider)] space-y-2.5">
                        <div className="text-xs font-semibold text-[var(--ink-muted)]">
                          Functional Components
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {componentOrigins.map((c, idx) => {
                            const isActive = activeComponentIdx === idx;
                            const isPinned = pinnedComponentIdx === idx;
                            const originStatus = c.origin
                              ? prereqStatusMap.get(c.origin.char)
                              : undefined;
                            const originBadgeClass =
                              originStatus === 'known'
                                ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                                : originStatus === 'needs-review'
                                  ? 'bg-[var(--amber-soft)] text-[var(--amber-text)]'
                                  : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]';
                            const componentTitle = c.origin
                              ? `Hover, focus, or tap to highlight this component's strokes on the 米字格 canvas · Learned in Book ${c.origin.book} · L${c.origin.lesson} 《${c.origin.lessonTitle}》 (${c.origin.pinyin}: ${c.origin.gloss})`
                              : "Hover, focus, or tap to highlight this component's strokes on the 米字格 canvas";
                            return (
                              <button
                                key={idx}
                                type="button"
                                onMouseEnter={() => setHoveredComponentIdx(idx)}
                                onMouseLeave={() =>
                                  setHoveredComponentIdx((prev) => (prev === idx ? null : prev))
                                }
                                onFocus={() => setHoveredComponentIdx(idx)}
                                onBlur={() =>
                                  setHoveredComponentIdx((prev) => (prev === idx ? null : prev))
                                }
                                onClick={() =>
                                  setPinnedComponentIdx((prev) => (prev === idx ? null : idx))
                                }
                                aria-pressed={isPinned}
                                title={componentTitle}
                                className={`min-h-[44px] px-3 py-1.5 rounded-[10px] border text-xs flex items-center gap-2 transition-colors duration-[var(--dur-fast)] cursor-pointer ${
                                  isActive
                                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--border-strong)]'
                                }`}
                              >
                                <span lang="zh-Hans" className="font-hanzi text-lg font-semibold">
                                  {c.part}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-[6px] text-xs font-medium ${
                                    c.role === 'semantic'
                                      ? 'bg-[var(--seal-soft)] text-[var(--seal-text)]'
                                      : c.role === 'phonetic'
                                        ? 'bg-[var(--surface-selected)] text-[var(--accent-text)]'
                                        : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                                  }`}
                                >
                                  {formatRoleLabel(c.role)}
                                </span>
                                <span className="text-[var(--ink-muted)]">{c.hint}</span>
                                {c.origin && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded-[6px] text-xs font-mono font-semibold ${originBadgeClass}`}
                                  >
                                    B{c.origin.book}·L{c.origin.lesson}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                          Hover or tap a component to highlight its strokes on the 米字格 canvas.
                          {componentOrigins.some((c) => Boolean(c.origin))
                            ? ' Badges like B1·L6 mark components learned in Books 1–4.'
                            : ''}
                        </p>
                        <p className="text-sm text-[var(--ink-secondary-text)] leading-[var(--leading-body)]">
                          {activeItem.etymologyNote}
                        </p>
                      </div>

                      {/* Tone-Enforced Pinyin Typing Drill */}
                      <form
                        onSubmit={handleCheckPinyin}
                        className="pt-3.5 border-t border-[var(--divider)] space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <label htmlFor="hanzi-pinyin-input" className="font-semibold text-[var(--ink)]">
                            Tone-Number Pinyin Check
                          </label>
                          <span className="text-[var(--ink-muted)] font-mono">
                            Live: {numberedToMarkedPinyin(pinyinInput) || 'e.g. chao1'}
                          </span>
                        </div>
                        <div className="flex gap-2">
                          <input
                            id="hanzi-pinyin-input"
                            type="text"
                            value={pinyinInput}
                            onChange={(e) => {
                              setPinyinInput(e.target.value);
                              setPinyinFeedback(null);
                            }}
                            placeholder="Type pinyin + tone 1-5 (e.g. chao1)"
                            inputMode="text"
                            enterKeyHint="done"
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            autoComplete="off"
                            className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] font-mono text-base text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[var(--focus-ring)]"
                          />
                          <Button type="submit" variant="secondary" size="sm">
                            Verify
                          </Button>
                        </div>
                        {pinyinFeedback && (
                          <StatusLine
                            tone={pinyinFeedback.ok ? 'success' : 'danger'}
                            message={pinyinFeedback.msg}
                          />
                        )}
                      </form>
                    </StudySurface>
                  </div>

                  {/* Shared 读一读 Preview, example sentence & inline 造句 panel */}
                  <div
                    className={`${
                      workspaceTab === 'preview' ? 'block' : 'hidden'
                    } ${
                      desktopRightTab === 'preview' ? '@[860px]:block' : '@[860px]:hidden'
                    }`}
                  >
                    {renderPreviewPanel()}
                  </div>

                  {/* Quiet writing expression + optional continuation links inside the scrollable right pane */}
                  <div className="border-t border-[var(--divider)] pt-3 pb-1 flex flex-wrap items-center justify-between gap-2">
                    <StudyExpression
                      context="writing"
                      scriptMode={settings.scriptMode}
                      compact
                    />
                    {(onOpenWorkshop || onOpenQuiz) && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {onOpenWorkshop && (
                          <Button
                            variant="quiet"
                            size="sm"
                            onClick={() => onOpenWorkshop(activeLesson.id)}
                          >
                            Workshop
                          </Button>
                        )}
                        {onOpenQuiz && (
                          <Button
                            variant="quiet"
                            size="sm"
                            onClick={() =>
                              onOpenQuiz(activeLesson.number === 12 ? 'final-review' : activeLesson.id)
                            }
                          >
                            {activeLesson.number === 12 ? 'Final Review' : 'Lesson Quiz'}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
