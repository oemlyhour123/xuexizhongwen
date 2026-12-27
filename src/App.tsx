import { AlertTriangle, RotateCcw } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
import { ConfirmAction } from './components/ConfirmAction.tsx';
import { Layout, type NavTab } from './components/Layout.tsx';
import { PwaUpdateBanner } from './components/PwaUpdateBanner.tsx';
import { LEXEME_MAP } from './data/curriculum.ts';
import {
  db,
  DEFAULT_SETTINGS,
  enrollLessonIntoFsrs,
  enrollUnitIntoFsrs,
  ensureSeeded,
  getLocalAccountOwner,
  getLocalLearnerSummary,
  loadSettings,
  requestPersistentStorage,
  resetLocalLearnerDataForAccountSwitch,
  saveSettings,
  setLocalAccountOwner,
  type AppSettings,
  type LastStudyLocation,
  type PrereqStatusRecord,
  type ZaojuEntry,
} from './lib/db.ts';
import { buildDailyQueue, type ReviewLogEntry, type StudyRecord } from './lib/fsrs.ts';
import type { QuizAttemptRecord } from './lib/quizEngine.ts';
import {
  buildAppPath,
  DEFAULT_BOOK_ID,
  parseAppRoute,
  type AppRouteState,
} from './lib/router.ts';
import {
  getSupabaseSession,
  onSupabaseAuthChange,
  signOutSupabase,
  syncWithSupabase,
} from './lib/supabaseSync.ts';
import {
  createSyncCoordinator,
  type SyncCoordinator,
  type SyncCoordinatorState,
} from './lib/syncCoordinator.ts';
import type { UnitReviewData } from './types/curriculum.ts';

const Dashboard = lazy(() => import('./pages/Dashboard.tsx').then((m) => ({ default: m.Dashboard })));
const ReaderPage = lazy(() => import('./pages/ReaderPage.tsx').then((m) => ({ default: m.ReaderPage })));
const HanziLabPage = lazy(() => import('./pages/HanziLabPage.tsx').then((m) => ({ default: m.HanziLabPage })));
const QuizPage = lazy(() => import('./pages/QuizPage.tsx').then((m) => ({ default: m.QuizPage })));
const ReviewPage = lazy(() => import('./pages/ReviewPage.tsx').then((m) => ({ default: m.ReviewPage })));
const WorkshopPage = lazy(() => import('./pages/WorkshopPage.tsx').then((m) => ({ default: m.WorkshopPage })));
const DiagnosticPage = lazy(() =>
  import('./pages/DiagnosticPage.tsx').then((m) => ({ default: m.DiagnosticPage }))
);

function PageLoadingFallback() {
  return (
    <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-10 text-center text-sm text-[var(--ink-muted)]">
      Loading studio module…
    </div>
  );
}

const isPlayableLexeme = (id: string) => LEXEME_MAP.has(id);

