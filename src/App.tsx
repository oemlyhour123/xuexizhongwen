import { AlertTriangle, ArrowRight, BookOpen, PenTool, RotateCcw } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
import { ConfirmAction } from './components/ConfirmAction.tsx';
import { Layout, type NavTab } from './components/Layout.tsx';
import { PwaUpdateBanner } from './components/PwaUpdateBanner.tsx';
import { Button, InlineNotice } from './components/ui/index.ts';
import {
  getBookIdFromNumber,
  getBookNumberFromId,
  getBookVolumeMeta,
  isValidBookId,
} from './data/bookCatalog.ts';
import { LEXEME_MAP } from './data/curriculum.ts';
import {
  getBookPreferenceOwnerScope,
  readBookPreference,
  resolveBootBookContext,
  updateActiveBookPreference,
} from './lib/activeBook.ts';
import {
  consumeAuthReturnPath,
  formatFriendlyAuthError,
  parseAuthCallbackLocation,
  validateSafeReturnPath,
  type AccountProfile,
} from './lib/accountProfile.ts';
import { stopAllAudio } from './lib/audio.ts';
import {
  db,
  DEFAULT_SETTINGS,
  enrollLessonIntoFsrs,
  ensureSeeded,
  getLocalAccountOwner,
  getLearnerDataRevision,
  getLocalLearnerSummary,
  loadSettings,
  replaceLocalAccountSnapshotFromCloud,
  requestPersistentStorage,
  saveSettings,
  setLocalAccountOwner,
  type AppSettings,
  type LastStudyLocation,
  type PrereqStatusRecord,
  type ZaojuEntry,
} from './lib/db.ts';
import type { AccountBusyAction } from './components/account/index.ts';
import { computeStudyDataSummary } from './lib/studyDataSummary.ts';
import { buildDailyQueue, type ReviewLogEntry, type StudyRecord } from './lib/fsrs.ts';
import type { CharacterTileEntry } from './lib/lessonVocabulary.ts';
import type { LessonStudioMode } from './components/LessonStudio.tsx';
import type { QuizAttemptRecord } from './lib/quizEngine.ts';
import {
  buildGlobalReviewSummary,
  enrollBookUnitWith,
  type EnrollmentOutcome,
} from './lib/reviewSummary.ts';
import {
  buildAppPath,
  DEFAULT_BOOK_ID,
  resolveCanonicalRoute,
  type AppRouteState,
  type LessonRouteMode,
} from './lib/router.ts';
import { extractHanziChars } from './lib/strokeGrading.ts';
import {
  getBookUnitSummaries,
  getCanonicalLessonId,
  getLessonStudyContext,
  isFoundationBook,
  parseCanonicalLessonId,
  resolveQuizBook,
  type StudyUnitNumber,
} from './lib/studyContext.ts';
import {
  getAuthCallbackErrorOrSession,
  getSupabaseAccountProfile,
  getSupabaseSession,
  isSupabaseConfigured,
  linkGoogleAccount,
  onSupabaseAuthChange,
  pullCloudSnapshotForUser,
  signInWithGoogle,
  signInWithMagicLink,
  signOutSupabase,
  syncWithSupabase,
  unlinkGoogleAccount,
} from './lib/supabaseSync.ts';
import {
  createSyncCoordinator,
  type SyncCoordinator,
  type SyncCoordinatorState,
} from './lib/syncCoordinator.ts';
import type { BookId, UnitReviewData } from './types/curriculum.ts';

const BookSelectionPage = lazy(() =>
  import('./pages/BookSelectionPage.tsx').then((m) => ({ default: m.BookSelectionPage }))
);
const FoundationLessonPage = lazy(() =>
  import('./pages/FoundationLessonPage.tsx').then((m) => ({ default: m.FoundationLessonPage }))
);
const Dashboard = lazy(() => import('./pages/Dashboard.tsx').then((m) => ({ default: m.Dashboard })));
const ReaderPage = lazy(() => import('./pages/ReaderPage.tsx').then((m) => ({ default: m.ReaderPage })));
const HanziLabPage = lazy(() => import('./pages/HanziLabPage.tsx').then((m) => ({ default: m.HanziLabPage })));
const QuizPage = lazy(() => import('./pages/QuizPage.tsx').then((m) => ({ default: m.QuizPage })));
const ReviewPage = lazy(() => import('./pages/ReviewPage.tsx').then((m) => ({ default: m.ReviewPage })));
const PracticePage = lazy(() => import('./pages/PracticePage.tsx').then((m) => ({ default: m.PracticePage })));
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
const isWritableLexeme = (id: string) =>
  extractHanziChars(LEXEME_MAP.get(id)?.word ?? '').length > 0;

