import type HanziWriter from 'hanzi-writer';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Lightbulb,
  Pencil,
  PenTool,
  Pin,
  PinOff,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { handleRovingTabKeyDown } from '../components/AccessibleTabs.tsx';
import { GuidedHanziSession } from '../components/GuidedHanziSession.tsx';
import { LessonPicker } from '../components/LessonPicker.tsx';
import { SealStamp } from '../components/SealStamp.tsx';
import { StrokeGuideOverlay } from '../components/StrokeGuideOverlay.tsx';
import { ToneColoredPinyin, ToneColoredWord } from '../components/ToneText.tsx';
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
  recordStrokePracticeResult,
  toggleZaojuPinToFsrs,
  type AppSettings,
  type PrereqStatusRecord,
  type ZaojuEntry,
} from '../lib/db.ts';
import { getWordExampleSentence, getWordPinyin, getWordTones } from '../lib/hanziWordSentences.ts';
import {
  buildGuidedPracticeQueue,
  computeHanziMastery,
  type GuidedPracticeStep,
} from '../lib/hanziGuidedPractice.ts';
import { lintZaojuSentence } from '../lib/zaojuLinter.ts';
import type { StudyRecord } from '../lib/fsrs.ts';
import { offlineCharDataLoader } from '../lib/hanziLoader.ts';
import { createHanziWriterHost, type HanziWriterHost } from '../lib/hanziWriterHost.ts';
import { matchToneNumberedPinyin, numberedToMarkedPinyin } from '../lib/pinyinTools.ts';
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
import type { HanziItem, ToneNum } from '../types/curriculum.ts';

type ContrastSubTab = 'lookalikes' | 'polyphones';
type LabView = 'stroke' | 'wordweb' | 'contrast';
type DrillStage = 'trace' | 'ghost' | 'recall';
type LookAlikeFilter = 'all' | 'unit-1' | 'unit-2' | 'unit-3' | 'unit-4' | 'final';
type PolyUnitFilter = 'all' | 'unit-1' | 'unit-2' | 'unit-3' | 'unit-4';

const DRILL_STAGES: Array<{ id: DrillStage; label: string; short: string; hintAfter: number }> = [
  { id: 'trace', label: '1. Trace 描红', short: 'Trace', hintAfter: 1 },
  { id: 'ghost', label: '2. Ghost 半临', short: 'Ghost', hintAfter: 2 },
  { id: 'recall', label: '3. Recall 默写', short: 'Recall', hintAfter: 3 },
];