export function App() {
  const initialRoute = useMemo<AppRouteState>(() => {
    if (typeof window === 'undefined') {
      return { tab: 'dashboard', bookId: DEFAULT_BOOK_ID };
    }
    return parseAppRoute(window.location.pathname, window.location.search);
  }, []);

  const [ready, setReady] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [quarantinedIds, setQuarantinedIds] = useState<string[]>([]);
  const [bookId, setBookId] = useState<string>(initialRoute.bookId || DEFAULT_BOOK_ID);
  const [activeTab, setActiveTab] = useState<NavTab>(initialRoute.tab);
  const [lessonId, setLessonId] = useState(initialRoute.lessonId || 'lesson-1');
  const [quizId, setQuizId] = useState<string | undefined>(initialRoute.quizId);
  const [quizBook, setQuizBook] = useState<1 | 2 | 3 | 4 | 5>(initialRoute.quizBook ?? 5);
  const [hanziChar, setHanziChar] = useState<string | undefined>(initialRoute.char);
  const [hanziMode, setHanziMode] = useState<'lesson' | 'contrast'>(
    initialRoute.hanziMode ?? 'lesson'
  );
  const [hanziContrastSubTab, setHanziContrastSubTab] = useState<'lookalikes' | 'polyphones'>(
    initialRoute.hanziContrastSubTab ?? 'lookalikes'
  );
  const [workshopTab, setWorkshopTab] = useState<'grammar' | 'zaoju' | 'speaking' | 'reviews'>(
    initialRoute.workshopTab ?? 'zaoju'
  );
  const [reviewId, setReviewId] = useState<UnitReviewData['id']>(
    initialRoute.reviewId ?? 'review-1'
  );
  const [diagnosticLessonFilter, setDiagnosticLessonFilter] = useState<string | undefined>(
    initialRoute.tab === 'diagnostic' ? initialRoute.lessonId : undefined
  );
  const [diagnosticReturnLessonId, setDiagnosticReturnLessonId] = useState<string | undefined>(
    initialRoute.tab === 'diagnostic' ? initialRoute.lessonId : undefined
  );
  const [studyFocusMode, setStudyFocusMode] = useState(false);

  const [records, setRecords] = useState<StudyRecord[]>([]);
  const [prereqs, setPrereqs] = useState<PrereqStatusRecord[]>([]);
  const [logs, setLogs] = useState<ReviewLogEntry[]>([]);
  const [zaojuEntries, setZaojuEntries] = useState<ZaojuEntry[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttemptRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());

  const [storagePersisted, setStoragePersisted] = useState(false);
  const [cloudEmail, setCloudEmail] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncCoordinatorState>({
    status: 'local',
    userId: null,
    lastSyncedAt: null,
    lastError: null,
    dirtyCount: 0,
  });

  // Explicit account-switch / guest-data adoption prompt
  const [accountAdoptPrompt, setAccountAdoptPrompt] = useState<{
    userId: string;
    email: string;
    previousOwner: string | null;
    reviewedRecords: number;
    zaojuEntries: number;
    quizAttempts: number;
  } | null>(null);
  const [adoptingAccount, setAdoptingAccount] = useState(false);
  const [discardLocalConfirmOpen, setDiscardLocalConfirmOpen] = useState(false);

  const pendingScrollTimerRef = useRef<number | null>(null);
  const hasAppliedThemeRef = useRef(false);
  const themeTimerRef = useRef<number | null>(null);
  const coordinatorRef = useRef<SyncCoordinator | null>(null);

  // Latest route state ref so stabilized callbacks never recreate on state transitions (F-01)
  const routeRef = useRef({
    bookId,
    lessonId,
    quizId,
    quizBook,
    hanziChar,
    hanziMode,
    hanziContrastSubTab,
    workshopTab,
    reviewId,
  });
  routeRef.current = {
    bookId,
    lessonId,
    quizId,
    quizBook,
    hanziChar,
    hanziMode,
    hanziContrastSubTab,
    workshopTab,
    reviewId,
  };

  useEffect(() => {
    return () => {
      if (pendingScrollTimerRef.current !== null) {
        window.clearTimeout(pendingScrollTimerRef.current);
        pendingScrollTimerRef.current = null;
      }
      if (themeTimerRef.current !== null) {
        window.clearTimeout(themeTimerRef.current);
        themeTimerRef.current = null;
      }
    };
  }, []);

  const pushRouteUrl = useCallback((state: AppRouteState, replace = false) => {
    if (typeof window === 'undefined') return;
    const nextPath = buildAppPath(state);
    const currentPath = `${window.location.pathname}${window.location.search}`;
    if (currentPath !== nextPath) {
      if (replace) window.history.replaceState(null, '', nextPath);
      else window.history.pushState(null, '', nextPath);
    }
  }, []);

  const readDataFromDb = useCallback(async () => {
    const [recRows, preRows, logRows, zRows, qaRows, cfg] = await Promise.all([
      db.studyRecords.toArray(),
      db.prereqStatus.toArray(),
      db.reviewLogs.toArray(),
      db.zaojuEntries.orderBy('id').reverse().toArray(),
      db.quizAttempts.toArray(),
      loadSettings(),
    ]);
    setRecords(recRows);
    setPrereqs(preRows);
    setLogs(logRows);
    setZaojuEntries(zRows);
    setQuizAttempts(qaRows);
    setSettings(cfg);
    setQuarantinedIds(recRows.filter((r) => r.quarantined).map((r) => r.lexemeId));
  }, []);

  // Initialize single-flight sync coordinator
  useEffect(() => {
    const coord = createSyncCoordinator({
      performSync: (userId, isCurrentSession) =>
        syncWithSupabase(userId, { isCurrentSession }),
      onSynced: async () => {
        await readDataFromDb();
      },
    });
    coordinatorRef.current = coord;
    setSyncState(coord.getState());
    const unsub = coord.subscribe(setSyncState);
    return () => {
      unsub();
      coord.dispose();
      coordinatorRef.current = null;
    };
  }, [readDataFromDb]);

  const refreshData = useCallback(async () => {
    await readDataFromDb();
    coordinatorRef.current?.markDirty(true);
  }, [readDataFromDb]);

  const initStudio = useCallback(async () => {
    setStartupError(null);
    try {
      const migration = await ensureSeeded();
      setQuarantinedIds(migration.quarantinedIds);
      await readDataFromDb();
      const persisted = await requestPersistentStorage();
      setStoragePersisted(persisted);
      setReady(true);
    } catch (err) {
      setStartupError(
        err instanceof Error
          ? err.message
          : 'Could not open local IndexedDB storage. Check private browsing or storage quotas.'
      );
    }
  }, [readDataFromDb]);

  useEffect(() => {
    void initStudio();
  }, [initStudio]);

  // Helper to activate a Supabase session cleanly with explicit guest/account-switch guard
  const activateCloudSession = useCallback(async (userId: string, email: string) => {
    const owner = await getLocalAccountOwner();
    if (owner === userId) {
      setCloudEmail(email);
      coordinatorRef.current?.setSession(userId);
      void coordinatorRef.current?.syncNow();
      return;
    }

    const summary = await getLocalLearnerSummary();
    const hasMeaningfulLocalProgress =
      summary.reviewedRecords > 0 ||
      summary.zaojuEntries > 0 ||
      summary.quizAttempts > 0 ||
      summary.prereqStatus > 0;

    if (hasMeaningfulLocalProgress && owner !== userId) {
      setCloudEmail(email);
      setAccountAdoptPrompt({
        userId,
        email,
        previousOwner: owner,
        reviewedRecords: summary.reviewedRecords,
        zaojuEntries: summary.zaojuEntries,
        quizAttempts: summary.quizAttempts,
      });
      return;
    }

    await setLocalAccountOwner(userId);
    setCloudEmail(email);
    coordinatorRef.current?.setSession(userId);
    void coordinatorRef.current?.syncNow();
  }, []);

  const handleConfirmMergeLocalToAccount = useCallback(async () => {
    if (!accountAdoptPrompt || adoptingAccount) return;
    setAdoptingAccount(true);
    try {
      await setLocalAccountOwner(accountAdoptPrompt.userId);
      coordinatorRef.current?.setSession(accountAdoptPrompt.userId);
      setAccountAdoptPrompt(null);
      void coordinatorRef.current?.syncNow();
    } finally {
      setAdoptingAccount(false);
    }
  }, [accountAdoptPrompt, adoptingAccount]);

  const handleStartFreshFromCloud = useCallback(async () => {
    if (!accountAdoptPrompt || adoptingAccount) return;
    setAdoptingAccount(true);
    try {
      await resetLocalLearnerDataForAccountSwitch();
      await setLocalAccountOwner(accountAdoptPrompt.userId);
      await readDataFromDb();
      coordinatorRef.current?.setSession(accountAdoptPrompt.userId);
      setDiscardLocalConfirmOpen(false);
      setAccountAdoptPrompt(null);
      void coordinatorRef.current?.syncNow();
    } finally {
      setAdoptingAccount(false);
    }
  }, [accountAdoptPrompt, adoptingAccount, readDataFromDb]);

  // Listen for Supabase session & browser online/offline transitions
  useEffect(() => {
    let active = true;
    void getSupabaseSession().then((sess) => {
      if (!active || !sess) return;
      void activateCloudSession(sess.user.id, sess.user.email ?? sess.user.id);
    });
    const unsubscribe = onSupabaseAuthChange((sess) => {
      if (!active) return;
      if (sess) {
        void activateCloudSession(sess.user.id, sess.user.email ?? sess.user.id);
      } else {
        setCloudEmail(null);
        setDiscardLocalConfirmOpen(false);
        setAccountAdoptPrompt(null);
        coordinatorRef.current?.setSession(null);
      }
    });
    const onOnline = () => coordinatorRef.current?.handleOnlineChange(true);
    const onOffline = () => coordinatorRef.current?.handleOnlineChange(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [activateCloudSession]);

  // Sync browser Back/Forward history navigation
  useEffect(() => {
    const onPopState = () => {
      const parsed = parseAppRoute(window.location.pathname, window.location.search);
      setBookId(parsed.bookId || DEFAULT_BOOK_ID);
      setActiveTab(parsed.tab);
      if (parsed.lessonId) setLessonId(parsed.lessonId);
      setQuizId(parsed.tab === 'quiz' ? parsed.quizId : undefined);
      if (parsed.tab === 'quiz') setQuizBook(parsed.quizBook ?? 5);
      setHanziChar(parsed.char);
      if (parsed.hanziMode) setHanziMode(parsed.hanziMode);
      if (parsed.hanziContrastSubTab) setHanziContrastSubTab(parsed.hanziContrastSubTab);
      if (parsed.workshopTab) setWorkshopTab(parsed.workshopTab);
      if (parsed.reviewId) setReviewId(parsed.reviewId);
      setDiagnosticLessonFilter(parsed.tab === 'diagnostic' ? parsed.lessonId : undefined);
      setStudyFocusMode(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Normalize unknown or removed routes (e.g. /research) back to '/' without touching auth callbacks
  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      initialRoute.tab === 'dashboard' &&
      initialRoute.bookId === DEFAULT_BOOK_ID &&
      window.location.pathname !== '/' &&
      !window.location.search &&
      !window.location.hash
    ) {
      window.history.replaceState(null, '', '/');
    }
  }, [initialRoute]);

  // Apply light/dark theme class to <html> and sync browser theme-color meta
  useEffect(() => {
    const root = document.documentElement;
    const mql =
      typeof window !== 'undefined'
        ? window.matchMedia?.('(prefers-color-scheme: dark)')
        : undefined;
    const apply = () => {
      const isDark =
        settings.theme === 'dark' || (settings.theme === 'system' && Boolean(mql?.matches));
      const prefersReduced =
        typeof window !== 'undefined' &&
        Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
      // Subsequent theme flips cross-fade surfaces for ~240ms; initial mount applies instantly.
      if (hasAppliedThemeRef.current && ready && !prefersReduced) {
        if (themeTimerRef.current !== null) window.clearTimeout(themeTimerRef.current);
        root.classList.add('theme-transitioning');
        themeTimerRef.current = window.setTimeout(() => {
          themeTimerRef.current = null;
          root.classList.remove('theme-transitioning');
        }, 240);
      }
      root.classList.toggle('dark', isDark);
      const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
      const themeMeta = document.getElementById('app-theme-color');
      if (themeMeta && bg) themeMeta.setAttribute('content', bg);
    };
    apply();
    if (ready) hasAppliedThemeRef.current = true;
    if (settings.theme !== 'system' || !mql) return;
    mql.addEventListener('change', apply);
    return () => mql.removeEventListener('change', apply);
  }, [settings.theme, ready]);

  // Refresh queue clock on visibility return, midnight rollover, and upcoming learning step due time
  const queueInfo = useMemo(
    () =>
      buildDailyQueue(
        records,
        {
          newPerDay: settings.newPerDay,
          maxReviewsPerDay: settings.maxReviewsPerDay,
          desiredRetention: settings.desiredRetention,
        },
        new Date(clockNowMs),
        isPlayableLexeme
      ),
    [records, settings.newPerDay, settings.maxReviewsPerDay, settings.desiredRetention, clockNowMs]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bump = () => setClockNowMs(Date.now());
    const onVisibility = () => {
      if (document.visibilityState === 'visible') bump();
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Wake up either when next same-day learning step is due or at local midnight
    const now = new Date();
    const nextMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      0,
      0,
      2
    ).getTime();
    const nextStepMs = queueInfo.nextDueAt ? Date.parse(queueInfo.nextDueAt) : Number.POSITIVE_INFINITY;
    const wakeAt = Math.min(nextMidnight, Number.isFinite(nextStepMs) ? nextStepMs + 500 : nextMidnight);
    const delay = Math.max(1000, Math.min(wakeAt - Date.now(), 6 * 60 * 60 * 1000));
    const timer = window.setTimeout(bump, delay);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearTimeout(timer);
    };
  }, [queueInfo.nextDueAt, clockNowMs]);

  const handleUpdateSettings = useCallback(async (partial: Partial<AppSettings>) => {
    const updated = await saveSettings(partial);
    setSettings(updated);
    coordinatorRef.current?.markDirty(true);
  }, []);

  const recordStudyLocation = useCallback((loc: LastStudyLocation) => {
    void saveSettings({ lastStudyLocation: loc })
      .then((updated) => setSettings(updated))
      .catch(() => {});
  }, []);

  const handleEnrollLesson = useCallback(
    async (id: string) => {
      await enrollLessonIntoFsrs(id);
      await refreshData();
    },
    [refreshData]
  );

  const handleEnrollUnit = useCallback(
    async (unitNumber: number) => {
      await enrollUnitIntoFsrs(unitNumber);
      await refreshData();
    },
    [refreshData]
  );

  const handleNavigate = useCallback(
    (
      tab: NavTab,
      opts?: {
        lessonId?: string;
        char?: string;
        workshopTab?: 'grammar' | 'zaoju' | 'speaking' | 'reviews';
        reviewId?: UnitReviewData['id'];
        quizId?: string;
        quizBook?: 1 | 2 | 3 | 4 | 5;
        hanziMode?: 'lesson' | 'contrast';
        hanziContrastSubTab?: 'lookalikes' | 'polyphones';
        diagnosticLessonId?: string;
        scrollToId?: string;
      }
    ) => {
      if (pendingScrollTimerRef.current !== null) {
        window.clearTimeout(pendingScrollTimerRef.current);
        pendingScrollTimerRef.current = null;
      }
      const cur = routeRef.current;
      const nextLessonId = opts?.lessonId ?? cur.lessonId;
      const nextChar =
        opts?.char !== undefined ? opts.char : opts?.lessonId ? undefined : cur.hanziChar;
      const nextHanziMode =
        opts?.hanziMode ?? (tab === 'hanzi' && opts?.lessonId ? 'lesson' : cur.hanziMode);
      const nextContrastSub = opts?.hanziContrastSubTab ?? cur.hanziContrastSubTab;
      const nextWorkshopTab = opts?.workshopTab ?? cur.workshopTab;
      const nextReviewId = opts?.reviewId ?? cur.reviewId;
      const nextQuizId =
        opts?.quizId !== undefined ? opts.quizId : tab === 'quiz' ? undefined : cur.quizId;
      const nextQuizBook = opts?.quizBook ?? (tab === 'quiz' && !opts?.quizId ? 5 : cur.quizBook);

      if (opts?.lessonId) setLessonId(nextLessonId);
      setHanziChar(nextChar);
      setHanziMode(nextHanziMode);
      setHanziContrastSubTab(nextContrastSub);
      setWorkshopTab(nextWorkshopTab);
      setReviewId(nextReviewId);
      setQuizId(tab === 'quiz' ? nextQuizId : undefined);
      if (tab === 'quiz') setQuizBook(nextQuizBook);
      if (tab === 'diagnostic') {
        setDiagnosticLessonFilter(opts?.diagnosticLessonId);
        setDiagnosticReturnLessonId(opts?.diagnosticLessonId);
      }
      setActiveTab(tab);
      setStudyFocusMode(false);

      // Persist last meaningful study location for Dashboard Resume card
      if (
        tab === 'reader' ||
        tab === 'hanzi' ||
        tab === 'workshop' ||
        tab === 'quiz' ||
        tab === 'review'
      ) {
        recordStudyLocation({
          tab,
          lessonId: nextLessonId,
          ...(nextChar ? { char: nextChar } : {}),
          updatedAt: new Date().toISOString(),
        });
      }

      pushRouteUrl({
        tab,
        bookId: cur.bookId,
        lessonId: tab === 'diagnostic' ? opts?.diagnosticLessonId : nextLessonId,
        char: nextChar,
        hanziMode: nextHanziMode,
        hanziContrastSubTab: nextContrastSub,
        workshopTab: nextWorkshopTab,
        reviewId: nextReviewId,
        quizId: tab === 'quiz' ? nextQuizId : undefined,
        quizBook: tab === 'quiz' && !nextQuizId ? nextQuizBook : undefined,
      });

      if (opts?.scrollToId) {
        const scrollId = opts.scrollToId;
        const prefersReduced =
          typeof window !== 'undefined' &&
          Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
        let attempts = 0;
        const tryScroll = () => {
          const el = document.getElementById(scrollId);
          if (el) {
            pendingScrollTimerRef.current = null;
            el.scrollIntoView({
              behavior: prefersReduced ? 'auto' : 'smooth',
              block: 'start',
            });
            return;
          }
          attempts += 1;
          if (attempts < 15) {
            pendingScrollTimerRef.current = window.setTimeout(tryScroll, 60);
          } else {
            pendingScrollTimerRef.current = null;
          }
        };
        pendingScrollTimerRef.current = window.setTimeout(tryScroll, 60);
      } else if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
        const mainEl = document.getElementById('studio-main');
        mainEl?.focus({ preventScroll: true });
      }
    },
    [pushRouteUrl, recordStudyLocation]
  );

  const handleSelectTab = useCallback(
    (t: NavTab) => {
      handleNavigate(t);
    },
    [handleNavigate]
  );

  // Stabilized child callbacks (F-01: never recreate on unrelated App rerenders)
  const handleReaderLessonChange = useCallback(
    (id: string) => {
      setLessonId(id);
      pushRouteUrl({ tab: 'reader', bookId: routeRef.current.bookId, lessonId: id });
      recordStudyLocation({ tab: 'reader', lessonId: id, updatedAt: new Date().toISOString() });
    },
    [pushRouteUrl, recordStudyLocation]
  );

  const handleOpenInHanziLab = useCallback(
    (ch: string, lId: string) => {
      handleNavigate('hanzi', { lessonId: lId, char: ch, hanziMode: 'lesson' });
    },
    [handleNavigate]
  );

  const handleOpenLessonQuiz = useCallback(
    (lId: string) => {
      handleNavigate('quiz', { quizId: lId, lessonId: lId });
    },
    [handleNavigate]
  );

  const handleOpenDiagnosticForLesson = useCallback(
    (lId: string) => {
      handleNavigate('diagnostic', { diagnosticLessonId: lId });
    },
    [handleNavigate]
  );

  const handleHanziStateChange = useCallback(
    (next: {
      lessonId?: string;
      char?: string;
      mode?: 'lesson' | 'contrast';
      contrastSubTab?: 'lookalikes' | 'polyphones';
    }) => {
      const cur = routeRef.current;
      const nextLesson = next.lessonId ?? cur.lessonId;
      const nextCharVal = next.char !== undefined ? next.char : cur.hanziChar;
      const nextModeVal = next.mode ?? cur.hanziMode;
      const nextSubVal = next.contrastSubTab ?? cur.hanziContrastSubTab;
      if (next.lessonId) setLessonId(nextLesson);
      if (next.char !== undefined) setHanziChar(nextCharVal);
      if (next.mode) setHanziMode(nextModeVal);
      if (next.contrastSubTab) setHanziContrastSubTab(nextSubVal);
      pushRouteUrl({
        tab: 'hanzi',
        bookId: cur.bookId,
        lessonId: nextLesson,
        char: nextCharVal,
        hanziMode: nextModeVal,
        hanziContrastSubTab: nextSubVal,
      });
      if (next.lessonId || next.char) {
        recordStudyLocation({
          tab: 'hanzi',
          lessonId: nextLesson,
          ...(nextCharVal ? { char: nextCharVal } : {}),
          updatedAt: new Date().toISOString(),
        });
      }
    },
    [pushRouteUrl, recordStudyLocation]
  );

  const handleQuizChange = useCallback(
    (id: string | undefined) => {
      const cur = routeRef.current;
      setQuizId(id);
      pushRouteUrl({
        tab: 'quiz',
        bookId: cur.bookId,
        quizId: id,
        quizBook: id ? undefined : cur.quizBook,
      });
    },
    [pushRouteUrl]
  );

  const handleQuizBookChange = useCallback(
    (b: 1 | 2 | 3 | 4 | 5) => {
      const cur = routeRef.current;
      setQuizBook(b);
      pushRouteUrl({ tab: 'quiz', bookId: cur.bookId, quizBook: b });
    },
    [pushRouteUrl]
  );

  const handleOpenReader = useCallback(
    (lId: string) => handleNavigate('reader', { lessonId: lId }),
    [handleNavigate]
  );

  const handleOpenReview = useCallback(
    (revId: UnitReviewData['id']) =>
      handleNavigate('workshop', { workshopTab: 'reviews', reviewId: revId }),
    [handleNavigate]
  );

  const handleWorkshopStateChange = useCallback(
    (next: {
      subTab?: 'grammar' | 'zaoju' | 'speaking' | 'reviews';
      lessonId?: string;
      reviewId?: UnitReviewData['id'];
    }) => {
      const cur = routeRef.current;
      const nextSub = next.subTab ?? cur.workshopTab;
      const nextL = next.lessonId ?? cur.lessonId;
      const nextRev = next.reviewId ?? cur.reviewId;
      if (next.subTab) setWorkshopTab(nextSub);
      if (next.lessonId) setLessonId(nextL);
      if (next.reviewId) setReviewId(nextRev);
      pushRouteUrl({
        tab: 'workshop',
        bookId: cur.bookId,
        lessonId: nextL,
        workshopTab: nextSub,
        reviewId: nextRev,
      });
      if (next.lessonId) {
        recordStudyLocation({
          tab: 'workshop',
          lessonId: nextL,
          updatedAt: new Date().toISOString(),
        });
      }
    },
    [pushRouteUrl, recordStudyLocation]
  );

  const handleOpenReviewQuiz = useCallback(
    (revId: string) => handleNavigate('quiz', { quizId: revId }),
    [handleNavigate]
  );

  const handleOpenQuizBook = useCallback(
    (b: 1 | 2 | 3 | 4) => handleNavigate('quiz', { quizBook: b }),
    [handleNavigate]
  );

  const handleCloudSyncNow = useCallback(() => {
    void coordinatorRef.current?.syncNow();
  }, []);

  const handleCloudSignOut = useCallback(() => {
    coordinatorRef.current?.setSession(null);
    setCloudEmail(null);
    setDiscardLocalConfirmOpen(false);
    setAccountAdoptPrompt(null);
    void signOutSupabase();
  }, []);

  const handleReturnHome = useCallback(() => {
    handleNavigate('dashboard');
  }, [handleNavigate]);

  const activeZaojuEntries = useMemo(
    () => zaojuEntries.filter((e) => !e.deletedAt),
    [zaojuEntries]
  );

  if (startupError) {
    return (
      <div className="app-shell flex items-center justify-center bg-[var(--bg)] text-[var(--ink)] p-4">
        <div
          role="alert"
          className="max-w-md w-full rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-6 sm:p-7 space-y-5 editorial-sheet"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="w-5 h-5 text-[var(--danger-text)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold text-[var(--ink)]">Studio startup failed</h1>
              <p className="text-sm text-[var(--ink-secondary-text)] leading-[var(--leading-body)]">
                Could not initialize local IndexedDB study storage. Make sure storage is enabled
                and sufficient disk space is available.
              </p>
            </div>
          </div>
          <p className="text-xs font-mono text-[var(--danger-text)] bg-[var(--surface-muted)]/60 border border-[var(--divider)] rounded-[12px] p-3 break-words">
            {startupError}
          </p>
          <button
            type="button"
            onClick={() => void initStudio()}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[12px] bg-[var(--accent-fill)] hover:bg-[var(--accent-hover)] text-[var(--ink-on-fill)] text-sm font-semibold cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            Retry initialization
          </button>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="app-shell flex items-center justify-center bg-[var(--bg)] text-[var(--ink-muted)] text-sm">
        Initializing Zhongwen Book 5 Studio...
      </div>
    );
  }

  return (
    <Layout
      activeTab={activeTab}
      onNavigate={handleNavigate}
      onSelectTab={handleSelectTab}
      dueCount={queueInfo.queue.length}
      settings={settings}
      onUpdateSettings={handleUpdateSettings}
      onBackupRestored={refreshData}
      storagePersisted={storagePersisted}
      cloudEmail={cloudEmail}
      cloudLastSynced={syncState.lastSyncedAt}
      cloudSyncing={syncState.status === 'syncing'}
      cloudError={syncState.lastError}
      syncStatus={syncState.status}
      quarantinedCount={quarantinedIds.length}
      onCloudSyncNow={handleCloudSyncNow}
      onCloudSignOut={handleCloudSignOut}
      hideMobileNav={studyFocusMode}
      immersiveMode={studyFocusMode}
    >
      <AppErrorBoundary resetKey={`${activeTab}:${lessonId}:${quizId ?? ''}`} onReturnHome={handleReturnHome}>
        <Suspense fallback={<PageLoadingFallback />}>
          {activeTab === 'dashboard' && (
            <Dashboard
              records={records}
              prereqs={prereqs}
              logs={logs}
              quizAttempts={quizAttempts}
              queueInfo={queueInfo}
              settings={settings}
              onNavigate={handleNavigate}
              onEnrollLesson={handleEnrollLesson}
              onEnrollUnit={handleEnrollUnit}
              onRefreshData={refreshData}
              onOpenInHanziLab={handleOpenInHanziLab}
              onOpenQuiz={handleOpenLessonQuiz}
              storagePersisted={storagePersisted}
              cloudEmail={cloudEmail}
              cloudLastSynced={syncState.lastSyncedAt}
              cloudSyncing={syncState.status === 'syncing'}
              cloudError={syncState.lastError}
              syncStatus={syncState.status}
            />
          )}

          {activeTab === 'reader' && (
            <ReaderPage
              initialLessonId={lessonId}
              records={records}
              prereqs={prereqs}
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              onRefreshData={refreshData}
              onLessonChange={handleReaderLessonChange}
              onOpenInHanziLab={handleOpenInHanziLab}
              onOpenQuiz={handleOpenLessonQuiz}
              onOpenDiagnostic={handleOpenDiagnosticForLesson}
            />
          )}

          {activeTab === 'hanzi' && (
            <HanziLabPage
              initialLessonId={lessonId}
              initialChar={hanziChar}
              initialMode={hanziMode}
              initialContrastSubTab={hanziContrastSubTab}
              records={records}
              prereqs={prereqs}
              settings={settings}
              zaojuEntries={zaojuEntries.filter((e) => !e.deletedAt)}
              onRefreshData={refreshData}
              onFocusModeChange={setStudyFocusMode}
              onStateChange={handleHanziStateChange}
            />
          )}

          {activeTab === 'quiz' && (
            <QuizPage
              initialQuizId={quizId}
              initialBook={quizBook}
              settings={settings}
              onRefreshData={refreshData}
              onQuizChange={handleQuizChange}
              onBookChange={handleQuizBookChange}
              onOpenReader={handleOpenReader}
              onOpenReview={handleOpenReview}
              onFocusModeChange={setStudyFocusMode}
            />
          )}

          {activeTab === 'review' && (
            <ReviewPage
              queueInfo={queueInfo}
              records={records}
              zaojuEntries={activeZaojuEntries}
              settings={settings}
              onRefreshData={refreshData}
              onEnrollLesson={handleEnrollLesson}
              onEnrollUnit={handleEnrollUnit}
              onUpdateSettings={handleUpdateSettings}
              onFocusModeChange={setStudyFocusMode}
            />
          )}

          {activeTab === 'workshop' && (
            <WorkshopPage
              initialLessonId={lessonId}
              initialSubTab={workshopTab}
              initialReviewId={reviewId}
              records={records}
              settings={settings}
              zaojuEntries={zaojuEntries}
              onRefreshData={refreshData}
              onStateChange={handleWorkshopStateChange}
              onOpenQuiz={handleOpenReviewQuiz}
            />
          )}

          {activeTab === 'diagnostic' && (
            <DiagnosticPage
              prereqs={prereqs}
              settings={settings}
              onRefreshData={refreshData}
              initialLessonFilter={diagnosticLessonFilter}
              returnToLessonId={diagnosticReturnLessonId}
              onReturnToLesson={handleOpenReader}
              onOpenQuiz={handleOpenReviewQuiz}
              onOpenQuizBook={handleOpenQuizBook}
            />
          )}
        </Suspense>
      </AppErrorBoundary>
      <PwaUpdateBanner hasBottomPill={activeTab === 'reader'} />

      {/* Explicit guest-data adoption / account switch guard.
          Generic dismissal never mutates or erases local data. */}
      <ConfirmAction
        open={Boolean(accountAdoptPrompt)}
        dismissible={false}
        title={
          accountAdoptPrompt?.previousOwner
            ? 'Different account detected on this device'
            : 'Merge guest study progress into your account?'
        }
        description={
          accountAdoptPrompt?.previousOwner
            ? `This browser holds local progress from a previous session. Choose whether to merge it into ${accountAdoptPrompt.email}, replace local data with ${accountAdoptPrompt.email}'s cloud progress, or sign out and keep local data unchanged.`
            : `You have local guest progress on this device. Choose whether to merge it into ${accountAdoptPrompt?.email ?? 'your account'}, replace it with your cloud progress, or sign out to stay local.`
        }
        confirmLabel="Merge local progress"
        alternateLabel="Discard local & load cloud"
        alternateTone="secondary"
        dismissLabel="Sign out & keep local"
        tone="primary"
        busy={adoptingAccount}
        onConfirm={() => void handleConfirmMergeLocalToAccount()}
        onAlternateAction={() => setDiscardLocalConfirmOpen(true)}
        onDismiss={handleCloudSignOut}
        details={
          accountAdoptPrompt ? (
            <div className="space-y-1 font-mono tabular-nums text-[var(--ink)]">
              <div>Reviewed FSRS cards: {accountAdoptPrompt.reviewedRecords}</div>
              <div>Saved 造句 entries: {accountAdoptPrompt.zaojuEntries}</div>
              <div>Quiz attempts: {accountAdoptPrompt.quizAttempts}</div>
            </div>
          ) : null
        }
      />

      {/* Secondary destructive confirmation required before discarding local progress */}
      <ConfirmAction
        open={Boolean(accountAdoptPrompt) && discardLocalConfirmOpen}
        title="Discard local progress and load cloud?"
        description={`This permanently clears the local study records on this device and replaces them with cloud progress for ${accountAdoptPrompt?.email ?? 'your account'}. This cannot be undone from this dialog.`}
        confirmLabel="Discard local & load cloud"
        cancelLabel="Go back"
        tone="danger"
        busy={adoptingAccount}
        onConfirm={() => void handleStartFreshFromCloud()}
        onDismiss={() => setDiscardLocalConfirmOpen(false)}
      />
    </Layout>
  );
}

export default App;