export function App() {
  const initialLocation = useMemo(() => {
    if (typeof window === 'undefined') {
      return { pathname: '/', search: '', hash: '' };
    }
    return {
      pathname: window.location.pathname,
      search: window.location.search,
      hash: window.location.hash,
    };
  }, []);

  const initialCallbackInfo = useMemo(
    () =>
      parseAuthCallbackLocation(
        initialLocation.pathname,
        initialLocation.search,
        initialLocation.hash
      ),
    [initialLocation]
  );

  const initialResolution = useMemo(
    () => resolveCanonicalRoute(initialLocation.pathname, initialLocation.search),
    [initialLocation]
  );
  const isInitialAuthCallback =
    Boolean(initialResolution.isAuthCallback) ||
    initialCallbackInfo.isCallbackPath ||
    initialCallbackInfo.status !== 'none';
  const initialRoute = initialResolution.route;
  const initialBookId: BookId = isValidBookId(initialRoute.bookId)
    ? initialRoute.bookId
    : DEFAULT_BOOK_ID;

  const [ready, setReady] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [quarantinedIds, setQuarantinedIds] = useState<string[]>([]);
  const [activeBookId, setActiveBookId] = useState<BookId>(initialBookId);
  const [activeTab, setActiveTab] = useState<NavTab>(initialRoute.tab);
  const [chooserMeta, setChooserMeta] = useState<{
    suggestedBook?: BookId;
    reason: 'clean' | 'ambiguous' | 'switch';
  }>({ reason: initialRoute.tab === 'books' ? 'switch' : 'clean' });
  const [invalidRouteNotice, setInvalidRouteNotice] = useState(
    Boolean(initialRoute.invalidBookRequested)
  );
  const [lessonId, setLessonId] = useState<string>(() => {
    const parsed = parseCanonicalLessonId(initialRoute.lessonId || 'lesson-1', initialBookId);
    return parsed.canonicalLessonId;
  });
  const [lessonMode, setLessonMode] = useState<LessonRouteMode | undefined>(
    initialRoute.lessonMode
  );
  const [practiceSkill, setPracticeSkill] = useState<AppRouteState['practiceSkill']>(initialRoute.practiceSkill);
  const [quizId, setQuizId] = useState<string | undefined>(initialRoute.quizId);
  const [quizBook, setQuizBook] = useState<1 | 2 | 3 | 4 | 5>(
    initialRoute.quizBook ?? getBookNumberFromId(initialBookId)
  );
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
    initialRoute.tab === 'diagnostic' && initialRoute.lessonId
      ? parseCanonicalLessonId(initialRoute.lessonId, initialBookId).canonicalLessonId
      : undefined
  );
  const [diagnosticReturnLessonId, setDiagnosticReturnLessonId] = useState<string | undefined>(
    initialRoute.tab === 'diagnostic' && initialRoute.lessonId
      ? parseCanonicalLessonId(initialRoute.lessonId, initialBookId).canonicalLessonId
      : undefined
  );
  const [studyFocusMode, setStudyFocusMode] = useState(false);

  const [records, setRecords] = useState<StudyRecord[]>([]);
  const [learnerData, setLearnerData] = useState({ revision: 'initial', localOwner: null as string | null });
  const [prereqs, setPrereqs] = useState<PrereqStatusRecord[]>([]);
  const [logs, setLogs] = useState<ReviewLogEntry[]>([]);
  const [zaojuEntries, setZaojuEntries] = useState<ZaojuEntry[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttemptRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());

  const [storagePersisted, setStoragePersisted] = useState(false);
  const [cloudEmail, setCloudEmail] = useState<string | null>(null);
  const [accountProfile, setAccountProfile] = useState<AccountProfile | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountBusyAction, setAccountBusyAction] = useState<AccountBusyAction | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [accountNotice, setAccountNotice] = useState<string | null>(null);
  const [magicLinkSentTo, setMagicLinkSentTo] = useState<string | null>(null);
  const [openAccountRequestKey, setOpenAccountRequestKey] = useState(0);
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
    nonSeedStudyRecords: number;
    prereqStatus: number;
    reviewLogs: number;
    zaojuEntries: number;
    totalZaojuEntries: number;
    quizAttempts: number;
    itemFlags: number;
  } | null>(null);
  const [adoptingAccount, setAdoptingAccount] = useState(false);
  const [accountAdoptError, setAccountAdoptError] = useState<string | null>(null);
  const [discardLocalConfirmOpen, setDiscardLocalConfirmOpen] = useState(false);

  const pendingScrollTimerRef = useRef<number | null>(null);
  const hasAppliedThemeRef = useRef(false);
  const themeTimerRef = useRef<number | null>(null);
  const coordinatorRef = useRef<SyncCoordinator | null>(null);
  const bootResolvedRef = useRef(false);
  const prevSettledOwnerRef = useRef<string | null>(null);
  const userNavigatedRef = useRef(false);
  const chooserReturnScopeRef = useRef<string | null>(null);
  const chooserOpenedFromPractice = useRef(false);
  const authActivationGenRef = useRef(0);
  const readGenerationRef = useRef(0);
  const latestActivationPromiseRef = useRef<Promise<void> | null>(null);
  const activeCloudUserIdRef = useRef<string | null>(null);
  const pendingReturnPathRef = useRef<string | null>(null);
  const accountAdoptPromptRef = useRef(accountAdoptPrompt);
  accountAdoptPromptRef.current = accountAdoptPrompt;
  const accountAdoptOpenRef = useRef(false);
  accountAdoptOpenRef.current = Boolean(accountAdoptPrompt);
  const hadAccountAdoptPromptRef = useRef(false);
  if (accountAdoptPrompt) hadAccountAdoptPromptRef.current = true;

  const ownerScope = getBookPreferenceOwnerScope(accountAdoptPrompt ? null : syncState.userId);
  const readerOwnerScopeKey = getBookPreferenceOwnerScope(learnerData.localOwner);
  const ownerScopeRef = useRef(ownerScope);
  ownerScopeRef.current = ownerScope;

  // Latest route state ref so stabilized callbacks never recreate on state transitions (F-01)
  const routeRef = useRef({
    bookId: activeBookId,
    tab: activeTab,
    lessonId,
    lessonMode,
    quizId,
    quizBook,
    hanziChar,
    hanziMode,
    hanziContrastSubTab,
    workshopTab,
    reviewId,
  });
  routeRef.current = {
    bookId: activeBookId,
    tab: activeTab,
    lessonId,
    lessonMode,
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

  const recordStudyLocation = useCallback((loc: LastStudyLocation) => {
    const scope = ownerScopeRef.current;
    void saveSettings({ lastStudyLocation: loc })
      .then((updated) => {
        if (ownerScopeRef.current !== scope) return;
        setSettings(updated);
        coordinatorRef.current?.markDirty(true);
      })
      .catch(() => {});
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
    const readGen = ++readGenerationRef.current;
    const ownerAtStart = activeCloudUserIdRef.current;
    // One consistent read transaction so records, logs, zaoju, quiz attempts and
    // settings are always from the same committed snapshot (never a torn refresh).
    const snapshot = await db.transaction(
      'r',
      [
        db.studyRecords,
        db.prereqStatus,
        db.reviewLogs,
        db.zaojuEntries,
        db.quizAttempts,
        db.settings,
      ],
      async () => {
        const [recRows, preRows, logRows, zRows, qaRows, cfg, revision, localOwner] = await Promise.all([
          db.studyRecords.toArray(),
          db.prereqStatus.toArray(),
          db.reviewLogs.toArray(),
          db.zaojuEntries.orderBy('id').reverse().toArray(),
          db.quizAttempts.toArray(),
          loadSettings(),
          getLearnerDataRevision(),
          getLocalAccountOwner(),
        ]);
        return { recRows, preRows, logRows, zRows, qaRows, cfg, revision, localOwner };
      }
    );
    // Drop stale reads: a newer refresh started, or the active account changed mid-read.
    if (readGenerationRef.current !== readGen) return;
    if (activeCloudUserIdRef.current !== ownerAtStart) return;
    const { recRows, preRows, logRows, zRows, qaRows, cfg, revision, localOwner } = snapshot;
    setLearnerData({ revision, localOwner });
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
        syncWithSupabase(userId, {
          isCurrentSession,
          onLocalMerged: async () => {
            await readDataFromDb();
          },
        }),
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
      if (!db.isOpen()) {
        db.close();
        await db.open();
      }
      const migration = await ensureSeeded();
      setQuarantinedIds(migration.quarantinedIds);
      await readDataFromDb();
      const persisted = await requestPersistentStorage();
      setStoragePersisted(persisted);
      setReady(true);
    } catch (err) {
      db.close();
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

  // Helper to activate a Supabase session cleanly with monotonic generation & adoption guard
  const activateCloudSession = useCallback(
    async (userId: string, email: string, preloadedProfile?: AccountProfile | null) => {
      const currentPromise = (async () => {
        const myGen = ++authActivationGenRef.current;

        // Immediately suspend any in-flight/debounced sync when switching accounts before any await
        if (activeCloudUserIdRef.current !== userId) {
          activeCloudUserIdRef.current = null;
          coordinatorRef.current?.setSession(null);
        }

        const owner = await getLocalAccountOwner();
        if (authActivationGenRef.current !== myGen) return;

        const refreshProfile = async () => {
          const resolvedProfile =
            preloadedProfile !== undefined
              ? preloadedProfile
              : await getSupabaseAccountProfile().catch(() => null);
          if (authActivationGenRef.current !== myGen) return;
          if (resolvedProfile) {
            setAccountProfile(resolvedProfile);
          }
        };

        if (owner === userId) {
          activeCloudUserIdRef.current = userId;
          setCloudEmail(email);
          setDiscardLocalConfirmOpen(false);
          setAccountAdoptPrompt(null);
          setAccountAdoptError(null);
          setMagicLinkSentTo(null);
          coordinatorRef.current?.setSession(userId);
          void coordinatorRef.current?.syncNow();
          await refreshProfile();
          return;
        }

        const summary = await getLocalLearnerSummary();
        if (authActivationGenRef.current !== myGen) return;

        if (summary.hasTransferableData) {
          activeCloudUserIdRef.current = null;
          coordinatorRef.current?.setSession(null);
          setCloudEmail(email);
          setAccountAdoptError(null);
          setMagicLinkSentTo(null);
          setAccountAdoptPrompt({
            userId,
            email,
            previousOwner: owner,
            reviewedRecords: summary.reviewedRecords,
            nonSeedStudyRecords: summary.nonSeedStudyRecords,
            prereqStatus: summary.prereqStatus,
            reviewLogs: summary.reviewLogs,
            zaojuEntries: summary.zaojuEntries,
            totalZaojuEntries: summary.totalZaojuEntries,
            quizAttempts: summary.quizAttempts,
            itemFlags: summary.itemFlags,
          });
          await refreshProfile();
          return;
        }

        await setLocalAccountOwner(userId);
        if (authActivationGenRef.current !== myGen) return;
        activeCloudUserIdRef.current = userId;
        setCloudEmail(email);
        setDiscardLocalConfirmOpen(false);
        setAccountAdoptPrompt(null);
        setAccountAdoptError(null);
        setMagicLinkSentTo(null);
        coordinatorRef.current?.setSession(userId);
        void coordinatorRef.current?.syncNow();
        await refreshProfile();
      })();

      latestActivationPromiseRef.current = currentPromise;
      try {
        await currentPromise;
      } finally {
        if (latestActivationPromiseRef.current === currentPromise) {
          latestActivationPromiseRef.current = null;
        }
      }
    },
    []
  );

  const handleConfirmMergeLocalToAccount = useCallback(async () => {
    if (!accountAdoptPrompt || adoptingAccount) return;
    setAdoptingAccount(true);
    setAccountAdoptError(null);
    const myGen = authActivationGenRef.current;
    const targetUid = accountAdoptPrompt.userId;
    try {
      await setLocalAccountOwner(targetUid);
      if (authActivationGenRef.current !== myGen) return;
      activeCloudUserIdRef.current = targetUid;
      setDiscardLocalConfirmOpen(false);
      setAccountAdoptPrompt(null);
      coordinatorRef.current?.setSession(targetUid);
      void coordinatorRef.current?.syncNow();
    } catch (err) {
      if (authActivationGenRef.current !== myGen) return;
      setAccountAdoptError(
        err instanceof Error && err.message.trim()
          ? `Could not merge local progress. Your local study data is safe. (${err.message})`
          : 'Could not merge local progress. Your local study data is safe. Please try again.'
      );
    } finally {
      setAdoptingAccount(false);
    }
  }, [accountAdoptPrompt, adoptingAccount]);

  const persistBookPref = useCallback((nextBook: BookId, nextLessonNumber?: number) => {
    if (accountAdoptOpenRef.current) return;
    updateActiveBookPreference(ownerScopeRef.current, nextBook, nextLessonNumber);
  }, []);

  const handleStartFreshFromCloud = useCallback(async () => {
    if (!accountAdoptPrompt || adoptingAccount) return;
    setAdoptingAccount(true);
    setAccountAdoptError(null);
    const myGen = authActivationGenRef.current;
    const targetUid = accountAdoptPrompt.userId;
    const isCurrentSession = () =>
      authActivationGenRef.current === myGen &&
      accountAdoptPromptRef.current?.userId === targetUid;
    try {
      // Pull and validate remote cloud data FIRST before touching local IndexedDB
      const remoteSnapshot = await pullCloudSnapshotForUser(targetUid, {
        isCurrentSession,
      });
      if (!isCurrentSession()) return;
      await replaceLocalAccountSnapshotFromCloud(targetUid, remoteSnapshot, {
        isCurrentSession,
      });
      if (!isCurrentSession()) return;
      await readDataFromDb();
      if (!isCurrentSession()) return;
      activeCloudUserIdRef.current = targetUid;
      setAccountAdoptError(null);
      setDiscardLocalConfirmOpen(false);
      setAccountAdoptPrompt(null);
      coordinatorRef.current?.setSession(targetUid);
      void coordinatorRef.current?.syncNow();
    } catch (err) {
      if (!isCurrentSession()) return;
      setAccountAdoptError(
        err instanceof Error && err.message.trim()
          ? `Could not load cloud progress. Your local study data is untouched. (${err.message})`
          : 'Could not load cloud progress. Your local study data is untouched. Please retry, merge local progress, or sign out.'
      );
    } finally {
      setAdoptingAccount(false);
    }
  }, [accountAdoptPrompt, adoptingAccount, readDataFromDb]);

  // Listen for Supabase session, handle PKCE callback once, and watch online/offline transitions
  useEffect(() => {
    let active = true;
    const initAuthPromise = isInitialAuthCallback
      ? getAuthCallbackErrorOrSession()
          .then(async (cb) => {
            if (!active) return;
            if (cb.cleanUrl && typeof window !== 'undefined') {
              const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
              if (currentUrl !== cb.cleanUrl) {
                window.history.replaceState(null, '', cb.cleanUrl);
              }
            }
            if (cb.error) {
              setAccountError(cb.error);
              setOpenAccountRequestKey((k) => k + 1);
            }
            if (cb.session) {
              const cbOwnerScope = getBookPreferenceOwnerScope(cb.session.user.id);
              const rawReturnPath = consumeAuthReturnPath(cbOwnerScope);
              const safeReturnPath = validateSafeReturnPath(rawReturnPath);
              if (safeReturnPath) {
                pendingReturnPathRef.current = safeReturnPath;
              }
              await activateCloudSession(
                cb.session.user.id,
                cb.session.user.email ?? cb.session.user.id,
                cb.profile
              );
            } else {
              consumeAuthReturnPath();
            }
          })
          .catch((err) => {
            if (!active) return;
            consumeAuthReturnPath();
            setAccountError(formatFriendlyAuthError(err, 'sign-in'));
            setOpenAccountRequestKey((k) => k + 1);
          })
      : getSupabaseSession().then((sess) => {
          if (!active || !sess) return;
          return activateCloudSession(sess.user.id, sess.user.email ?? sess.user.id);
        });

    void (async () => {
      try {
        await initAuthPromise;
      } catch {
        // Ignore unexpected rejection so boot auth check still settles
      }
      while (latestActivationPromiseRef.current) {
        const p = latestActivationPromiseRef.current;
        await p.catch(() => {});
        if (latestActivationPromiseRef.current === p) break;
      }
      if (active) setAuthChecked(true);
    })();

    const unsubscribe = onSupabaseAuthChange((sess) => {
      if (!active) return;
      if (sess) {
        void activateCloudSession(sess.user.id, sess.user.email ?? sess.user.id);
      } else {
        authActivationGenRef.current += 1;
        activeCloudUserIdRef.current = null;
        pendingReturnPathRef.current = null;
        coordinatorRef.current?.setSession(null);
        setCloudEmail(null);
        setAccountProfile(null);
        setDiscardLocalConfirmOpen(false);
        setAccountAdoptPrompt(null);
        setAccountAdoptError(null);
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
  }, [activateCloudSession, isInitialAuthCallback]);

  // One-time boot book resolution after IndexedDB and initial auth check settle.
  // Never writes preferences while accountAdoptPrompt is open; never overrides explicit routes.
  useEffect(() => {
    if (!ready || !authChecked || bootResolvedRef.current || accountAdoptPrompt) return;
    bootResolvedRef.current = true;

    if (userNavigatedRef.current) return;

    if (hadAccountAdoptPromptRef.current) {
      hadAccountAdoptPromptRef.current = false;
      setPracticeSkill(undefined);
      pendingReturnPathRef.current = null;
      prevSettledOwnerRef.current = ownerScope;
      const pref = readBookPreference(ownerScope);
      if (pref) {
        const targetLesson = pref.lastLessonByBook[pref.activeBook] ?? 1;
        setActiveBookId(pref.activeBook);
        setQuizBook(getBookNumberFromId(pref.activeBook));
        setLessonId(getCanonicalLessonId(pref.activeBook, targetLesson));
        setActiveTab('dashboard');
        setInvalidRouteNotice(false);
        pushRouteUrl({ tab: 'dashboard', bookId: pref.activeBook }, true);
      } else {
        setActiveBookId(DEFAULT_BOOK_ID);
        setQuizBook(getBookNumberFromId(DEFAULT_BOOK_ID));
        setLessonId(getCanonicalLessonId(DEFAULT_BOOK_ID, 1));
        setActiveTab('books');
        setChooserMeta({ reason: 'clean' });
        setInvalidRouteNotice(false);
        pushRouteUrl({ tab: 'books', bookId: DEFAULT_BOOK_ID }, true);
      }
      return;
    }

    if (isInitialAuthCallback) {
      const returnPath = pendingReturnPathRef.current;
      pendingReturnPathRef.current = null;
      if (returnPath && returnPath !== '/') {
        const parsedUrl = new URL(returnPath, 'https://zhongwen-return.invalid');
        const returnRes = resolveCanonicalRoute(parsedUrl.pathname, parsedUrl.search);
        if (!returnRes.invalidRoute && !returnRes.isAuthCallback && !returnRes.isEntryRoot) {
          const r = returnRes.route;
          const pref = readBookPreference(ownerScope);
          const isGlobal =
            !returnRes.explicitBook &&
            (r.tab === 'review' || r.tab === 'books' || r.tab === 'diagnostic');
          const nextBook: BookId = isGlobal
            ? pref?.activeBook ?? DEFAULT_BOOK_ID
            : isValidBookId(r.bookId)
              ? r.bookId
              : DEFAULT_BOOK_ID;
          const nextLesson = r.lessonId
            ? parseCanonicalLessonId(r.lessonId, nextBook).canonicalLessonId
            : getCanonicalLessonId(nextBook, pref?.lastLessonByBook[nextBook] ?? 1);

          setInvalidRouteNotice(false);
          setActiveBookId(nextBook);
          setActiveTab(r.tab);
          if (r.tab === 'books') setChooserMeta({ reason: 'switch' });
          setLessonId(nextLesson);
          setLessonMode(r.lessonMode);
          setPracticeSkill(r.practiceSkill);
          if (r.tab === 'practice') {
            persistBookPref(nextBook, parseCanonicalLessonId(nextLesson, nextBook).lessonNumber);
            recordStudyLocation({ tab: 'practice', lessonId: nextLesson, updatedAt: new Date().toISOString() });
          }
          setQuizId(r.tab === 'quiz' ? r.quizId : undefined);
          setQuizBook(
            r.tab === 'quiz'
              ? (r.quizBook ?? getBookNumberFromId(nextBook))
              : getBookNumberFromId(nextBook)
          );
          setHanziChar(r.char);
          if (r.hanziMode) setHanziMode(r.hanziMode);
          if (r.hanziContrastSubTab) setHanziContrastSubTab(r.hanziContrastSubTab);
          if (r.workshopTab) setWorkshopTab(r.workshopTab);
          if (r.reviewId) setReviewId(r.reviewId);
          setDiagnosticLessonFilter(
            r.tab === 'diagnostic' && r.lessonId
              ? parseCanonicalLessonId(r.lessonId, nextBook).canonicalLessonId
              : undefined
          );
          setDiagnosticReturnLessonId(
            r.tab === 'diagnostic' && r.lessonId
              ? parseCanonicalLessonId(r.lessonId, nextBook).canonicalLessonId
              : undefined
          );
          if (typeof window !== 'undefined') {
            window.history.replaceState(null, '', returnRes.canonicalPath);
          }
          return;
        }
      }

      const resolvedCallbackBoot = resolveBootBookContext({
        pathname: '/',
        search: '',
        ownerScope,
        records,
        logs,
        quizAttempts,
        zaojuEntries,
        prereqs,
      });
      if (resolvedCallbackBoot.kind === 'chooser') {
        setActiveTab('books');
        setChooserMeta({
          suggestedBook: resolvedCallbackBoot.suggestedBook,
          reason: resolvedCallbackBoot.reason,
        });
        return;
      }
      const nextLessonNum = resolvedCallbackBoot.lessonNumber ?? 1;
      setActiveBookId(resolvedCallbackBoot.bookId);
      setQuizBook(getBookNumberFromId(resolvedCallbackBoot.bookId));
      setLessonId(getCanonicalLessonId(resolvedCallbackBoot.bookId, nextLessonNum));
      setActiveTab('dashboard');
      setInvalidRouteNotice(false);
      return;
    }

    if (initialResolution.invalidRoute) {
      setActiveTab('books');
      setChooserMeta({ reason: 'clean' });
      setInvalidRouteNotice(true);
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', '/books');
      }
      return;
    }

    if (initialResolution.wasLegacyAlias && typeof window !== 'undefined') {
      window.history.replaceState(null, '', initialResolution.canonicalPath);
    }

    if (!initialResolution.isEntryRoot) {
      const { route, explicitBook } = initialResolution;
      if (route.tab === 'practice' && isValidBookId(route.bookId)) {
        const pref = readBookPreference(ownerScope);
        const selectedLesson = route.lessonId
          ? parseCanonicalLessonId(route.lessonId, route.bookId).canonicalLessonId
          : getCanonicalLessonId(route.bookId, pref?.lastLessonByBook[route.bookId] ?? 1);
        setLessonId(selectedLesson);
        recordStudyLocation({ tab: 'practice', lessonId: selectedLesson, updatedAt: new Date().toISOString() });
      }
      if (route.tab === 'dashboard' || route.tab === 'review' || route.tab === 'books') {
        const pref = readBookPreference(ownerScope);
        const book = explicitBook && isValidBookId(route.bookId) ? route.bookId : pref?.activeBook;
        if (book) {
          setActiveBookId(book);
          setQuizBook(getBookNumberFromId(book));
          setLessonId(getCanonicalLessonId(book, pref?.lastLessonByBook[book] ?? 1));
        } else if (route.tab === 'books') {
          setChooserMeta({ reason: 'clean' });
        }
      }
      if (
        (initialResolution.explicitBook || initialResolution.wasLegacyAlias) &&
        isValidBookId(initialResolution.route.bookId)
      ) {
        const parsedLesson = parseCanonicalLessonId(
          initialResolution.route.lessonId || 'lesson-1',
          initialResolution.route.bookId
        );
        persistBookPref(
          initialResolution.route.bookId,
          initialResolution.route.lessonId ? parsedLesson.lessonNumber : undefined
        );
      }
      return;
    }

    const resolved = resolveBootBookContext({
      pathname: initialLocation.pathname,
      search: initialLocation.search,
      ownerScope,
      records,
      logs,
      quizAttempts,
      zaojuEntries,
      prereqs,
    });

    if (resolved.kind === 'chooser') {
      setActiveTab('books');
      setChooserMeta({ suggestedBook: resolved.suggestedBook, reason: resolved.reason });
      return;
    }

    const nextLessonNum = resolved.lessonNumber ?? 1;
    setActiveBookId(resolved.bookId);
    setQuizBook(getBookNumberFromId(resolved.bookId));
    setLessonId(getCanonicalLessonId(resolved.bookId, nextLessonNum));
    setActiveTab('dashboard');
    setInvalidRouteNotice(false);
  }, [
    ready,
    authChecked,
    accountAdoptPrompt,
    isInitialAuthCallback,
    initialResolution,
    initialLocation,
    ownerScope,
    records,
    logs,
    quizAttempts,
    zaojuEntries,
    prereqs,
    persistBookPref,
    pushRouteUrl,
    recordStudyLocation,
  ]);

  // Isolate device-local book preference when the settled account owner changes.
  useEffect(() => {
    const settledOwnerScope = accountAdoptPrompt
      ? null
      : getBookPreferenceOwnerScope(syncState.userId);
    if (!ready || !authChecked || !bootResolvedRef.current || settledOwnerScope === null) {
      return;
    }
    if (prevSettledOwnerRef.current === null) {
      prevSettledOwnerRef.current = settledOwnerScope;
      return;
    }
    if (prevSettledOwnerRef.current === settledOwnerScope) {
      return;
    }
    prevSettledOwnerRef.current = settledOwnerScope;
    chooserReturnScopeRef.current = null;
    chooserOpenedFromPractice.current = false;
    userNavigatedRef.current = false;
    stopAllAudio();
    setQuizId(undefined);
    setHanziChar(undefined);
    setLessonMode(undefined);
    setPracticeSkill(undefined);
    setDiagnosticLessonFilter(undefined);
    setDiagnosticReturnLessonId(undefined);
    setStudyFocusMode(false);
    setInvalidRouteNotice(false);
    const pref = readBookPreference(settledOwnerScope);
    if (pref) {
      const targetLesson = pref.lastLessonByBook[pref.activeBook] ?? 1;
      setActiveBookId(pref.activeBook);
      setQuizBook(getBookNumberFromId(pref.activeBook));
      setLessonId(getCanonicalLessonId(pref.activeBook, targetLesson));
      setActiveTab('dashboard');
      pushRouteUrl({ tab: 'dashboard', bookId: pref.activeBook }, true);
    } else {
      setActiveBookId(DEFAULT_BOOK_ID);
      setQuizBook(getBookNumberFromId(DEFAULT_BOOK_ID));
      setLessonId(getCanonicalLessonId(DEFAULT_BOOK_ID, 1));
      setActiveTab('books');
      setChooserMeta({ reason: 'clean' });
      pushRouteUrl({ tab: 'books', bookId: DEFAULT_BOOK_ID }, true);
    }
  }, [ready, authChecked, accountAdoptPrompt, syncState.userId, pushRouteUrl]);

  // Sync browser Back/Forward history navigation
  useEffect(() => {
    const onPopState = () => {
      userNavigatedRef.current = true;
      if (chooserReturnScopeRef.current === ownerScopeRef.current) {
        chooserReturnScopeRef.current = null;
        requestAnimationFrame(() => {
          const triggers = document.querySelectorAll<HTMLButtonElement>(
            'button[aria-label^="Switch book (currently"], button[aria-label^="Switch textbook (currently"]'
          );
          Array.from(triggers).find((button) => button.offsetHeight)?.focus({ preventScroll: true });
        });
      }
      const resolved = resolveCanonicalRoute(window.location.pathname, window.location.search);
      const parsed = resolved.route;
      if (resolved.invalidRoute) {
        setPracticeSkill(undefined);
        setActiveTab('books');
        setChooserMeta({ reason: 'clean' });
        setInvalidRouteNotice(true);
        setStudyFocusMode(false);
        return;
      }
      const pref = readBookPreference(ownerScopeRef.current);
      if (resolved.isEntryRoot) {
        setInvalidRouteNotice(false);
        setLessonMode(undefined);
        setPracticeSkill(undefined);
        setQuizId(undefined);
        setHanziChar(undefined);
        setDiagnosticLessonFilter(undefined);
        setStudyFocusMode(false);
        if (pref) {
          setActiveBookId(pref.activeBook);
          setActiveTab('dashboard');
          setLessonId(getCanonicalLessonId(pref.activeBook, pref.lastLessonByBook[pref.activeBook] ?? 1));
          setQuizBook(getBookNumberFromId(pref.activeBook));
        } else {
          setActiveBookId(DEFAULT_BOOK_ID);
          setActiveTab('books');
          setChooserMeta({ reason: 'clean' });
          setLessonId(getCanonicalLessonId(DEFAULT_BOOK_ID, 1));
          setQuizBook(getBookNumberFromId(DEFAULT_BOOK_ID));
        }
        return;
      }
      const isGlobal =
        !resolved.explicitBook &&
        (parsed.tab === 'review' || parsed.tab === 'books' || parsed.tab === 'diagnostic');
      const nextBook = isGlobal
        ? pref?.activeBook ?? routeRef.current.bookId
        : isValidBookId(parsed.bookId) ? parsed.bookId : DEFAULT_BOOK_ID;
      setInvalidRouteNotice(false);
      setActiveBookId(nextBook);
      setActiveTab(parsed.tab);
      if (parsed.tab === 'books') {
        setChooserMeta({ reason: 'switch' });
      }
      const restoredLesson = parsed.lessonId
        ? parseCanonicalLessonId(parsed.lessonId, nextBook).canonicalLessonId
        : getCanonicalLessonId(nextBook, pref?.lastLessonByBook[nextBook] ?? 1);
      setLessonId(restoredLesson);
      setPracticeSkill(parsed.practiceSkill);
      if (parsed.tab === 'practice') {
        stopAllAudio();
        recordStudyLocation({ tab: 'practice', lessonId: restoredLesson, updatedAt: new Date().toISOString() });
        if (resolved.wasLegacyAlias) window.history.replaceState(null, '', resolved.canonicalPath);
      }
      if (
        !isGlobal &&
        parsed.tab !== 'books' &&
        isValidBookId(parsed.bookId) &&
        (resolved.explicitBook || resolved.wasLegacyAlias)
      ) {
        const restoredLessonNum = parsed.lessonId
          ? parseCanonicalLessonId(parsed.lessonId, nextBook).lessonNumber
          : (pref?.lastLessonByBook[nextBook] ?? 1);
        persistBookPref(nextBook, restoredLessonNum);
      }
      setLessonMode(parsed.lessonMode);
      setQuizId(parsed.tab === 'quiz' ? parsed.quizId : undefined);
      if (parsed.tab === 'quiz') {
        setQuizBook(parsed.quizBook ?? getBookNumberFromId(nextBook));
      }
      setHanziChar(parsed.char);
      if (parsed.hanziMode) setHanziMode(parsed.hanziMode);
      if (parsed.hanziContrastSubTab) setHanziContrastSubTab(parsed.hanziContrastSubTab);
      if (parsed.workshopTab) setWorkshopTab(parsed.workshopTab);
      if (parsed.reviewId) setReviewId(parsed.reviewId);
      setDiagnosticLessonFilter(
        parsed.tab === 'diagnostic' && parsed.lessonId
          ? parseCanonicalLessonId(parsed.lessonId, nextBook).canonicalLessonId
          : undefined
      );
      setStudyFocusMode(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [persistBookPref, recordStudyLocation]);

  // Only dismiss a chooser opened in this tab by this owner. Direct visits have no return target.
  useEffect(() => {
    if (activeTab !== 'books' || chooserReturnScopeRef.current !== ownerScope) {
      chooserReturnScopeRef.current = null;
      chooserOpenedFromPractice.current = false;
      return;
    }
    if (accountAdoptPrompt) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      window.history.back();
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [activeTab, ownerScope, accountAdoptPrompt]);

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
  const queueConfig = useMemo(
    () => ({
      newPerDay: settings.newPerDay,
      maxReviewsPerDay: settings.maxReviewsPerDay,
      desiredRetention: settings.desiredRetention,
    }),
    [settings.newPerDay, settings.maxReviewsPerDay, settings.desiredRetention]
  );

  const queueInfo = useMemo(
    () => buildDailyQueue(records, queueConfig, new Date(clockNowMs), isPlayableLexeme),
    [records, queueConfig, clockNowMs]
  );

  const reviewSummary = useMemo(
    () =>
      buildGlobalReviewSummary({
        records,
        logs,
        config: queueConfig,
        now: new Date(clockNowMs),
        isPlayable: isPlayableLexeme,
        isWritable: isWritableLexeme,
      }),
    [records, logs, queueConfig, clockNowMs]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bump = () => setClockNowMs(Date.now());
    const onVisibility = () => {
      if (document.visibilityState === 'visible') bump();
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Wake up either when next same-day learning step (recognition or writing) is due or at local midnight
    const now = new Date();
    const nextMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      0,
      0,
      2
    ).getTime();
    const wakeAt =
      reviewSummary.futureNextDueAt !== null
        ? Math.min(nextMidnight, reviewSummary.futureNextDueAt + 500)
        : nextMidnight;
    const delay = Math.max(1000, Math.min(wakeAt - Date.now(), 6 * 60 * 60 * 1000));
    const timer = window.setTimeout(bump, delay);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearTimeout(timer);
    };
  }, [reviewSummary.futureNextDueAt, clockNowMs]);

  const handleUpdateSettings = useCallback(async (partial: Partial<AppSettings>) => {
    const updated = await saveSettings(partial);
    setSettings(updated);
    coordinatorRef.current?.markDirty(true);
  }, []);

  const handleEnrollLesson = useCallback(
    async (id: string): Promise<EnrollmentOutcome> => {
      try {
        const added = await enrollLessonIntoFsrs(id);
        await refreshData();
        if (added > 0) {
          return { status: 'added', added };
        }
        const parsed = parseCanonicalLessonId(id, routeRef.current.bookId);
        const ctx = getLessonStudyContext(parsed.bookId, parsed.lessonNumber);
        if (ctx.enrollableLexemeIds.length === 0) {
          return {
            status: 'unavailable',
            added: 0,
            error: 'No enrollable cards are available for this lesson yet.',
          };
        }
        return { status: 'already-enrolled', added: 0 };
      } catch (err) {
        return {
          status: 'error',
          added: 0,
          error:
            err instanceof Error
              ? err.message
              : 'Could not enroll this lesson. Please try again.',
        };
      }
    },
    [refreshData]
  );

  const handleEnrollUnit = useCallback(
    async (unitNumber: number, bookId?: BookId): Promise<EnrollmentOutcome> => {
      const targetBookId = bookId ?? routeRef.current.bookId;
      const clampedUnit = Math.min(
        4,
        Math.max(1, Math.floor(unitNumber))
      ) as StudyUnitNumber;
      try {
        const added = await enrollBookUnitWith(
          targetBookId,
          clampedUnit,
          enrollLessonIntoFsrs
        );
        await refreshData();
        if (added > 0) {
          return { status: 'added', added };
        }
        const unitSummary = getBookUnitSummaries(targetBookId)[clampedUnit - 1];
        const totalEnrollable =
          unitSummary?.lessons.reduce(
            (sum, l) => sum + l.enrollableLexemeIds.length,
            0
          ) ?? 0;
        if (totalEnrollable === 0) {
          return {
            status: 'unavailable',
            added: 0,
            error: 'No enrollable cards are available for this unit yet.',
          };
        }
        return { status: 'already-enrolled', added: 0 };
      } catch (err) {
        return {
          status: 'error',
          added: 0,
          error:
            err instanceof Error
              ? err.message
              : 'Could not enroll this unit. Please try again.',
        };
      }
    },
    [refreshData]
  );

  const handleFoundationEnrollLesson = useCallback(
    async (id: string): Promise<number> => {
      const outcome = await handleEnrollLesson(id);
      if (outcome.status === 'error') {
        throw new Error(outcome.error || 'Could not enroll lesson.');
      }
      return outcome.added;
    },
    [handleEnrollLesson]
  );

  const handleSwitchBook = useCallback(
    (
      nextBookId: BookId,
      opts?: {
        tab?: NavTab;
        lessonNumber?: number;
        mode?: LessonRouteMode;
        quizId?: string;
      }
    ) => {
      userNavigatedRef.current = true;
      stopAllAudio();
      if (pendingScrollTimerRef.current !== null) {
        window.clearTimeout(pendingScrollTimerRef.current);
        pendingScrollTimerRef.current = null;
      }

      const pref = readBookPreference(ownerScopeRef.current);
      const targetLessonNumber = opts?.lessonNumber ?? pref?.lastLessonByBook[nextBookId] ?? 1;
      const nextCanonicalLessonId = getCanonicalLessonId(nextBookId, targetLessonNumber);
      const nextTab: NavTab = opts?.tab ?? 'dashboard';
      const nextQuizBook = getBookNumberFromId(nextBookId);
      const nextQuizId = nextTab === 'quiz' ? opts?.quizId : undefined;

      persistBookPref(nextBookId, targetLessonNumber);

      setActiveBookId(nextBookId);
      setLessonId(nextCanonicalLessonId);
      setLessonMode(opts?.mode);
      setPracticeSkill(undefined);
      setQuizBook(nextQuizBook);
      setQuizId(nextQuizId);
      setHanziChar(undefined);
      setHanziMode('lesson');
      setDiagnosticLessonFilter(undefined);
      setDiagnosticReturnLessonId(undefined);
      setInvalidRouteNotice(false);
      setStudyFocusMode(false);
      setActiveTab(nextTab);
      if (nextTab === 'practice') {
        recordStudyLocation({ tab: 'practice', lessonId: nextCanonicalLessonId, updatedAt: new Date().toISOString() });
      }

      pushRouteUrl({
        tab: nextTab,
        bookId: nextBookId,
        lessonId:
          nextTab === 'reader' || nextTab === 'hanzi' ? nextCanonicalLessonId : undefined,
        lessonMode: nextTab === 'reader' ? opts?.mode : undefined,
        quizId: nextQuizId,
        quizBook: nextTab === 'quiz' && !nextQuizId ? nextQuizBook : undefined,
      });

      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
        const mainEl = document.getElementById('studio-main');
        mainEl?.focus({ preventScroll: true });
      }
    },
    [persistBookPref, pushRouteUrl, recordStudyLocation]
  );

  const handleOpenBookChooser = useCallback(() => {
    userNavigatedRef.current = true;
    if (window.location.pathname !== '/books') {
      chooserReturnScopeRef.current = ownerScopeRef.current;
      chooserOpenedFromPractice.current = routeRef.current.tab === 'practice';
    }
    stopAllAudio();
    setChooserMeta({ reason: 'switch' });
    setInvalidRouteNotice(false);
    setStudyFocusMode(false);
    setActiveTab('books');
    pushRouteUrl({ tab: 'books', bookId: routeRef.current.bookId });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
      const mainEl = document.getElementById('studio-main');
      mainEl?.focus({ preventScroll: true });
    }
  }, [pushRouteUrl]);

  const handleOpenSettingsFromChooser = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('zhongwen5-open-sync-settings'));
    }
  }, []);

  const handleNavigate = useCallback(
    (
      tab: NavTab,
      opts?: {
        bookId?: BookId;
        lessonId?: string;
        lessonMode?: LessonRouteMode;
        practiceSkill?: AppRouteState['practiceSkill'];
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
      userNavigatedRef.current = true;
      if (pendingScrollTimerRef.current !== null) {
        window.clearTimeout(pendingScrollTimerRef.current);
        pendingScrollTimerRef.current = null;
      }
      const cur = routeRef.current;
      if (cur.tab === 'practice' || tab === 'practice') stopAllAudio();
      const quizOwner = opts?.quizId ? resolveQuizBook(opts.quizId) : null;
      const nextBookId: BookId =
        opts?.bookId ??
        (quizOwner && tab === 'quiz'
          ? quizOwner
          : tab === 'quiz' && opts?.quizBook
            ? getBookIdFromNumber(opts.quizBook)
            : cur.bookId);
      const parsedLesson = opts?.lessonId
        ? parseCanonicalLessonId(opts.lessonId, nextBookId)
        : nextBookId !== cur.bookId
          ? parseCanonicalLessonId(
              getCanonicalLessonId(
                nextBookId,
                readBookPreference(ownerScopeRef.current)?.lastLessonByBook[nextBookId] ?? 1
              ),
              nextBookId
            )
          : parseCanonicalLessonId(cur.lessonId, nextBookId);
      const nextLessonId = parsedLesson.canonicalLessonId;
      const nextLessonMode = tab === 'reader' ? opts?.lessonMode : undefined;
      const nextChar =
        opts?.char !== undefined ? opts.char : opts?.lessonId ? undefined : cur.hanziChar;
      const nextHanziMode =
        opts?.hanziMode ?? (tab === 'hanzi' && opts?.lessonId ? 'lesson' : cur.hanziMode);
      const nextContrastSub = opts?.hanziContrastSubTab ?? cur.hanziContrastSubTab;
      const nextWorkshopTab = opts?.workshopTab ?? cur.workshopTab;
      const nextReviewId = opts?.reviewId ?? cur.reviewId;
      const nextQuizId =
        opts?.quizId !== undefined ? opts.quizId : tab === 'quiz' ? undefined : cur.quizId;
      const nextQuizBook =
        opts?.quizBook ??
        (quizOwner ? getBookNumberFromId(quizOwner) : getBookNumberFromId(nextBookId));

      if (nextBookId !== cur.bookId) {
        setActiveBookId(nextBookId);
        persistBookPref(nextBookId, parsedLesson.lessonNumber);
      } else if (opts?.lessonId) {
        persistBookPref(nextBookId, parsedLesson.lessonNumber);
      }
      if (opts?.lessonId || nextBookId !== cur.bookId) setLessonId(nextLessonId);
      setLessonMode(nextLessonMode);
      setPracticeSkill(tab === 'practice' ? opts?.practiceSkill : undefined);
      setHanziChar(nextChar);
      setHanziMode(nextHanziMode);
      setHanziContrastSubTab(nextContrastSub);
      setWorkshopTab(nextWorkshopTab);
      setReviewId(nextReviewId);
      setQuizId(tab === 'quiz' ? nextQuizId : undefined);
      if (tab === 'quiz') setQuizBook(nextQuizBook);
      if (tab === 'diagnostic') {
        const diagLesson = opts?.diagnosticLessonId
          ? parseCanonicalLessonId(opts.diagnosticLessonId, nextBookId).canonicalLessonId
          : undefined;
        setDiagnosticLessonFilter(diagLesson);
        setDiagnosticReturnLessonId(diagLesson);
      }
      if (tab === 'books') {
        setChooserMeta({ reason: 'switch' });
      }
      setInvalidRouteNotice(false);
      setActiveTab(tab);
      setStudyFocusMode(false);

      // Persist last meaningful study location for Dashboard Resume card
      if (
        tab === 'reader' ||
        tab === 'hanzi' ||
        tab === 'workshop' ||
        tab === 'quiz' ||
        tab === 'review' ||
        tab === 'practice'
      ) {
        recordStudyLocation({
          tab,
          lessonId: nextLessonId,
          ...(tab === 'hanzi' && nextChar ? { char: nextChar } : {}),
          updatedAt: new Date().toISOString(),
        });
      }

      pushRouteUrl({
        tab,
        bookId: nextBookId,
        lessonId:
          tab === 'diagnostic'
            ? opts?.diagnosticLessonId
              ? parseCanonicalLessonId(opts.diagnosticLessonId, nextBookId).canonicalLessonId
              : undefined
            : tab === 'practice' && !opts?.lessonId ? undefined : nextLessonId,
        lessonMode: nextLessonMode,
        practiceSkill: tab === 'practice' ? opts?.practiceSkill : undefined,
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
    [persistBookPref, pushRouteUrl, recordStudyLocation]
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
      const cur = routeRef.current;
      const parsed = parseCanonicalLessonId(id, cur.bookId);
      setLessonId(parsed.canonicalLessonId);
      persistBookPref(parsed.bookId, parsed.lessonNumber);
      pushRouteUrl({
        tab: 'reader',
        bookId: parsed.bookId,
        lessonId: parsed.canonicalLessonId,
        lessonMode: cur.lessonMode,
      });
      recordStudyLocation({
        tab: 'reader',
        lessonId: parsed.canonicalLessonId,
        updatedAt: new Date().toISOString(),
      });
    },
    [persistBookPref, pushRouteUrl, recordStudyLocation]
  );

  const handleFoundationLessonSelect = useCallback(
    (num: number) => {
      const cur = routeRef.current;
      const nextCanonical = getCanonicalLessonId(cur.bookId, num);
      stopAllAudio();
      setLessonId(nextCanonical);
      persistBookPref(cur.bookId, num);
      pushRouteUrl({
        tab: activeTab === 'hanzi' ? 'hanzi' : 'reader',
        bookId: cur.bookId,
        lessonId: nextCanonical,
        lessonMode: cur.lessonMode,
      });
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [activeTab, persistBookPref, pushRouteUrl]
  );

  const handleFoundationModeChange = useCallback(
    (mode: LessonStudioMode) => {
      const cur = routeRef.current;
      if (mode === 'write') {
        setLessonMode(undefined);
        setActiveTab('hanzi');
        pushRouteUrl({
          tab: 'hanzi',
          bookId: cur.bookId,
          lessonId: cur.lessonId,
        });
      } else {
        const nextMode = mode === 'reader' ? 'read' : mode;
        setLessonMode(nextMode);
        setActiveTab('reader');
        pushRouteUrl({
          tab: 'reader',
          bookId: cur.bookId,
          lessonId: cur.lessonId,
          lessonMode: nextMode,
        });
      }
    },
    [pushRouteUrl]
  );

  const handleOpenInHanziLab = useCallback(
    (ch: string, lId: string) => {
      handleNavigate('hanzi', { bookId: 'b5', lessonId: lId, char: ch, hanziMode: 'lesson' });
    },
    [handleNavigate]
  );

  const handleVocabularyWriting = useCallback(
    ({ char, bookId, lessonNumber }: CharacterTileEntry) => {
      handleNavigate('hanzi', {
        bookId,
        lessonId: getCanonicalLessonId(bookId, lessonNumber),
        char,
        hanziMode: 'lesson',
      });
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
      if (next.lessonId && nextLesson !== cur.lessonId) {
        setLessonId(nextLesson);
        persistBookPref(cur.bookId, parseCanonicalLessonId(nextLesson, cur.bookId).lessonNumber);
      }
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
    [persistBookPref, pushRouteUrl, recordStudyLocation]
  );

  const handleQuizChange = useCallback(
    (id: string | undefined) => {
      const cur = routeRef.current;
      const targetBook: BookId = (id ? resolveQuizBook(id) : null) ?? cur.bookId;
      setQuizId(id);
      if (targetBook !== cur.bookId) {
        const restoredLesson =
          readBookPreference(ownerScopeRef.current)?.lastLessonByBook[targetBook] ?? 1;
        setActiveBookId(targetBook);
        setLessonId(getCanonicalLessonId(targetBook, restoredLesson));
        setQuizBook(getBookNumberFromId(targetBook));
        persistBookPref(targetBook, restoredLesson);
      }
      pushRouteUrl({
        tab: 'quiz',
        bookId: targetBook,
        quizId: id,
        quizBook: id ? undefined : getBookNumberFromId(targetBook),
      });
    },
    [persistBookPref, pushRouteUrl]
  );

  const handleQuizBookChange = useCallback(
    (b: 1 | 2 | 3 | 4 | 5) => {
      const nextBookId = getBookIdFromNumber(b);
      const restoredLesson =
        readBookPreference(ownerScopeRef.current)?.lastLessonByBook[nextBookId] ?? 1;
      setActiveBookId(nextBookId);
      setLessonId(getCanonicalLessonId(nextBookId, restoredLesson));
      setQuizBook(b);
      setQuizId(undefined);
      persistBookPref(nextBookId, restoredLesson);
      pushRouteUrl({ tab: 'quiz', bookId: nextBookId });
    },
    [persistBookPref, pushRouteUrl]
  );

  const handleOpenReader = useCallback(
    (lId: string) => {
      const parsed = parseCanonicalLessonId(lId, DEFAULT_BOOK_ID);
      handleNavigate('reader', { bookId: parsed.bookId, lessonId: parsed.canonicalLessonId });
    },
    [handleNavigate]
  );

  const handleOpenReview = useCallback(
    (revId: UnitReviewData['id']) =>
      handleNavigate('workshop', { bookId: 'b5', workshopTab: 'reviews', reviewId: revId }),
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
      if (next.lessonId && nextL !== cur.lessonId) {
        setLessonId(nextL);
        persistBookPref(cur.bookId, parseCanonicalLessonId(nextL, cur.bookId).lessonNumber);
      }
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
    [persistBookPref, pushRouteUrl, recordStudyLocation]
  );

  const handleOpenReviewQuiz = useCallback(
    (revId: string) => handleNavigate('quiz', { quizId: revId }),
    [handleNavigate]
  );

  const handleOpenQuizBook = useCallback(
    (b: 1 | 2 | 3 | 4) => handleSwitchBook(getBookIdFromNumber(b), { tab: 'quiz' }),
    [handleSwitchBook]
  );

  const handleCloudSyncNow = useCallback(() => {
    void coordinatorRef.current?.syncNow();
  }, []);

  const handleCloudSignOut = useCallback(async () => {
    setAccountBusy(true);
    setAccountBusyAction('sign-out');
    setAccountError(null);
    setAccountNotice(null);
    try {
      await signOutSupabase();
      authActivationGenRef.current += 1;
      activeCloudUserIdRef.current = null;
      pendingReturnPathRef.current = null;
      coordinatorRef.current?.setSession(null);
      setAccountProfile(null);
      setCloudEmail(null);
      setMagicLinkSentTo(null);
      setDiscardLocalConfirmOpen(false);
      setAccountAdoptPrompt(null);
      setAccountAdoptError(null);
      setAccountNotice('Signed out. Your study data remains saved on this device.');
    } catch (err) {
      setAccountError(formatFriendlyAuthError(err, 'sign-out'));
    } finally {
      setAccountBusy(false);
      setAccountBusyAction(null);
    }
  }, []);

  const handleGoogleSignIn = useCallback(async () => {
    const currentReturnPath =
      typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : '/';
    setAccountBusy(true);
    setAccountBusyAction('google');
    setAccountError(null);
    setAccountNotice(null);
    try {
      await signInWithGoogle(currentReturnPath);
    } catch (err) {
      setAccountError(formatFriendlyAuthError(err, 'sign-in'));
      setAccountBusy(false);
      setAccountBusyAction(null);
    }
  }, []);

  const handleMagicLinkSignIn = useCallback(async (email: string) => {
    const currentReturnPath =
      typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : '/';
    setAccountBusy(true);
    setAccountBusyAction('magic-link');
    setAccountError(null);
    setAccountNotice(null);
    try {
      await signInWithMagicLink(email, currentReturnPath);
      setMagicLinkSentTo(email);
      setAccountNotice('Check your email for a one-time sign-in link.');
    } catch (err) {
      setAccountError(formatFriendlyAuthError(err, 'magic-link'));
    } finally {
      setAccountBusy(false);
      setAccountBusyAction(null);
    }
  }, []);

  const handleLinkGoogle = useCallback(async () => {
    const currentReturnPath =
      typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : '/';
    setAccountBusy(true);
    setAccountBusyAction('link-google');
    setAccountError(null);
    setAccountNotice(null);
    try {
      await linkGoogleAccount(currentReturnPath);
    } catch (err) {
      setAccountError(formatFriendlyAuthError(err, 'link'));
      setAccountBusy(false);
      setAccountBusyAction(null);
    }
  }, []);

  const handleUnlinkGoogle = useCallback(async () => {
    setAccountBusy(true);
    setAccountBusyAction('unlink-google');
    setAccountError(null);
    setAccountNotice(null);
    try {
      const updatedProfile = await unlinkGoogleAccount();
      setAccountProfile(updatedProfile);
      setAccountNotice('Google account unlinked.');
    } catch (err) {
      setAccountError(formatFriendlyAuthError(err, 'unlink'));
    } finally {
      setAccountBusy(false);
      setAccountBusyAction(null);
    }
  }, []);

  const handleOpenAccount = useCallback(() => {
    setOpenAccountRequestKey((k) => k + 1);
  }, []);

  const handleReturnHome = useCallback(() => {
    handleNavigate('dashboard');
  }, [handleNavigate]);

  const activeZaojuEntries = useMemo(
    () => zaojuEntries.filter((e) => !e.deletedAt),
    [zaojuEntries]
  );

  const handleOpenPlacement = useCallback(() => {
    handleNavigate('diagnostic');
  }, [handleNavigate]);

  const parsedActiveLesson = useMemo(
    () => parseCanonicalLessonId(lessonId, activeBookId),
    [lessonId, activeBookId]
  );

  const hasChosenBookForSummary = !(activeTab === 'books' && chooserMeta.reason !== 'switch');
  const studyDataSummary = useMemo(
    () =>
      computeStudyDataSummary({
        activeBookId: hasChosenBookForSummary ? activeBookId : undefined,
        activeLessonNumber: hasChosenBookForSummary
          ? parsedActiveLesson.lessonNumber
          : undefined,
        hasChosenBook: hasChosenBookForSummary,
        records,
        prereqs,
        quizAttempts,
        zaojuEntries,
        logs,
      }),
    [
      hasChosenBookForSummary,
      activeBookId,
      parsedActiveLesson.lessonNumber,
      records,
      prereqs,
      quizAttempts,
      zaojuEntries,
      logs,
    ]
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
          <p className="text-xs font-mono text-[var(--danger-text)] bg-[var(--surface-muted)] border border-[var(--divider)] rounded-[12px] p-3 break-words">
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
        Initializing Zhongwen Studio...
      </div>
    );
  }

  const activeBookNumber = getBookNumberFromId(activeBookId);
  const activeBookMeta = getBookVolumeMeta(activeBookNumber);
  const isFoundationActive = isFoundationBook(activeBookId);

  return (
    <Layout
      activeTab={activeTab}
      activeBookId={activeBookId}
      activeLessonId={lessonId}
      showActiveBookBadge={activeTab !== 'books'}
      onOpenBookChooser={handleOpenBookChooser}
      onNavigate={handleNavigate}
      onSelectTab={handleSelectTab}
      dueCount={reviewSummary.totalDueNow}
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
      accountProfile={accountProfile}
      studyDataSummary={studyDataSummary}
      syncDirtyCount={syncState.dirtyCount}
      accountBusy={accountBusy}
      accountBusyAction={accountBusyAction}
      accountError={accountError}
      accountNotice={accountNotice}
      magicLinkSentTo={magicLinkSentTo}
      onGoogleSignIn={handleGoogleSignIn}
      onMagicLinkSignIn={handleMagicLinkSignIn}
      onLinkGoogle={handleLinkGoogle}
      onUnlinkGoogle={handleUnlinkGoogle}
      openAccountRequestKey={openAccountRequestKey}
      hideMobileNav={studyFocusMode}
      immersiveMode={studyFocusMode}
    >
      <AppErrorBoundary
        resetKey={`${activeTab}:${activeBookId}:${lessonId}:${quizId ?? ''}`}
        onReturnHome={handleReturnHome}
      >
        <Suspense fallback={<PageLoadingFallback />}>
          {activeTab === 'books' && (
            <BookSelectionPage
              currentBookId={chooserMeta.reason === 'switch' ? activeBookId : undefined}
              suggestedBook={chooserMeta.suggestedBook}
              reason={chooserMeta.reason}
              invalidRouteNotice={invalidRouteNotice}
              records={records}
              prereqs={prereqs}
              logs={logs}
              quizAttempts={quizAttempts}
              settings={settings}
              onSelectBook={(nextBookId) => handleSwitchBook(nextBookId, {
                tab: chooserOpenedFromPractice.current && chooserReturnScopeRef.current === ownerScope
                  ? 'practice' : 'dashboard',
              })}
              onOpenPlacement={handleOpenPlacement}
              onOpenSettings={handleOpenSettingsFromChooser}
              accountProfile={accountProfile}
              supabaseEnabled={isSupabaseConfigured()}
              onOpenAccount={handleOpenAccount}
            />
          )}

          {activeTab === 'dashboard' && (
            <Dashboard
              activeBookId={activeBookId}
              activeLessonNumber={parsedActiveLesson.lessonNumber}
              records={records}
              prereqs={prereqs}
              logs={logs}
              quizAttempts={quizAttempts}
              zaojuEntries={activeZaojuEntries}
              queueInfo={queueInfo}
              reviewSummary={reviewSummary}
              settings={settings}
              onNavigate={handleNavigate}
              onSwitchBook={handleSwitchBook}
              onOpenBookChooser={handleOpenBookChooser}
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

          {activeTab === 'reader' &&
            (isFoundationActive ? (
              <FoundationLessonPage
                bookId={activeBookId as Exclude<BookId, 'b5'>}
                lessonNumber={parsedActiveLesson.lessonNumber}
                initialMode={lessonMode === 'parts' ? 'read' : lessonMode ?? 'words'}
                records={records}
                logs={logs}
                quizAttempts={quizAttempts}
                settings={settings}
                onSelectLesson={handleFoundationLessonSelect}
                onOpenInHanziLab={handleOpenInHanziLab}
                onPracticeWriting={handleVocabularyWriting}
                onModeChange={handleFoundationModeChange}
                onOpenQuiz={handleOpenLessonQuiz}
                onOpenDiagnostic={handleOpenDiagnosticForLesson}
                onOpenBookChooser={handleOpenBookChooser}
                onEnrollLesson={handleFoundationEnrollLesson}
                onRefreshData={refreshData}
                onSwitchToNextBook={(nextBookId) =>
                  handleSwitchBook(nextBookId, { tab: 'reader', lessonNumber: 1 })
                }
              />
            ) : (
              <ReaderPage
                key={JSON.stringify([readerOwnerScopeKey, learnerData.revision])}
                ownerScopeKey={readerOwnerScopeKey}
                learnerData={learnerData}
                initialLessonId={lessonId}
                preferParts={lessonMode === 'parts' || lessonMode === 'listen'}
                records={records}
                logs={logs}
                prereqs={prereqs}
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                onRefreshData={refreshData}
                onLessonChange={handleReaderLessonChange}
                onOpenInHanziLab={handleOpenInHanziLab}
                onOpenHanziLab={(lId) => handleNavigate('hanzi', { lessonId: lId })}
                onOpenWorkshop={(lId) =>
                  handleNavigate('workshop', { lessonId: lId, workshopTab: 'zaoju' })
                }
                onOpenQuiz={handleOpenLessonQuiz}
                onOpenFinalReview={() =>
                  handleNavigate('quiz', { quizId: 'final-review' })
                }
                onOpenDiagnostic={handleOpenDiagnosticForLesson}
              />
            ))}

          {activeTab === 'hanzi' &&
            (isFoundationActive ? (
              <FoundationLessonPage
                bookId={activeBookId as Exclude<BookId, 'b5'>}
                lessonNumber={parsedActiveLesson.lessonNumber}
                initialMode="write"
                initialWritingChar={hanziChar}
                records={records}
                logs={logs}
                quizAttempts={quizAttempts}
                settings={settings}
                onSelectLesson={handleFoundationLessonSelect}
                onOpenInHanziLab={handleOpenInHanziLab}
                onPracticeWriting={handleVocabularyWriting}
                onModeChange={handleFoundationModeChange}
                onOpenQuiz={handleOpenLessonQuiz}
                onOpenDiagnostic={handleOpenDiagnosticForLesson}
                onOpenBookChooser={handleOpenBookChooser}
                onEnrollLesson={handleFoundationEnrollLesson}
                onRefreshData={refreshData}
                onSwitchToNextBook={(nextBookId) =>
                  handleSwitchBook(nextBookId, { tab: 'reader', lessonNumber: 1 })
                }
              />
            ) : (
              <HanziLabPage
                initialLessonId={lessonId}
                initialChar={hanziChar}
                initialMode={hanziMode}
                initialContrastSubTab={hanziContrastSubTab}
                records={records}
                logs={logs}
                prereqs={prereqs}
                settings={settings}
                zaojuEntries={activeZaojuEntries}
                onRefreshData={refreshData}
                onFocusModeChange={setStudyFocusMode}
                onOpenWorkshop={(lId) =>
                  handleNavigate('workshop', { lessonId: lId, workshopTab: 'zaoju' })
                }
                onOpenQuiz={handleOpenReviewQuiz}
                onPracticeWriting={handleVocabularyWriting}
                onStateChange={handleHanziStateChange}
              />
            ))}

          {activeTab === 'practice' && (
            <PracticePage
              key={activeBookId}
              bookId={activeBookId}
              lessonNumber={parsedActiveLesson.lessonNumber}
              initialSkill={practiceSkill}
              records={records}
              quizAttempts={quizAttempts}
              dueCount={reviewSummary.totalDueNow}
              nowMs={clockNowMs}
              settings={settings}
              onNavigate={handleNavigate}
              onPracticeWriting={handleVocabularyWriting}
              onRefreshData={refreshData}
            />
          )}

          {activeTab === 'quiz' && (
            <QuizPage
              initialQuizId={quizId}
              initialBook={quizBook}
              activeBookId={activeBookId}
              settings={settings}
              onRefreshData={refreshData}
              onQuizChange={handleQuizChange}
              onBookChange={handleQuizBookChange}
              onOpenReader={handleOpenReader}
              onOpenLesson={(bId, lNum) =>
                handleSwitchBook(bId, { tab: 'reader', lessonNumber: lNum })
              }
              onOpenReview={handleOpenReview}
              onFocusModeChange={setStudyFocusMode}
            />
          )}

          {activeTab === 'review' && (
            <ReviewPage
              activeBookId={activeBookId}
              queueInfo={queueInfo}
              reviewSummary={reviewSummary}
              records={records}
              zaojuEntries={activeZaojuEntries}
              settings={settings}
              onOpenBookChooser={handleOpenBookChooser}
              onRefreshData={refreshData}
              onEnrollLesson={handleEnrollLesson}
              onEnrollUnit={handleEnrollUnit}
              onUpdateSettings={handleUpdateSettings}
              onFocusModeChange={setStudyFocusMode}
              onExitReview={handleReturnHome}
            />
          )}

          {activeTab === 'workshop' &&
            (isFoundationActive ? (
              <section
                aria-label="Workshop availability"
                className="mx-auto max-w-2xl rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 space-y-5 editorial-sheet"
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className="w-10 h-10 shrink-0 rounded-[10px] border border-[var(--border)] bg-[var(--surface-muted)] flex items-center justify-center text-[var(--ink-secondary-text)]"
                    aria-hidden="true"
                  >
                    <PenTool className="w-5 h-5" />
                  </div>
                  <div className="space-y-1.5 min-w-0">
                    <p className="text-xs font-medium text-[var(--ink-muted)]">
                      {activeBookMeta.titleEn} · Foundation volume
                    </p>
                    <h1 className="font-songti text-2xl font-semibold text-[var(--ink)] leading-snug">
                      Workshop is part of Book 5 Full Studio
                    </h1>
                    <p className="text-sm text-[var(--ink-secondary-text)] leading-[var(--leading-body)]">
                      The full <span lang="zh-Hans" className="font-songti">语法 · 造句</span> &amp;
                      Speaking Workshop is authored for Book 5. For {activeBookMeta.titleEn}, use
                      Lesson {parsedActiveLesson.lessonNumber} to read, write, listen, and take the
                      official lesson quiz.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <Button
                    variant="primary"
                    size="md"
                    leadingIcon={<BookOpen className="w-4 h-4" aria-hidden="true" />}
                    onClick={() =>
                      handleNavigate('reader', {
                        bookId: activeBookId,
                        lessonId: parsedActiveLesson.canonicalLessonId,
                      })
                    }
                  >
                    Study {activeBookMeta.titleEn} Lesson {parsedActiveLesson.lessonNumber}
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    trailingIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                    onClick={() => handleSwitchBook('b5', { tab: 'workshop' })}
                  >
                    Switch to Book 5 Workshop
                  </Button>
                </div>
              </section>
            ) : (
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
                onOpenReviewQueue={() => handleNavigate('review')}
              />
            ))}

          {activeTab === 'diagnostic' && (
            <DiagnosticPage
              activeBookId={activeBookId}
              prereqs={prereqs}
              settings={settings}
              onRefreshData={refreshData}
              initialLessonFilter={diagnosticLessonFilter}
              returnToLessonId={diagnosticReturnLessonId}
              onSelectBook={(bId, lNum) =>
                handleSwitchBook(bId, { tab: 'dashboard', lessonNumber: lNum ?? 1 })
              }
              onReturnToLesson={handleOpenReader}
              onReturnToBookLesson={(bId, lNum) =>
                handleSwitchBook(bId, { tab: 'reader', lessonNumber: lNum })
              }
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
        busy={adoptingAccount || accountBusy}
        onConfirm={() => void handleConfirmMergeLocalToAccount()}
        onAlternateAction={() => setDiscardLocalConfirmOpen(true)}
        onDismiss={handleCloudSignOut}
        details={
          accountAdoptPrompt ? (
            <div className="space-y-2.5">
              <div className="space-y-1 font-mono tabular-nums text-[var(--ink)]">
                <div>Reviewed FSRS cards: {accountAdoptPrompt.reviewedRecords}</div>
                {accountAdoptPrompt.nonSeedStudyRecords > accountAdoptPrompt.reviewedRecords && (
                  <div>Enrolled study cards: {accountAdoptPrompt.nonSeedStudyRecords}</div>
                )}
                {accountAdoptPrompt.reviewLogs > 0 && (
                  <div>Activity / review log entries: {accountAdoptPrompt.reviewLogs}</div>
                )}
                {accountAdoptPrompt.prereqStatus > 0 && (
                  <div>Foundation checks: {accountAdoptPrompt.prereqStatus}</div>
                )}
                <div>Saved 造句 entries: {accountAdoptPrompt.zaojuEntries}</div>
                {accountAdoptPrompt.totalZaojuEntries > accountAdoptPrompt.zaojuEntries && (
                  <div>
                    Deleted 造句 records:{' '}
                    {accountAdoptPrompt.totalZaojuEntries - accountAdoptPrompt.zaojuEntries}
                  </div>
                )}
                <div>Quiz attempts: {accountAdoptPrompt.quizAttempts}</div>
                {accountAdoptPrompt.itemFlags > 0 && (
                  <div>Flagged quiz items: {accountAdoptPrompt.itemFlags}</div>
                )}
              </div>
              {accountAdoptError && (
                <InlineNotice tone="danger" role="alert">
                  {accountAdoptError}
                </InlineNotice>
              )}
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
        busy={adoptingAccount || accountBusy}
        onConfirm={() => void handleStartFreshFromCloud()}
        onDismiss={() => setDiscardLocalConfirmOpen(false)}
        details={
          accountAdoptError ? (
            <InlineNotice tone="danger" role="alert">
              {accountAdoptError}
            </InlineNotice>
          ) : null
        }
      />
    </Layout>
  );
}

export default App;
