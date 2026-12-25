import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Layout, type NavTab } from './components/Layout.tsx';
import { PwaUpdateBanner } from './components/PwaUpdateBanner.tsx';
import {
  db,
  DEFAULT_SETTINGS,
  enrollLessonIntoFsrs,
  enrollUnitIntoFsrs,
  ensureSeeded,
  loadSettings,
  requestPersistentStorage,
  saveSettings,
  type AppSettings,
  type PrereqStatusRecord,
  type ZaojuEntry,
} from './lib/db.ts';
import { buildDailyQueue, type ReviewLogEntry, type StudyRecord } from './lib/fsrs.ts';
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
    <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-8 text-center text-sm text-[var(--ink-muted)]">
      Loading studio module...
    </div>
  );
}

export function App() {
  const initialRoute = useMemo<AppRouteState>(() => {
    if (typeof window === 'undefined') {
      return { tab: 'dashboard', bookId: DEFAULT_BOOK_ID };
    }
    return parseAppRoute(window.location.pathname, window.location.search);
  }, []);

  const [ready, setReady] = useState(false);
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
  const [studyFocusMode, setStudyFocusMode] = useState(false);

  const [records, setRecords] = useState<StudyRecord[]>([]);
  const [prereqs, setPrereqs] = useState<PrereqStatusRecord[]>([]);
  const [logs, setLogs] = useState<ReviewLogEntry[]>([]);
  const [zaojuEntries, setZaojuEntries] = useState<ZaojuEntry[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const [storagePersisted, setStoragePersisted] = useState(false);
  const [cloudUserId, setCloudUserId] = useState<string | null>(null);
  const [cloudEmail, setCloudEmail] = useState<string | null>(null);
  const [cloudLastSynced, setCloudLastSynced] = useState<string | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingScrollTimerRef = useRef<number | null>(null);
  const hasAppliedThemeRef = useRef(false);
  const themeTimerRef = useRef<number | null>(null);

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
    const [recRows, preRows, logRows, zRows, cfg] = await Promise.all([
      db.studyRecords.toArray(),
      db.prereqStatus.toArray(),
      db.reviewLogs.toArray(),
      db.zaojuEntries.orderBy('id').reverse().toArray(),
      loadSettings(),
    ]);
    setRecords(recRows);
    setPrereqs(preRows);
    setLogs(logRows);
    setZaojuEntries(zRows);
    setSettings(cfg);
  }, []);

  const runCloudSync = useCallback(
    async (userId: string) => {
      setCloudSyncing(true);
      setCloudError(null);
      try {
        const res = await syncWithSupabase(userId);
        setCloudLastSynced(res.syncedAt);
        await readDataFromDb();
      } catch (err) {
        setCloudError(err instanceof Error ? err.message : 'Cloud sync failed.');
      } finally {
        setCloudSyncing(false);
      }
    },
    [readDataFromDb]
  );

  const refreshData = useCallback(async () => {
    await readDataFromDb();
    if (cloudUserId && (typeof navigator === 'undefined' || navigator.onLine)) {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        void runCloudSync(cloudUserId);
      }, 8000);
    }
  }, [readDataFromDb, cloudUserId, runCloudSync]);

  useEffect(() => {
    (async () => {
      await ensureSeeded();
      await readDataFromDb();
      const persisted = await requestPersistentStorage();
      setStoragePersisted(persisted);
      setReady(true);
    })();
  }, [readDataFromDb]);

  // Listen for Supabase session & browser online recovery
  useEffect(() => {
    let active = true;
    void getSupabaseSession().then((sess) => {
      if (!active || !sess) return;
      setCloudUserId(sess.user.id);
      setCloudEmail(sess.user.email ?? sess.user.id);
      void runCloudSync(sess.user.id);
    });
    const unsubscribe = onSupabaseAuthChange((sess) => {
      if (!active) return;
      if (sess) {
        setCloudUserId(sess.user.id);
        setCloudEmail(sess.user.email ?? sess.user.id);
        void runCloudSync(sess.user.id);
      } else {
        setCloudUserId(null);
        setCloudEmail(null);
      }
    });
    return () => {
      active = false;
      unsubscribe();
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [runCloudSync]);

  useEffect(() => {
    if (!cloudUserId) return;
    const onOnline = () => {
      void runCloudSync(cloudUserId);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [cloudUserId, runCloudSync]);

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

  const queueInfo = useMemo(
    () =>
      buildDailyQueue(records, {
        newPerDay: settings.newPerDay,
        maxReviewsPerDay: settings.maxReviewsPerDay,
        desiredRetention: settings.desiredRetention,
      }),
    [records, settings.newPerDay, settings.maxReviewsPerDay, settings.desiredRetention]
  );

  const handleUpdateSettings = async (partial: Partial<AppSettings>) => {
    const updated = await saveSettings(partial);
    setSettings(updated);
  };

  const handleEnrollLesson = async (id: string) => {
    await enrollLessonIntoFsrs(id);
    await refreshData();
  };

  const handleEnrollUnit = async (unitNumber: number) => {
    await enrollUnitIntoFsrs(unitNumber);
    await refreshData();
  };

  const handleNavigate = (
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
    const nextLessonId = opts?.lessonId ?? lessonId;
    const nextChar =
      opts?.char !== undefined ? opts.char : opts?.lessonId ? undefined : hanziChar;
    const nextHanziMode =
      opts?.hanziMode ?? (tab === 'hanzi' && opts?.lessonId ? 'lesson' : hanziMode);
    const nextContrastSub = opts?.hanziContrastSubTab ?? hanziContrastSubTab;
    const nextWorkshopTab = opts?.workshopTab ?? workshopTab;
    const nextReviewId = opts?.reviewId ?? reviewId;
    const nextQuizId = opts?.quizId !== undefined ? opts.quizId : tab === 'quiz' ? undefined : quizId;
    const nextQuizBook = opts?.quizBook ?? (tab === 'quiz' && !opts?.quizId ? 5 : quizBook);

    if (opts?.lessonId) setLessonId(nextLessonId);
    setHanziChar(nextChar);
    setHanziMode(nextHanziMode);
    setHanziContrastSubTab(nextContrastSub);
    setWorkshopTab(nextWorkshopTab);
    setReviewId(nextReviewId);
    setQuizId(tab === 'quiz' ? nextQuizId : undefined);
    if (tab === 'quiz') setQuizBook(nextQuizBook);
    if (tab === 'diagnostic') setDiagnosticLessonFilter(opts?.diagnosticLessonId);
    setActiveTab(tab);
    setStudyFocusMode(false);

    pushRouteUrl({
      tab,
      bookId,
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
    }
  };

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
      onSelectTab={(t) => {
        if (t === 'quiz') {
          handleNavigate('quiz');
        } else {
          handleNavigate(t);
        }
      }}
      dueCount={queueInfo.queue.length}
      settings={settings}
      onUpdateSettings={handleUpdateSettings}
      onBackupRestored={refreshData}
      storagePersisted={storagePersisted}
      cloudEmail={cloudEmail}
      cloudLastSynced={cloudLastSynced}
      cloudSyncing={cloudSyncing}
      cloudError={cloudError}
      onCloudSyncNow={() => {
        if (cloudUserId) void runCloudSync(cloudUserId);
      }}
      onCloudSignOut={() => {
        void signOutSupabase();
      }}
      hideMobileNav={studyFocusMode}
      immersiveMode={studyFocusMode}
    >
      <Suspense fallback={<PageLoadingFallback />}>
        {activeTab === 'dashboard' && (
          <Dashboard
            records={records}
            prereqs={prereqs}
            logs={logs}
            queueInfo={queueInfo}
            settings={settings}
            onNavigate={handleNavigate}
            onEnrollLesson={handleEnrollLesson}
            onEnrollUnit={handleEnrollUnit}
            storagePersisted={storagePersisted}
            cloudEmail={cloudEmail}
            cloudLastSynced={cloudLastSynced}
            cloudSyncing={cloudSyncing}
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
            onLessonChange={(id) => {
              setLessonId(id);
              pushRouteUrl({ tab: 'reader', bookId, lessonId: id });
            }}
            onOpenInHanziLab={(ch, lId) => {
              handleNavigate('hanzi', { lessonId: lId, char: ch, hanziMode: 'lesson' });
            }}
            onOpenQuiz={(lId) => handleNavigate('quiz', { quizId: lId, lessonId: lId })}
            onOpenDiagnostic={(lId) =>
              handleNavigate('diagnostic', { diagnosticLessonId: lId })
            }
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
            onStateChange={(next) => {
              const nextLesson = next.lessonId ?? lessonId;
              const nextCharVal = next.char !== undefined ? next.char : hanziChar;
              const nextModeVal = next.mode ?? hanziMode;
              const nextSubVal = next.contrastSubTab ?? hanziContrastSubTab;
              if (next.lessonId) setLessonId(nextLesson);
              if (next.char !== undefined) setHanziChar(nextCharVal);
              if (next.mode) setHanziMode(nextModeVal);
              if (next.contrastSubTab) setHanziContrastSubTab(nextSubVal);
              pushRouteUrl({
                tab: 'hanzi',
                bookId,
                lessonId: nextLesson,
                char: nextCharVal,
                hanziMode: nextModeVal,
                hanziContrastSubTab: nextSubVal,
              });
            }}
          />
        )}

        {activeTab === 'quiz' && (
          <QuizPage
            initialQuizId={quizId}
            initialBook={quizBook}
            settings={settings}
            onRefreshData={refreshData}
            onQuizChange={(id) => {
              setQuizId(id);
              pushRouteUrl({
                tab: 'quiz',
                bookId,
                quizId: id,
                quizBook: id ? undefined : quizBook,
              });
            }}
            onBookChange={(b) => {
              setQuizBook(b);
              pushRouteUrl({ tab: 'quiz', bookId, quizBook: b });
            }}
            onOpenReader={(lId) => handleNavigate('reader', { lessonId: lId })}
            onOpenReview={(revId) =>
              handleNavigate('workshop', { workshopTab: 'reviews', reviewId: revId })
            }
            onFocusModeChange={setStudyFocusMode}
          />
        )}

        {activeTab === 'review' && (
          <ReviewPage
            queueInfo={queueInfo}
            records={records}
            zaojuEntries={zaojuEntries.filter((e) => !e.deletedAt)}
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
            settings={settings}
            zaojuEntries={zaojuEntries}
            onRefreshData={refreshData}
            onStateChange={(next) => {
              const nextSub = next.subTab ?? workshopTab;
              const nextL = next.lessonId ?? lessonId;
              const nextRev = next.reviewId ?? reviewId;
              if (next.subTab) setWorkshopTab(nextSub);
              if (next.lessonId) setLessonId(nextL);
              if (next.reviewId) setReviewId(nextRev);
              pushRouteUrl({
                tab: 'workshop',
                bookId,
                lessonId: nextL,
                workshopTab: nextSub,
                reviewId: nextRev,
              });
            }}
            onOpenQuiz={(revId) => handleNavigate('quiz', { quizId: revId })}
          />
        )}

        {activeTab === 'diagnostic' && (
          <DiagnosticPage
            prereqs={prereqs}
            settings={settings}
            onRefreshData={refreshData}
            initialLessonFilter={diagnosticLessonFilter}
            onOpenQuiz={(qId) => handleNavigate('quiz', { quizId: qId })}
            onOpenQuizBook={(b) => handleNavigate('quiz', { quizBook: b })}
          />
        )}
      </Suspense>
      <PwaUpdateBanner hasBottomPill={activeTab === 'reader'} />
    </Layout>
  );
}

export default App;
