import { useCallback, useEffect, useMemo, useState } from 'react';
import { Layout, type NavTab } from './components/Layout.tsx';
import {
  db,
  DEFAULT_SETTINGS,
  enrollLessonIntoFsrs,
  enrollUnitIntoFsrs,
  ensureSeeded,
  loadSettings,
  saveSettings,
  type AppSettings,
  type PrereqStatusRecord,
  type ZaojuEntry,
} from './lib/db.ts';
import type { UnitReviewData } from './types/curriculum.ts';
import { buildDailyQueue, type ReviewLogEntry, type StudyRecord } from './lib/fsrs.ts';
import { Dashboard } from './pages/Dashboard.tsx';
import { DiagnosticPage } from './pages/DiagnosticPage.tsx';
import { HanziLabPage } from './pages/HanziLabPage.tsx';
import { QuizPage } from './pages/QuizPage.tsx';
import { ReaderPage } from './pages/ReaderPage.tsx';
import { ResearchPage } from './pages/ResearchPage.tsx';
import { ReviewPage } from './pages/ReviewPage.tsx';
import { WorkshopPage } from './pages/WorkshopPage.tsx';

export function App() {
  const [ready, setReady] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [lessonId, setLessonId] = useState('lesson-1');
  const [quizId, setQuizId] = useState<string | undefined>(undefined);
  const [hanziChar, setHanziChar] = useState<string | undefined>(undefined);
  const [hanziMode, setHanziMode] = useState<'lesson' | 'contrast'>('lesson');
  const [hanziContrastSubTab, setHanziContrastSubTab] = useState<'lookalikes' | 'polyphones'>('lookalikes');
  const [workshopTab, setWorkshopTab] = useState<'grammar' | 'zaoju' | 'reviews'>('zaoju');
  const [reviewId, setReviewId] = useState<UnitReviewData['id']>('review-1');

  const [records, setRecords] = useState<StudyRecord[]>([]);
  const [prereqs, setPrereqs] = useState<PrereqStatusRecord[]>([]);
  const [logs, setLogs] = useState<ReviewLogEntry[]>([]);
  const [zaojuEntries, setZaojuEntries] = useState<ZaojuEntry[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const refreshData = useCallback(async () => {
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

  useEffect(() => {
    (async () => {
      await ensureSeeded();
      await refreshData();
      setReady(true);
    })();
  }, [refreshData]);

  // Apply light/dark theme class to <html>
  useEffect(() => {
    const root = document.documentElement;
    const prefersDark =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const isDark =
      settings.theme === 'dark' || (settings.theme === 'system' && prefersDark);
    root.classList.toggle('dark', isDark);
  }, [settings.theme]);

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
      workshopTab?: 'grammar' | 'zaoju' | 'reviews';
      reviewId?: UnitReviewData['id'];
      quizId?: string;
      hanziMode?: 'lesson' | 'contrast';
      hanziContrastSubTab?: 'lookalikes' | 'polyphones';
    }
  ) => {
    if (opts?.lessonId) setLessonId(opts.lessonId);
    if (opts?.char !== undefined) {
      setHanziChar(opts.char);
    } else if (opts?.lessonId) {
      setHanziChar(undefined);
    }
    if (opts?.hanziMode) {
      setHanziMode(opts.hanziMode);
    } else if (tab === 'hanzi' && opts?.lessonId) {
      setHanziMode('lesson');
    }
    if (opts?.hanziContrastSubTab) setHanziContrastSubTab(opts.hanziContrastSubTab);
    if (opts?.workshopTab) setWorkshopTab(opts.workshopTab);
    if (opts?.reviewId) setReviewId(opts.reviewId);
    if (opts?.quizId !== undefined) setQuizId(opts.quizId);
    else if (tab === 'quiz') setQuizId(undefined);
    setActiveTab(tab);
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
      onSelectTab={(t) => {
        if (t === 'quiz') setQuizId(undefined);
        setActiveTab(t);
      }}
      dueCount={queueInfo.queue.length}
      settings={settings}
      onUpdateSettings={handleUpdateSettings}
      onBackupRestored={refreshData}
    >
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
          onOpenInHanziLab={(ch, lId) => {
            setHanziChar(ch);
            setLessonId(lId);
            setHanziMode('lesson');
            setActiveTab('hanzi');
          }}
          onOpenQuiz={(lId) => handleNavigate('quiz', { quizId: lId, lessonId: lId })}
        />
      )}

      {activeTab === 'hanzi' && (
        <HanziLabPage
          initialLessonId={lessonId}
          initialChar={hanziChar}
          initialMode={hanziMode}
          initialContrastSubTab={hanziContrastSubTab}
          records={records}
          settings={settings}
          onRefreshData={refreshData}
        />
      )}

      {activeTab === 'quiz' && (
        <QuizPage
          initialQuizId={quizId}
          settings={settings}
          onRefreshData={refreshData}
          onOpenReader={(lId) => handleNavigate('reader', { lessonId: lId })}
          onOpenReview={(revId) =>
            handleNavigate('workshop', { workshopTab: 'reviews', reviewId: revId })
          }
        />
      )}

      {activeTab === 'review' && (
        <ReviewPage
          queueInfo={queueInfo}
          records={records}
          settings={settings}
          onRefreshData={refreshData}
          onEnrollLesson={handleEnrollLesson}
          onEnrollUnit={handleEnrollUnit}
          onUpdateSettings={handleUpdateSettings}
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
          onOpenQuiz={(revId) => handleNavigate('quiz', { quizId: revId })}
        />
      )}

      {activeTab === 'diagnostic' && (
        <DiagnosticPage
          prereqs={prereqs}
          settings={settings}
          onRefreshData={refreshData}
        />
      )}

      {activeTab === 'research' && <ResearchPage />}
    </Layout>
  );
}

export default App;