function getCanvasHexPalette(isDark: boolean) {
  return {
    stroke: isDark ? '#F2EDE4' : '#1F1E1C',
    radical: isDark ? '#F09080' : '#B83B28',
    radicalHighlight: isDark ? '#FF8B7A' : '#B83B28',
    phoneticHighlight: isDark ? '#66C4A8' : '#2E6F5E',
    dimmed: isDark ? '#3D3830' : '#DED6C8',
    traceOutline: isDark ? '#4A443B' : '#C8BEB0',
    ghostOutline: isDark ? '#2C2823' : '#E8E1D5',
    drawing: isDark ? '#66C4A8' : '#2E6F5E',
  };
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

function renderHighlightedContext(sentence: string, targetChar: string, tone: number) {
  if (!targetChar || !sentence.includes(targetChar)) return sentence;
  const parts = sentence.split(targetChar);
  return parts.map((part, idx) => (
    <Fragment key={idx}>
      {part}
      {idx < parts.length - 1 && (
        <span className={`tone-${tone} font-semibold bg-[var(--accent-soft)] px-1 rounded`}>
          {targetChar}
        </span>
      )}
    </Fragment>
  ));
}

function renderHighlightedWord(
  sentence: string,
  word: string,
  tones: ToneNum[],
  toneColors: boolean
) {
  if (!word || !sentence.includes(word)) return sentence;
  const parts = sentence.split(word);
  return parts.map((part, idx) => (
    <Fragment key={idx}>
      {part}
      {idx < parts.length - 1 && (
        <span className="font-semibold bg-[var(--accent-soft)] px-1 rounded">
          <ToneColoredWord text={word} tones={tones} enabled={toneColors} />
        </span>
      )}
    </Fragment>
  ));
}

interface HanziLabPageProps {
  initialLessonId?: string;
  initialChar?: string;
  initialMode?: 'lesson' | 'contrast';
  initialContrastSubTab?: ContrastSubTab;
  records: StudyRecord[];
  prereqs?: PrereqStatusRecord[];
  settings: AppSettings;
  zaojuEntries?: ZaojuEntry[];
  onRefreshData: () => void;
  onFocusModeChange?: (focused: boolean) => void;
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
  prereqs,
  settings,
  zaojuEntries,
  onRefreshData,
  onFocusModeChange,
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
  const [drillStage, setDrillStage] = useState<DrillStage>('trace');
  const [drillStagesDone, setDrillStagesDone] = useState<
    Record<string, { trace?: boolean; ghost?: boolean; recall?: boolean }>
  >({});
  const [stageSavedMsg, setStageSavedMsg] = useState<string | null>(null);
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
  const [desktopRightTab, setDesktopRightTab] = useState<"preview" | "details">("preview");
  const [contrastView, setContrastView] = useState<"quiz" | "reference">("quiz");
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
        setLabView('stroke');
        setGuidedSteps(null);
      } else if (HANZI_BY_CHAR.has(initialChar)) {
        const item = HANZI_BY_CHAR.get(initialChar)!;
        setLessonId(item.lessonId);
        setSelectedChar(initialChar);
        setLabView('stroke');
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
        (h) =>
          computeHanziMastery(recordMap.get(getHanziLexemeId(h)), drillStagesDone[h.char])
            .tier === 'mastered'
      ).length,
    [allLessonHanzi, recordMap, drillStagesDone]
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
  const activeCharIndex = allLessonHanzi.findIndex((h) => h.char === activeItem.char);
  const activeStages = drillStagesDone[activeItem.char] ?? {};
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

  // Signal immersive Focus Mode to App shell while Guided Practice is active (F-29).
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
    setWriteStampVisible(false);
    setHoveredComponentIdx(null);
    setPinnedComponentIdx(null);
    setHasRadicalStrokes(false);
    setStrokeMedians(null);
    setShowStrokeGuideHint(false);
    setPreviewWord(activeItem.compounds[0]?.word ?? activeItem.char);
    setZaojuDraft('');
    setZaojuFeedback(null);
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

  // Interactive radical & component stroke highlighting (resolved hex strings only!)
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

  const handlePlayWord = (word: string) => {
    setPlayingWord(word);
    playMandarinAudio({ text: word, voice: settings.voiceGender }).then(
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
    w.cancelQuiz();
    quizActiveRef.current = false;
    setQuizActive(false);
    setShowStrokeGuideHint(false);
    setStrokeStatus('Animating stroke order...');
    w.animateCharacter({
      onComplete: () => setStrokeStatus('Stroke animation complete.'),
    });
  };

  const startStageQuiz = useCallback(
    (stage: DrillStage, startStrokeNum = 0, leniencyOverride?: number) => {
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
      // Only reset Recall hint count on a fresh stage start — mid-char recalibration
      // (startStrokeNum > 0) must preserve both hint count and stroke progress.
      if (stage === 'recall' && startStrokeNum === 0) {
        stageHintsRef.current = 0;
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
            ? 'Stage 1 · Trace 描红 — follow the clear outline'
            : stage === 'ghost'
              ? 'Stage 2 · Ghost 半临 — follow the faint ghost guide'
              : 'Stage 3 · Recall 默写 — write from memory'
        );
      }
      const sessionAtStart = charSessionRef.current;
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
            `${stageMeta.short}: stroke ${data.strokeNum + 1} ✓ (${data.strokesRemaining} left)`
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
          const charKey = activeItem.char;
          setDrillStagesDone((prev) => ({
            ...prev,
            [charKey]: { ...(prev[charKey] ?? {}), [stage]: true },
          }));

          if (stage === 'trace') {
            setStrokeStatus(`Trace complete (${summary.totalMistakes} misses) → advancing to Ghost…`);
            stageAdvanceTimerRef.current = window.setTimeout(() => {
              if (charSessionRef.current !== sessionAtStart) return;
              startStageQuiz('ghost');
            }, 450);
          } else if (stage === 'ghost') {
            setStrokeStatus(`Ghost complete (${summary.totalMistakes} misses) → advancing to Recall…`);
            stageAdvanceTimerRef.current = window.setTimeout(() => {
              if (charSessionRef.current !== sessionAtStart) return;
              startStageQuiz('recall');
            }, 450);
          } else {
            setWriteStampVisible(true);
            const res = await recordStrokePracticeResult(
              getHanziLexemeId(activeItem),
              summary.totalMistakes,
              1,
              stageHintsRef.current,
              settings.desiredRetention
            );
            onRefreshData();
            if (charSessionRef.current !== sessionAtStart) return;
            setStageSavedMsg(`Saved to Writing FSRS · next in ${res.nextInterval}`);
            setStrokeStatus(
              `Recall done! “${summary.character}” with ${formatCount(summary.totalMistakes)} ${
                summary.totalMistakes === 1 ? 'mistake' : 'mistakes'
              }.`
            );
          }
        },
      });
      if (started && typeof started.catch === 'function') {
        started.catch(() => {
          /* Missing local stroke data surfaces through charDataLoader above. */
        });
      }
    },
    [activeItem, applyStageAppearance, isDark, onRefreshData, settings.desiredRetention]
  );

  // Capture-phase palm rejection + live pointer-type recalibration (Apple Pencil / finger / mouse).
  // hanzi-writer listens to touchstart/mousedown (not pointerdown), so intercept all three on
  // the canvas box before the event can reach the SVG. Recalibrating restarts the active stage
  // quiz at the current stroke index so mid-character progress is preserved.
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
        startStageQuiz(activeDrillStageRef.current, currentStrokeIdxRef.current, nextLeniency);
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

  // Live canvas sizing (P2-08): debounce wrapper-box resizes and resize the hanzi-writer SVG
  // when the size delta is >= 4px (iPad rotation, Split View, Stage Manager, sidebar collapse).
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
    startStageQuiz(drillStage);
  };

  const handleSelectDrillStage = (stage: DrillStage) => {
    startStageQuiz(stage);
  };

  const renderLessonCharTile = (h: HanziItem, layout: 'mobile' | 'rail') => {
    const active = activeItem.char === h.char;
    const lexId = getHanziLexemeId(h);
    const rec = recordMap.get(lexId);
    const readMastered = (rec?.fsrsCard.stability ?? 0) >= 2;
    const mastery = computeHanziMastery(rec, drillStagesDone[h.char]);
    const mastered = mastery.tier === 'mastered';
    const learning = mastery.tier === 'learning';
    return (
      <button
        key={`${layout}-${lexId}`}
        type="button"
        onClick={() => {
          setSelectedChar(h.char);
          onStateChange?.({ mode: 'lesson', lessonId, char: h.char });
        }}
        aria-pressed={active}
        aria-label={`${h.char} ${h.pinyin}${mastered ? ', writing mastered' : learning ? ', in progress' : ''}${readMastered ? ', read mastered' : ''}`}
        className={`relative rounded-xl border text-center transition-colors ${
          layout === 'mobile' ? 'min-w-[54px] min-h-[44px] px-2 py-1.5 shrink-0' : 'w-full min-h-[44px] px-1.5 py-1.5'
        } ${
          active
            ? 'bg-[var(--seal-soft)] border-[var(--seal)]'
            : mastered
              ? 'bg-[var(--mastery-gold-soft)] border-[var(--mastery-gold-border)]'
              : 'bg-[var(--bg)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
        }`}
      >
        <div
          className={`font-hanzi leading-none ${
            layout === 'mobile' ? 'text-2xl' : 'text-xl'
          } ${
            settings.toneColors
              ? `tone-${h.tone}`
              : mastered
                ? 'text-[var(--mastery-gold-text)]'
                : ''
          }`}
        >
          {h.char}
        </div>
        <div className="text-[0.6875rem] font-mono text-[var(--ink-muted)] mt-0.5 truncate">
          {h.pinyin}
        </div>
        <span
          aria-hidden="true"
          className="mt-1.5 block h-1.5 w-full rounded-full bg-[var(--border)]/70 overflow-hidden"
        >
          <span
            className={`block h-full w-full origin-left rounded-full transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none ${
              mastered
                ? 'bg-[var(--mastery-gold)]'
                : learning
                  ? 'bg-[var(--jade)]'
                  : 'bg-transparent'
            }`}
            style={{
              transform: `scaleX(${mastery.progress > 0 ? Math.max(0.14, mastery.progress) : 0})`,
            }}
          />
        </span>
      </button>
    );
  };

  const handleStartGuidedPractice = () => {
    if (stageAdvanceTimerRef.current !== null) {
      window.clearTimeout(stageAdvanceTimerRef.current);
      stageAdvanceTimerRef.current = null;
    }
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
        setStrokeStatus('Hinting next stroke...');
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
      filteredPolyphones.flatMap((poly) =>
        poly.readings.map((reading) => ({ poly, reading }))
      ),
    [filteredPolyphones]
  );
  const currentPolyQ = polyQuizItems[polyQuizIdx % Math.max(1, polyQuizItems.length)];

  const jumpToCharCanvas = (ch: string) => {
    const hit = HANZI_BY_CHAR.get(ch);
    if (!hit) return;
    setLessonId(hit.lessonId);
    setSelectedChar(hit.char);
    setLabView('stroke');
    onStateChange?.({ lessonId: hit.lessonId, char: hit.char, mode: 'lesson' });
  };

  const renderPreviewPanel = () => (
    <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">读一读 Preview (以字组词)</h3>
        <button
          type="button"
          onClick={() => {
            setLabView('wordweb');
            onStateChange?.({ mode: 'lesson', lessonId, char: activeItem.char });
          }}
          className="min-h-[44px] px-3 rounded-lg text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--accent-soft)] transition-colors"
        >
          Open Word-Web
        </button>
      </div>

      {/* Per-word preview chips */}
      <div className="flex flex-wrap gap-2">
        {previewPlanWords.map((word) => {
          const comp = activeItem.compounds.find((c) => c.word === word);
          const tones: ToneNum[] =
            comp?.tones ?? (word === activeItem.char ? [activeItem.tone] : getWordTones(word));
          const selected = previewTarget === word;
          return (
            <button
              key={`preview-${word}`}
              type="button"
              onClick={() => handleSelectPreviewWord(word)}
              aria-pressed={selected}
              className={`min-h-[44px] px-3 py-1.5 rounded-xl border text-sm font-hanzi font-semibold transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)]'
              }`}
            >
              <ToneColoredWord text={word} tones={tones} enabled={settings.toneColors} />
            </button>
          );
        })}
      </div>

      {/* Selected word + authentic example sentence */}
      <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3.5 space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="font-hanzi text-2xl font-bold leading-tight">
              <ToneColoredWord
                text={previewTarget}
                tones={previewTones}
                enabled={settings.toneColors}
              />
            </div>
            <div className="font-mono text-xs text-[var(--accent-text)] mt-1">
              <ToneColoredPinyin
            pinyin={previewPinyin}
            tones={previewTones}
            text={previewTarget}
            enabled={settings.toneColors}
          />
              {previewGloss ? ` · ${previewGloss}` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={() => handlePlayWord(previewTarget)}
            aria-label={`Hear ${previewTarget}`}
            className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl bg-[var(--seal-soft)] text-[var(--seal-text)] inline-flex items-center justify-center hover:bg-[var(--surface-muted)] transition-colors"
          >
            <Volume2 className="w-4 h-4" />
          </button>
        </div>

        {previewSentence ? (
          <div className="space-y-1.5 pt-2 border-t border-[var(--border)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[0.6875rem] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                Example sentence
              </span>
              <button
                type="button"
                onClick={() => handlePlayWord(previewSentence.sentence)}
                className="min-h-[44px] px-2.5 rounded-lg text-xs font-semibold text-[var(--accent-text)] inline-flex items-center gap-1.5 hover:bg-[var(--accent-soft)] transition-colors"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Hear sentence
              </button>
            </div>
            <p className="font-hanzi text-base leading-relaxed text-[var(--ink)]">
              {renderHighlightedWord(
                previewSentence.sentence,
                previewSentence.word,
                previewTones,
                settings.toneColors
              )}
            </p>
            {previewSentence.sentencePinyin && (
              <p className="font-mono text-[0.6875rem] leading-relaxed text-[var(--ink-muted)]">
                {previewSentence.sentencePinyin}
              </p>
            )}
            {previewSentence.translation && (
              <p className="text-xs text-[var(--ink-muted)]">{previewSentence.translation}</p>
            )}
          </div>
        ) : (
          <p className="text-xs text-[var(--ink-muted)] pt-2 border-t border-[var(--border)]">
            No example sentence available for “{previewTarget}” yet.
          </p>
        )}
      </div>

      {/* Inline zaoju composer with linter feedback */}
      <form onSubmit={handleSavePreviewZaoju} className="pt-3 border-t border-[var(--border)] space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <label htmlFor="hanzi-preview-zaoju-input" className="font-semibold">
            造句 Make a sentence with “{previewTarget}”
          </label>
          <span className="text-[var(--ink-muted)]">{zaojuDraft.trim().length} chars</span>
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
            className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-base"
          />
          <button
            type="submit"
            disabled={zaojuSaving}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--seal-fill)] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            {zaojuSaving ? 'Saving…' : 'Save'}
          </button>
        </div>
        {previewLiveIssues.length > 0 && (
          <ul className="space-y-1">
            {previewLiveIssues.slice(0, 3).map((issue, idx) => (
              <li
                key={`${issue.ruleId}-${idx}`}
                className={`text-[0.6875rem] leading-snug flex items-start gap-1.5 ${
                  issue.severity === 'error' ? 'text-[var(--seal-text)]' : 'text-[var(--amber-text)]'
                }`}
              >
                <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                <span>
                  <strong>{issue.span}</strong> {issue.message}
                  {issue.suggestion ? ` → ${issue.suggestion}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
        {zaojuFeedback && (
          <div
            className={`text-xs font-medium flex items-center gap-1.5 ${
              zaojuFeedback.ok ? 'text-[var(--jade-text)]' : 'text-[var(--seal-text)]'
            }`}
          >
            {zaojuFeedback.ok ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            )}
            {zaojuFeedback.msg}
          </div>
        )}
      </form>

      {/* Existing saved zaoju entries for this character / words */}
      {previewZaojuEntries.length > 0 && (
        <div className="pt-3 border-t border-[var(--border)] space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">Saved 造句 for {activeItem.char}</span>
            <span className="text-[var(--ink-muted)]">{formatCount(previewZaojuEntries.length)}</span>
          </div>
          <ul className="space-y-2">
            {previewZaojuEntries.slice(0, 6).map((entry) => {
              const entryErrors = (entry.lintIssues ?? []).filter((i) => i.severity === 'error');
              return (
                <li
                  key={entry.id ?? entry.clientId ?? entry.createdAt}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--surface-muted)] text-[0.6875rem] font-semibold text-[var(--ink-muted)] mr-1.5">
                        {entry.targetWord}
                      </span>
                      <span className="font-hanzi text-sm text-[var(--ink)] break-words">
                        {entry.input}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePlayWord(entry.input)}
                        aria-label={`Hear saved sentence: ${entry.input}`}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--accent-text)] transition-colors"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleTogglePinPreviewZaoju(entry)}
                        aria-pressed={Boolean(entry.pinnedToFsrs)}
                        aria-label={entry.pinnedToFsrs ? 'Unpin from FSRS' : 'Pin to FSRS'}
                        title={entry.pinnedToFsrs ? 'Unpin from FSRS' : 'Pin to FSRS'}
                        className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border transition-colors ${
                          entry.pinnedToFsrs
                            ? 'border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal-text)]'
                            : 'border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {entry.pinnedToFsrs ? (
                          <PinOff className="w-3.5 h-3.5" />
                        ) : (
                          <Pin className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePreviewZaoju(entry)}
                        aria-label="Delete sentence"
                        title="Delete sentence"
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--seal-text)] transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {entryErrors.length > 0 ? (
                    <p className="text-[0.6875rem] text-[var(--seal-text)]">
                      {entryErrors[0].message}
                    </p>
                  ) : (
                    <p className="text-[0.6875rem] text-[var(--jade-text)]">Clean sentence ✓</p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );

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
      {/* Top 3-Way Segmented Mode & Lesson Switcher */}
      <LessonPicker
        compact={labView === 'stroke'}
        selectedLessonId={lessonId}
        onSelectLesson={(id) => {
          const l = getLessonById(id);
          const firstChar = l.hanzi[0]?.char ?? '超';
          setLessonId(id);
          setSelectedChar(firstChar);
          setWorkspaceTab('write');
          setLabView((prev) => (prev === 'wordweb' ? 'wordweb' : 'stroke'));
          onStateChange?.({ lessonId: id, char: firstChar, mode: 'lesson' });
        }}
        rightSlot={
          <div
            role="tablist"
            aria-label="Hanzi Lab modes"
            onKeyDown={(e) =>
              handleRovingTabKeyDown(e, ['stroke', 'wordweb', 'contrast'], labView, (id) => {
                const next = id as LabView;
                setLabView(next);
                if (next === 'contrast') {
                  onStateChange?.({ mode: 'contrast', contrastSubTab });
                } else {
                  onStateChange?.({ mode: 'lesson', lessonId, char: activeItem?.char });
                }
              })
            }
            className="bg-[var(--surface-muted)] p-1 rounded-xl border border-[var(--border)] grid grid-cols-3 gap-1 w-full sm:w-auto"
          >
            {(
              [
                {
                  id: 'stroke' as const,
                  label: 'Stroke Lab (写一写)',
                  display: (
                    <>
                      <span>Stroke Lab</span>
                      <span className="hidden sm:inline"> (写一写)</span>
                    </>
                  ),
                  onSelect: () => {
                    setLabView('stroke');
                    onStateChange?.({ mode: 'lesson', lessonId, char: activeItem?.char });
                  },
                },
                {
                  id: 'wordweb' as const,
                  label: 'Word-Web (读一读)',
                  display: (
                    <>
                      <span>Word-Web</span>
                      <span className="hidden sm:inline"> (读一读)</span>
                    </>
                  ),
                  onSelect: () => {
                    setLabView('wordweb');
                    onStateChange?.({ mode: 'lesson', lessonId, char: activeItem?.char });
                  },
                },
                {
                  id: 'contrast' as const,
                  label: 'Contrast Trainer (比一比 & 多音字)',
                  display: (
                    <>
                      <span>Contrast</span>
                      <span className="hidden sm:inline"> Trainer (比一比 &amp; 多音字)</span>
                    </>
                  ),
                  onSelect: () => {
                    setLabView('contrast');
                    onStateChange?.({
                      mode: 'contrast',
                      contrastSubTab,
                      lessonId,
                      char: activeItem?.char,
                    });
                  },
                },
              ] as const
            ).map((tab) => {
              const active = labView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={tab.label}
                  onClick={tab.onSelect}
                  className={`min-h-[44px] rounded-lg text-xs px-2 sm:px-3 py-1.5 leading-tight transition-colors inline-flex items-center justify-center text-center ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                  }`}
                >
                  {tab.display}
                </button>
              );
            })}
          </div>
        }
      />

      {labView === 'contrast' ? (
        <div className="space-y-5">
          {/* Calm Apple HIG Segmented Sub-Tab Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Contrast Trainer sections"
              className="bg-[var(--surface-muted)] p-1 rounded-xl border border-[var(--border)] inline-grid grid-cols-2 gap-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={contrastSubTab === 'lookalikes'}
                onClick={() => {
                  setContrastSubTab('lookalikes');
                  onStateChange?.({ mode: 'contrast', contrastSubTab: 'lookalikes' });
                }}
                className={`min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs leading-tight transition-colors ${
                  contrastSubTab === 'lookalikes'
                    ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                }`}
              >
                比一比 Look-Alikes ({formatCount(BOOK5_LOOK_ALIKES.length)} pairs)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={contrastSubTab === 'polyphones'}
                onClick={() => {
                  setContrastSubTab('polyphones');
                  onStateChange?.({ mode: 'contrast', contrastSubTab: 'polyphones' });
                }}
                className={`min-h-[44px] px-3.5 py-1.5 rounded-lg text-xs leading-tight transition-colors ${
                  contrastSubTab === 'polyphones'
                    ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                }`}
              >
                多音字 Polyphones ({formatCount(BOOK5_POLYPHONES.length)} chars)
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setLabView('stroke');
                onStateChange?.({ mode: 'lesson', lessonId, char: activeItem?.char });
              }}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-subtle)] text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Stroke Lab
            </button>
          </div>

          {/* Focus switcher: Quick Quiz vs Reference Cards */}
          <div
            role="tablist"
            aria-label="Contrast Trainer view"
            className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] sm:inline-grid sm:min-w-[320px]"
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
                  className={`min-h-[44px] px-3 rounded-lg text-xs font-semibold transition-colors ${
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

          {contrastSubTab === 'lookalikes' ? (
            <div className="space-y-5">
              {/* Unit Filter Pills */}
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: `All Pairs (${formatCount(BOOK5_LOOK_ALIKES.length)})` },
                    { id: 'unit-1', label: 'Unit 1' },
                    { id: 'unit-2', label: 'Unit 2' },
                    { id: 'unit-3', label: 'Unit 3' },
                    { id: 'unit-4', label: 'Unit 4' },
                    { id: 'final', label: '总练习 Final' },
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
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      lookAlikeUnitFilter === f.id
                        ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                        : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Contrast Discrimination Quiz */}
              <div className={contrastView === 'quiz' ? '' : 'hidden'}>
              {currentContrastQ && (
                <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-5 space-y-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold">比一比 Rapid Discrimination Check</h2>
                      <p className="text-xs text-[var(--ink-muted)]">
                        Pick the exact character based on semantic radical &amp; meaning across Book 5 pairs.
                      </p>
                    </div>
                    <span className="font-mono text-xs text-[var(--ink-muted)] shrink-0">
                      {(contrastQuizIdx % contrastItems.length) + 1} / {contrastItems.length}
                    </span>
                  </div>

                  <div className="p-4 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="text-xs text-[var(--ink-muted)]">
                        Target Word / Meaning ({formatUnitLabel(currentContrastQ.pair.unitId)})
                      </div>
                      <div className="text-lg font-bold mt-1">
                        {currentContrastQ.pinyin} —{' '}
                        <span className="text-[var(--seal-text)]">{currentContrastQ.gloss}</span>
                      </div>
                      <div className="text-xs text-[var(--ink-muted)] mt-1">
                        Sample phrase:{' '}
                        <span className="font-medium font-hanzi text-[var(--ink)]">
                          {currentContrastQ.word.replace(currentContrastQ.targetChar, '□')}
                        </span>
                      </div>
                    </div>

                    <div className="flex gap-3">
                      {currentContrastQ.pair.chars.map((ch) => {
                        const chosen = contrastChoice === ch;
                        const isCorrect = ch === currentContrastQ.targetChar;
                        return (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => {
                              setContrastChoice(ch);
                              handlePlayWord(currentContrastQ.word);
                            }}
                            className={`w-16 h-16 min-h-[44px] rounded-2xl border font-hanzi text-3xl font-bold flex items-center justify-center transition-colors ${
                              contrastChoice
                                ? isCorrect
                                  ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade-text)]'
                                  : chosen
                                    ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal-text)]'
                                    : 'bg-[var(--surface)] border-[var(--border)] opacity-60'
                                : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--accent)]'
                            }`}
                          >
                            {ch}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {contrastChoice && (
                    <div className="flex flex-wrap items-center justify-between gap-3 text-xs bg-[var(--surface-muted)] rounded-xl px-4 py-2.5 panel-reveal">
                      <span className="text-[var(--ink)]">{currentContrastQ.pair.distinctionHint}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setContrastChoice(null);
                          setContrastQuizIdx((i) => i + 1);
                        }}
                        className="shrink-0 inline-flex items-center min-h-[44px] px-4 py-2 rounded-lg bg-[var(--ink)] text-[var(--bg)] font-semibold"
                      >
                        Next Pair
                      </button>
                    </div>
                  )}
                </div>
              )}
              </div>

              {/* Look-Alike (比一比) Cards */}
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
                      className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] overflow-hidden flex flex-col"
                    >
                      <div className="grid grid-cols-2 divide-x divide-[var(--border)] flex-1">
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
                                  className={`min-h-[44px] min-w-[44px] px-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] font-hanzi text-3xl font-bold inline-flex items-center justify-center transition-colors ${
                                    hasLessonEntry
                                      ? 'hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer'
                                      : 'cursor-default opacity-90'
                                  }`}
                                >
                                  {ch}
                                </button>
                                {radical && (
                                  <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium shrink-0 ${
                                      radicalsDiffer || !(rad0 && rad1)
                                        ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                        : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                                    }`}
                                  >
                                    {radical}
                                  </span>
                                )}
                              </div>

                              <div>
                                <div className="text-xs font-mono font-semibold text-[var(--seal-text)]">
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
                                      className={`min-h-[44px] px-2.5 py-1.5 rounded-xl border text-xs font-hanzi font-medium inline-flex items-center gap-1.5 transition-colors ${
                                        isPlaying
                                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--accent)]'
                                      }`}
                                    >
                                      <span>{word}</span>
                                      <Volume2
                                        className={`w-3.5 h-3.5 shrink-0 ${
                                          isPlaying
                                            ? 'text-[var(--accent-text)]'
                                            : 'text-[var(--ink-muted)]'
                                        }`}
                                      />
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="px-4 py-2.5 border-t border-[var(--border)] bg-[var(--bg)] text-xs text-[var(--ink-muted)] flex flex-wrap items-baseline justify-between gap-2">
                        <span className="leading-relaxed">
                          <strong className="text-[var(--ink)] font-medium">Distinction:</strong>{' '}
                          {pair.distinctionHint}
                        </span>
                        <span className="text-[0.6875rem] font-medium px-2 py-0.5 rounded-full bg-[var(--surface-muted)] text-[var(--ink-muted)] shrink-0">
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
              {/* Unit Filter Pills */}
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All 24 Polyphones' },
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
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      polyUnitFilter === f.id
                        ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                        : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Context Pronunciation Quiz */}
              <div className={contrastView === 'quiz' ? '' : 'hidden'}>
              {currentPolyQ && (
                <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-5 space-y-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold">
                        多音字 Context Pronunciation Check
                      </h2>
                      <p className="text-xs text-[var(--ink-muted)]">
                        Choose the exact reading required by meaning &amp; sentence context.
                      </p>
                    </div>
                    <span className="font-mono text-xs text-[var(--ink-muted)] shrink-0">
                      {(polyQuizIdx % polyQuizItems.length) + 1} / {polyQuizItems.length}
                    </span>
                  </div>

                  <div className="p-4 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
                        <span className="px-2 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber-text)] font-medium">
                          {currentPolyQ.reading.lessonRef}
                        </span>
                        <span>Meaning cue: {currentPolyQ.reading.gloss}</span>
                      </div>
                      <div className="text-lg font-medium flex items-center gap-2.5 flex-wrap">
                        <span className="font-hanzi text-3xl font-bold text-[var(--seal-text)]">
                          {currentPolyQ.poly.char}
                        </span>
                        <span className="font-hanzi">{currentPolyQ.reading.contextBlankPrompt}</span>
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
                            className={`min-h-[44px] px-4 py-2.5 rounded-xl border text-sm font-mono font-bold transition-colors ${
                              polyChoicePinyin
                                ? isRight
                                  ? 'bg-[var(--jade-soft)] border-[var(--jade)] text-[var(--jade-text)]'
                                  : picked
                                    ? 'bg-[var(--seal-soft)] border-[var(--seal)] text-[var(--seal-text)]'
                                    : 'border-[var(--border)] bg-[var(--surface)] opacity-60'
                                : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]'
                            }`}
                          >
                            {r.pinyin}{' '}
                            <span className="text-[0.6875rem] opacity-75">T{r.tone}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {polyChoicePinyin && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-[var(--surface-muted)] rounded-xl px-4 py-3 panel-reveal">
                      <div className="space-y-1">
                        <div className="font-medium font-hanzi text-[var(--ink)]">
                          {renderHighlightedContext(
                            currentPolyQ.reading.contextSentence,
                            currentPolyQ.poly.char,
                            currentPolyQ.reading.tone
                          )}
                        </div>
                        <div className="text-[var(--ink-muted)]">
                          {currentPolyQ.poly.summaryHint}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPolyChoicePinyin(null);
                          setPolyQuizIdx((i) => i + 1);
                        }}
                        className="shrink-0 inline-flex items-center min-h-[44px] px-4 py-2 rounded-lg bg-[var(--ink)] text-[var(--bg)] font-semibold self-start sm:self-center"
                      >
                        Next Sentence
                      </button>
                    </div>
                  )}
                </div>
              )}
              </div>

              {/* 24 Book 5 Polyphone Reference Cards */}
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
                      className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] overflow-hidden"
                    >
                      <div className="p-4 flex items-start gap-3 border-b border-[var(--border)]">
                        <button
                          type="button"
                          disabled={!inCanvas}
                          onClick={() => jumpToCharCanvas(poly.char)}
                          title={inCanvas ? 'Open in Stroke Lab' : 'Book 5 review polyphone'}
                          className={`min-h-[48px] min-w-[48px] px-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] font-hanzi text-3xl font-bold flex items-center justify-center shrink-0 transition-colors ${
                            inCanvas
                              ? 'hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer'
                              : 'cursor-default'
                          }`}
                        >
                          {poly.char}
                        </button>
                        <div className="min-w-0">
                          <div className="flex flex-wrap gap-1.5">
                            {poly.unitIds.map((u) => (
                              <span
                                key={u}
                                className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] text-[0.6875rem] font-medium text-[var(--ink-muted)]"
                              >
                                {formatUnitLabel(u)}
                              </span>
                            ))}
                            {evo && evo.priorEntries.length > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber-text)] text-[0.6875rem] font-semibold">
                                From B{evo.priorEntries[0].book}·L{evo.priorEntries[0].lesson}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--ink-muted)] mt-1.5 leading-snug">
                            {poly.summaryHint}
                          </p>
                          {evo && (
                            <p className="text-[0.6875rem] text-[var(--amber-text)] mt-1 leading-snug">
                              Z1-Z4 Bridge: {evo.summary}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="divide-y divide-[var(--border)]">
                        {poly.readings.map((r) => (
                          <div key={r.pinyin} className="p-4 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-baseline gap-2 min-w-0">
                                <span className={`font-mono font-bold text-sm tone-${r.tone}`}>
                                  {r.pinyin}
                                </span>
                                <span className="text-xs text-[var(--ink-muted)] truncate">
                                  {r.gloss}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handlePlayWord(r.contextSentence)}
                                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-[var(--surface-muted)] text-[var(--accent-text)] transition-colors shrink-0"
                                aria-label={`Play ${r.pinyin} example`}
                              >
                                <Volume2 className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {r.exampleWords.map((ew) => {
                                const isPlaying = playingWord === ew;
                                return (
                                  <button
                                    key={ew}
                                    type="button"
                                    onClick={() => handlePlayWord(ew)}
                                    className={`min-h-[44px] px-3 py-1.5 rounded-xl border text-xs font-hanzi font-medium inline-flex items-center gap-1.5 transition-colors ${
                                      isPlaying
                                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                        : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--accent)]'
                                    }`}
                                  >
                                    <span>{ew}</span>
                                    <Volume2
                                      className={`w-3.5 h-3.5 shrink-0 ${
                                        isPlaying
                                          ? 'text-[var(--accent-text)]'
                                          : 'text-[var(--ink-muted)]'
                                      }`}
                                    />
                                  </button>
                                );
                              })}
                            </div>
                            <div className="text-xs font-hanzi text-[var(--ink-muted)] leading-relaxed">
                              “{renderHighlightedContext(r.contextSentence, poly.char, r.tone)}”{' '}
                              <span className="font-mono text-[0.6875rem]">({r.lessonRef})</span>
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
        /* View 2: Interactive 读一读 Word-Web */
        <div className="space-y-5">
          {/* Clean Horizontal 生字 Selector Bar */}
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-xs font-semibold text-[var(--ink-muted)]">
                L{activeLesson.number} · {activeLesson.title} — Select a character ({formatCount(allLessonHanzi.length)})
              </span>
              <span className="text-xs text-[var(--ink-muted)]">
                Main ({formatCount(activeLesson.hanzi.length)})
                {activeLesson.readingHanzi.length > 0
                  ? ` · Reading (${formatCount(activeLesson.readingHanzi.length)})`
                  : ''}
              </span>
            </div>
            <div className="flex items-stretch gap-2 overflow-x-auto pb-1">
              {allLessonHanzi.map((h) => {
                const active = activeItem.char === h.char;
                const lexId = getHanziLexemeId(h);
                const isReading = Boolean(h.isReadingOnly);
                return (
                  <button
                    key={isReading ? `web-read-${h.char}` : `web-${lexId}`}
                    type="button"
                    onClick={() => {
                      setSelectedChar(h.char);
                      onStateChange?.({ mode: 'lesson', lessonId, char: h.char });
                    }}
                    className={`min-h-[48px] min-w-[56px] shrink-0 px-3 py-2 rounded-xl border text-center transition-colors flex flex-col items-center justify-center ${
                      active
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                        : 'bg-[var(--bg)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    <span
                      className={`font-hanzi text-xl leading-none font-semibold ${
                        settings.toneColors ? `tone-${h.tone}` : ''
                      }`}
                    >
                      {h.char}
                    </span>
                    <span className="text-[0.6875rem] font-mono text-[var(--ink-muted)] mt-1 leading-none">
                      {h.pinyin}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Centered Calm Word-Web Hero Card */}
          <div className="max-w-3xl mx-auto rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex items-start gap-4">
                <div
                  className={`font-hanzi text-5xl font-bold leading-none pt-1 ${
                    settings.toneColors ? `tone-${activeItem.tone}` : ''
                  }`}
                >
                  {activeItem.char}
                </div>
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <span className="font-mono text-lg font-semibold text-[var(--accent-text)]">
                      {activeItem.pinyin}
                    </span>
                    {activeItem.traditional !== activeItem.char && (
                      <span
                        className="font-hanzi text-lg text-[var(--ink-muted)]"
                        title="Traditional form"
                      >
                        ({activeItem.traditional})
                      </span>
                    )}
                  </div>
                  <div className="text-base font-medium text-[var(--ink)]">{activeItem.gloss}</div>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <span className="inline-flex items-center px-3 py-1 rounded-full bg-[var(--seal-soft)] text-[var(--seal-text)] text-xs font-medium">
                      {activeItem.radical} · {activeItem.radicalName}
                    </span>
                    {activeItem.isReadingOnly && (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[var(--surface-muted)] text-[var(--ink-muted)] text-xs font-medium">
                        Reading 生字
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handlePlayWord(activeItem.char)}
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] inline-flex items-center justify-center hover:bg-[var(--surface-muted)] transition-colors"
                  aria-label={`Hear pronunciation for ${activeItem.char}`}
                >
                  <Volume2 className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLabView('stroke');
                    onStateChange?.({ mode: 'lesson', lessonId, char: activeItem.char });
                  }}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--accent-text)] text-xs font-semibold hover:bg-[var(--surface-muted)] transition-colors inline-flex items-center gap-1.5"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Practice in Stroke Lab
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-[var(--border)] space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--ink)]">
                  读一读 Compound Web (以字组词)
                </h2>
                <span className="text-xs text-[var(--ink-muted)]">Tap any phrase to hear</span>
              </div>

              {activeItem.compounds.length > 0 ? (
                <div className="flex flex-wrap gap-2.5">
                  {activeItem.compounds.map((comp) => {
                    const isPlaying = playingWord === comp.word;
                    return (
                      <button
                        key={comp.word}
                        type="button"
                        onClick={() => {
                          setPreviewWord(comp.word);
                          handlePlayWord(comp.word);
                        }}
                        className={`min-h-[48px] rounded-2xl border px-4 py-2.5 inline-flex items-center gap-2.5 transition-colors text-left ${
                          isPlaying
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)]'
                        }`}
                      >
                        <span className="font-hanzi text-lg font-semibold leading-tight">
                          <ToneColoredWord
                            text={comp.word}
                            tones={comp.tones}
                            enabled={settings.toneColors}
                          />
                        </span>
                        <span className="flex flex-col leading-tight">
                          <span className="font-mono text-xs text-[var(--ink-muted)]">
                            {comp.pinyin}
                          </span>
                          <span className="text-xs text-[var(--ink-muted)]">{comp.gloss}</span>
                        </span>
                        <Volume2
                          className={`w-4 h-4 shrink-0 ${
                            isPlaying ? 'text-[var(--accent-text)]' : 'text-[var(--ink-muted)]'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] px-4 py-6 text-center text-xs text-[var(--ink-muted)]">
                  No morphological compounds listed for “{activeItem.char}” in this lesson. Tap Speak to hear the character or practice writing it in Stroke Lab.
                </div>
              )}
            </div>
          </div>

          {/* Shared per-word preview, example sentence & inline zaoju panel (Word-Web) */}
          <div className="max-w-3xl mx-auto">{renderPreviewPanel()}</div>

          {/* Grouped Inset Section: All Lesson Compounds · 本课词语网 (collapsible) */}
          <details className="group rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] divide-y divide-[var(--border)] overflow-hidden">
            <summary className="min-h-[44px] px-5 py-3.5 bg-[var(--bg)] cursor-pointer flex items-center justify-between gap-2 select-none list-none [&::-webkit-details-marker]:hidden">
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                All Lesson Compounds · 本课词语网
              </h3>
              <span className="inline-flex items-center gap-2 text-xs text-[var(--ink-muted)] shrink-0">
                <span>
                  L{activeLesson.number} · {formatCount(allLessonHanzi.length)} characters
                </span>
                <ChevronDown
                  className="w-4 h-4 shrink-0 text-[var(--ink-muted)] transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </span>
            </summary>

            {allLessonHanzi.map((h) => {
              const isSelected = h.char === activeItem.char;
              return (
                <div
                  key={`all-${h.isReadingOnly ? 'read-' : ''}${h.char}`}
                  className={`px-5 py-3.5 flex flex-col sm:flex-row sm:items-center gap-3 ${
                    isSelected ? 'bg-[var(--accent-soft)]' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedChar(h.char);
                      onStateChange?.({ mode: 'lesson', lessonId, char: h.char });
                    }}
                    className="min-h-[44px] sm:w-32 shrink-0 flex items-center gap-2.5 text-left rounded-xl px-2 py-1 hover:bg-[var(--surface-muted)] transition-colors"
                  >
                    <span
                      className={`font-hanzi text-2xl font-bold leading-none ${
                        settings.toneColors ? `tone-${h.tone}` : ''
                      }`}
                    >
                      {h.char}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-mono text-xs text-[var(--ink)] truncate">
                        {h.pinyin}
                      </span>
                      <span className="block text-[0.6875rem] text-[var(--ink-muted)] truncate">
                        {h.gloss}
                      </span>
                    </span>
                  </button>

                  <div className="flex flex-wrap gap-2 flex-1">
                    {h.compounds.length > 0 ? (
                      h.compounds.map((comp) => {
                        const isPlaying = playingWord === comp.word;
                        return (
                          <button
                            key={`${h.char}-${comp.word}`}
                            type="button"
                            onClick={() => handlePlayWord(comp.word)}
                            className={`min-h-[44px] px-3 py-1.5 rounded-xl border inline-flex items-center gap-2 text-xs transition-colors ${
                              isPlaying
                                ? 'border-[var(--accent)] bg-[var(--surface)] text-[var(--accent-text)]'
                                : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)] text-[var(--ink)]'
                            }`}
                          >
                            <span className="font-hanzi text-sm font-semibold">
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
          </details>
        </div>
      ) : (
        /* View 1: Stroke Lab (写一写) — Sticky Split-Pane Workspace */
        <div className="@container/workspace">
        <div className="@container space-y-3">
          {/* Mobile-only compact horizontal character carousel directly above the canvas */}
          <div className="@[860px]:hidden rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => stepLessonChar(-1)}
                aria-label="Previous character"
                className="min-h-[44px] min-w-[44px] shrink-0 inline-flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="flex-1 min-w-0 overflow-x-auto">
                <div className="flex items-center gap-2 w-max px-0.5 py-0.5">
                  {activeLesson.hanzi.map((h) => renderLessonCharTile(h, 'mobile'))}
                  {activeLesson.readingHanzi.length > 0 && (
                    <>
                      <span className="h-8 w-px bg-[var(--border)] shrink-0" aria-hidden="true" />
                      {activeLesson.readingHanzi.map((h) => renderLessonCharTile(h, 'mobile'))}
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => stepLessonChar(1)}
                aria-label="Next character"
                className="min-h-[44px] min-w-[44px] shrink-0 inline-flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-2 pt-2 border-t border-[var(--border)] flex items-center justify-between gap-2">
              <span className="text-[0.6875rem] font-medium text-[var(--ink-muted)]">
                {formatCount(lessonMasteryCount)}/{formatCount(allLessonHanzi.length)} mastered
              </span>
              <button
                type="button"
                onClick={handleStartGuidedPractice}
                className="min-h-[44px] px-3 rounded-xl bg-[var(--jade-fill)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Guided Practice
              </button>
            </div>
          </div>

          {/* Mobile-only focused workspace tabs + compact quick strip (low-scroll phone flow) */}
          <div className="@[860px]:hidden space-y-2">
            <div
              role="tablist"
              aria-label="Hanzi workspace panes"
              className="grid grid-cols-3 gap-1 bg-[var(--surface-muted)] p-1 rounded-xl border border-[var(--border)]"
            >
              {(
                [
                  { id: 'write' as const, label: 'Write 写' },
                  { id: 'details' as const, label: 'Details 字' },
                  { id: 'preview' as const, label: 'Preview 读' },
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
                    className={`min-h-[44px] rounded-lg px-2 py-1.5 text-xs font-semibold leading-tight transition-colors ${
                      active
                        ? 'bg-[var(--surface)] text-[var(--ink)] shadow-[var(--shadow-subtle)] border border-[var(--border)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] px-3 py-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => handlePlayWord(activeItem.char)}
                aria-label={`Hear ${activeItem.char}`}
                className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] inline-flex items-center justify-center"
              >
                <Volume2 className="w-4 h-4" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span
                    className={`font-hanzi text-xl font-bold leading-none ${
                      settings.toneColors ? `tone-${activeItem.tone}` : ''
                    }`}
                  >
                    {activeItem.char}
                  </span>
                  <span className="font-mono text-[0.6875rem] text-[var(--ink-muted)] truncate">
                    {activeItem.pinyin} · {activeItem.gloss}
                  </span>
                </div>
              </div>
              {activeItem.compounds.slice(0, 2).map((comp) => (
                <button
                  key={`quick-${comp.word}`}
                  type="button"
                  onClick={() => {
                    handleSelectPreviewWord(comp.word);
                    setWorkspaceTab('preview');
                  }}
                  className="min-h-[44px] shrink-0 px-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-xs font-hanzi font-semibold"
                >
                  <ToneColoredWord
                    text={comp.word}
                    tones={comp.tones}
                    enabled={settings.toneColors}
                  />
                </button>
              ))}
            </div>
          </div>

          {/* Sticky Split-Pane Workspace (lg+) */}
          <div className="grid grid-cols-1 @[860px]:grid-cols-12 gap-4 items-start">
            {/* Left: Sticky Character Rail (desktop) */}
            <aside
              className={`hidden @[860px]:block @[860px]:col-span-3 @[1060px]:col-span-3 @[860px]:sticky @[860px]:top-[calc(var(--safe-top)+1rem)] ${
                writingHand === 'left' ? '@[860px]:order-3' : '@[860px]:order-1'
              }`}
            >
              <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <div className="text-[0.6875rem] font-semibold text-[var(--ink-muted)]">
                    L{activeLesson.number} · Main 生字 ({formatCount(activeLesson.hanzi.length)})
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => stepLessonChar(-1)}
                      aria-label="Previous character"
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => stepLessonChar(1)}
                      aria-label="Next character"
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="text-[0.6875rem] font-medium text-[var(--ink-muted)]">
                  {formatCount(lessonMasteryCount)}/{formatCount(allLessonHanzi.length)} mastered
                </div>
                <button
                  type="button"
                  onClick={handleStartGuidedPractice}
                  className="min-h-[44px] w-full rounded-xl bg-[var(--jade-fill)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors hover:opacity-95"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Guided Practice
                </button>
                <div className="@[860px]:max-h-[calc(100dvh-9.5rem)] overflow-y-auto overscroll-contain pr-1 space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    {activeLesson.hanzi.map((h) => renderLessonCharTile(h, 'rail'))}
                  </div>
                  {activeLesson.readingHanzi.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-[var(--border)]">
                      <div className="text-[0.6875rem] font-semibold text-[var(--ink-muted)]">
                        Reading 生字 ({formatCount(activeLesson.readingHanzi.length)})
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {activeLesson.readingHanzi.map((h) => renderLessonCharTile(h, 'rail'))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </aside>

            {/* Center: Sticky 米字格 Canvas & 3-Stage Workbook Drill */}
            <section
              className={`${
                workspaceTab === 'write' ? '' : 'hidden @[860px]:block'
              } @[860px]:col-span-4 @[1060px]:col-span-5 @[860px]:sticky @[860px]:top-[calc(var(--safe-top)+1rem)] ${
                writingHand === 'left' ? '@[860px]:order-1' : '@[860px]:order-2'
              }`}
            >
              <div className="@container rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-4 flex flex-col items-center space-y-3">
                <div className="w-full flex flex-wrap items-center justify-between gap-1.5 text-xs text-[var(--ink-muted)]">
                  <span>Interactive 米字格 Canvas</span>
                  <span className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-[var(--seal-soft)] text-[var(--seal-text)] font-semibold text-[0.6875rem]">
                      Write FSRS: {activeRecord?.writingFsrsCard
                        ? `${activeRecord.writingFsrsCard.stability.toFixed(1)}d`
                        : 'New'}
                    </span>
                    <span className="font-mono">
                      {strokeCount ? `${formatCount(strokeCount)} strokes` : 'Loading...'}
                    </span>
                  </span>
                  {writeStampVisible && <SealStamp label="写会" size="sm" animate />}
                </div>

                {/* 3-Stage Workbook Writing Drill: 1. Trace 描红 → 2. Ghost 半临 → 3. Recall 默写 */}
                <div
                  role="group"
                  aria-label="3-stage workbook writing drill"
                  className="w-full grid grid-cols-3 gap-1 bg-[var(--surface-muted)] p-1 rounded-xl border border-[var(--border)]"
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
                        className={`min-h-[44px] px-1.5 py-1 rounded-lg text-[0.6875rem] leading-tight font-semibold inline-flex items-center justify-center gap-1 text-center transition-colors ${
                          active
                            ? 'bg-[var(--seal-fill)] text-white shadow-[var(--shadow-subtle)]'
                            : done
                              ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                              : 'text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {done && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                        <span>{s.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="inline-flex items-center px-3 py-1 rounded-full bg-[var(--seal-soft)] text-[var(--seal-text)] text-xs font-medium">
                  Radical: {activeItem.radical} · {activeItem.radicalName}
                </div>

              <div
                ref={canvasBoxRef}
                className="relative w-full max-w-[260px] xl:max-w-[340px] aspect-square rounded-2xl border border-[var(--border)] bg-[var(--bg)] overflow-hidden flex items-center justify-center shadow-[inset_0_1px_3px_rgba(31,30,28,0.05)]"
              >
                {/* 米字格 SVG background guides */}
                <svg
                  viewBox="0 0 260 260"
                  className="absolute inset-0 w-full h-full pointer-events-none opacity-60"
                >
                  <line x1="130" y1="0" x2="130" y2="260" stroke="var(--border)" strokeDasharray="4 4" />
                  <line x1="0" y1="130" x2="260" y2="130" stroke="var(--border)" strokeDasharray="4 4" />
                  <line x1="0" y1="0" x2="260" y2="260" stroke="var(--border)" strokeDasharray="4 4" />
                  <line x1="260" y1="0" x2="0" y2="260" stroke="var(--border)" strokeDasharray="4 4" />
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
                    (drillStage === 'trace' || drillStage === 'ghost' || showStrokeGuideHint)
                  }
                />
              </div>

              <div className="grid grid-cols-2 @[340px]:grid-cols-4 gap-2 w-full">
                <button
                  type="button"
                  onClick={handleAnimate}
                  className="min-h-[44px] px-2.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Play className="w-3.5 h-3.5 shrink-0" />
                  <span>Animate</span>
                </button>
                <button
                  type="button"
                  onClick={handleStartQuiz}
                  className="min-h-[44px] px-2.5 py-2 rounded-xl bg-[var(--seal-fill)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>{quizActive ? 'Restart' : 'Practice'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleHintStroke}
                  className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    !quizActive && showOutline
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  <Lightbulb className="w-3.5 h-3.5 shrink-0" />
                  <span>Hint Stroke</span>
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  className="min-h-[44px] px-2.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>Clear</span>
                </button>
              </div>

              {/* Writing preferences: Apple Pencil palm rejection + left-handed layout mirror */}
              <div className="grid grid-cols-1 @[860px]/workspace:grid-cols-2 gap-2 w-full">
                <button
                  type="button"
                  onClick={handleTogglePenOnly}
                  aria-pressed={penOnly}
                  className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    penOnly
                      ? 'border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal-text)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <PenTool className="w-3.5 h-3.5 shrink-0" />
                  <span>Pencil Only{penOnly ? ' · On' : ''}</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleWritingHand}
                  aria-pressed={writingHand === 'left'}
                  className={`hidden @[860px]/workspace:inline-flex min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-semibold items-center justify-center gap-1.5 transition-colors ${
                    writingHand === 'left'
                      ? 'border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal-text)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{writingHand === 'left' ? 'Left-Handed' : 'Right-Handed'}</span>
                </button>
              </div>

              <div className="w-full text-center text-xs text-[var(--ink-muted)] bg-[var(--bg)] rounded-xl px-3 py-2 border border-[var(--border)]">
                {strokeStatus}
              </div>
              {stageSavedMsg && (
                <p className="text-[0.6875rem] text-[var(--jade-text)] font-semibold text-center">
                  {stageSavedMsg}
                </p>
              )}
              </div>
            </section>

            {/* Right: Etymology, Component Tree, Tone-Pinyin Drill & 读一读 Preview */}
            <div
              className={`@[860px]:col-span-5 @[1060px]:col-span-4 space-y-4 ${
                writingHand === 'left' ? '@[860px]:order-2' : '@[860px]:order-3'
              }`}
            >
              {/* Desktop right-pane switcher: Words & 造句 vs Components & Pinyin */}
              <div
                role="tablist"
                aria-label="Character pane"
                className="hidden @[860px]:grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)]"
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

              <div
                className={`${
                  workspaceTab === "details" ? "block" : "hidden"
                } ${
                  desktopRightTab === "details" ? "@[860px]:block" : "@[860px]:hidden"
                } rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-subtle)] p-5 space-y-4`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-baseline gap-3">
                      <span
                        className={`font-hanzi text-5xl font-bold ${
                          settings.toneColors ? `tone-${activeItem.tone}` : ''
                        }`}
                      >
                        {activeItem.char}
                      </span>
                      {activeItem.traditional !== activeItem.char && (
                        <span
                          className="font-hanzi text-2xl text-[var(--ink-muted)]"
                          title="Traditional form"
                        >
                          ({activeItem.traditional})
                        </span>
                      )}
                      <span className="font-mono text-lg font-semibold text-[var(--seal-text)]">
                        {activeItem.pinyin}
                      </span>
                    </div>
                    <div className="text-base font-medium mt-1">{activeItem.gloss}</div>
                    <div className="text-xs text-[var(--ink-muted)] mt-0.5">
                      Radical: {activeItem.radical} · {activeItem.radicalName}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePlayWord(activeItem.char)}
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl bg-[var(--seal-soft)] text-[var(--seal-text)] hover:bg-[var(--surface-muted)] transition-colors shrink-0"
                    aria-label="Hear character pronunciation"
                  >
                    <Volume2 className="w-5 h-5" />
                  </button>
                </div>

                {activeItem.polyphoneAlert && (
                  <div className="rounded-xl bg-[var(--amber-soft)] border border-[var(--border)] px-3.5 py-2.5 text-xs flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-[var(--amber-text)] shrink-0 mt-0.5" />
                    <span>{activeItem.polyphoneAlert}</span>
                  </div>
                )}

                {activePolyEvolution && (
                  <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2 text-xs text-[var(--ink-muted)]">
                    <strong className="text-[var(--amber-text)]">Books 1-4 -&gt; Book 5:</strong>{' '}
                    {activePolyEvolution.summary}
                  </div>
                )}

                {/* Functional Component Breakdown */}
                <div className="space-y-2">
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
                          className={`min-h-[44px] px-3 py-1.5 rounded-xl border text-xs flex items-center gap-2 transition-colors ${
                            isActive
                              ? 'border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal-text)] shadow-[var(--shadow-subtle)]'
                              : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--accent)] hover:bg-[var(--surface-muted)]'
                          }`}
                        >
                          <span className="font-hanzi text-lg font-bold">{c.part}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[0.6875rem] font-medium ${
                              c.role === 'semantic'
                                ? 'bg-[var(--jade-soft)] text-[var(--jade-text)]'
                                : c.role === 'phonetic'
                                  ? 'bg-[var(--amber-soft)] text-[var(--amber-text)]'
                                  : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                            }`}
                          >
                            {formatRoleLabel(c.role)}
                          </span>
                          <span className="text-[var(--ink-muted)]">{c.hint}</span>
                          {c.origin && (
                            <span
                              className={`px-1.5 py-0.5 rounded-md text-[0.6875rem] font-mono font-semibold ${originBadgeClass}`}
                            >
                              B{c.origin.book}·L{c.origin.lesson}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[0.6875rem] text-[var(--ink-muted)]">
                    Hover or tap a component to highlight its strokes on the 米字格 canvas
                  </p>
                  {componentOrigins.some((c) => Boolean(c.origin)) && (
                    <p className="text-[0.6875rem] text-[var(--ink-muted)]">
                      Badges like B1·L6 mark components you already learned in Books 1-4.
                    </p>
                  )}
                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                    {activeItem.etymologyNote}
                  </p>
                </div>

                {/* Tone-Enforced Pinyin Typing Drill */}
                <form
                  onSubmit={handleCheckPinyin}
                  className="pt-3 border-t border-[var(--border)] space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="hanzi-pinyin-input" className="font-semibold">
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
                      className="flex-1 min-h-[44px] px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] font-mono"
                    />
                    <button
                      type="submit"
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--ink)] text-[var(--bg)] text-xs font-semibold"
                    >
                      Verify
                    </button>
                  </div>
                  {pinyinFeedback && (
                    <div
                      className={`text-xs flex items-center gap-1.5 font-medium ${
                        pinyinFeedback.ok ? 'text-[var(--jade-text)]' : 'text-[var(--seal-text)]'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      {pinyinFeedback.msg}
                    </div>
                  )}
                </form>
              </div>

              {/* Shared 读一读 Preview, example sentence & inline zaoju panel */}
              <div
                className={`${
                  workspaceTab === "preview" ? "block" : "hidden"
                } ${
                  desktopRightTab === "preview" ? "@[860px]:block" : "@[860px]:hidden"
                }`}
              >
                {renderPreviewPanel()}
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
