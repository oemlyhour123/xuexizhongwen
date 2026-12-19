import {
  AlertTriangle,
  Check,
  CheckCheck,
  CheckCircle2,
  Eye,
  Grid,
  Volume2,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ToneColoredWord } from '../components/ToneText.tsx';
import { PREREQS_CATALOG, UNIQUE_PREREQ_CATALOG } from '../data/curriculum.ts';
import { playMandarinAudio } from '../lib/audio.ts';
import {
  db,
  setPrereqKnowledge,
  type AppSettings,
  type PrereqKnowledgeStatus,
  type PrereqStatusRecord,
} from '../lib/db.ts';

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

interface DiagnosticPageProps {
  prereqs: PrereqStatusRecord[];
  settings: AppSettings;
  onRefreshData: () => void;
}

export function DiagnosticPage({ prereqs, settings, onRefreshData }: DiagnosticPageProps) {
  const [filter, setFilter] = useState<FilterMode>('book5');
  const [viewMode, setViewMode] = useState<'flash' | 'grid'>('flash');
  const [search, setSearch] = useState('');
  const [flashIndex, setFlashIndex] = useState(0);
  const [peekPinyin, setPeekPinyin] = useState(false);

  const statusMap = useMemo(
    () => new Map<string, PrereqKnowledgeStatus>(prereqs.map((p) => [p.char, p.status])),
    [prereqs]
  );

  const filteredChars = useMemo(() => {
    const q = search.trim().toLowerCase();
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
  }, [filter, search, statusMap]);

  const unassessedQueue = useMemo(() => {
    const unknown = filteredChars.filter((c) => (statusMap.get(c.char) ?? 'unknown') === 'unknown');
    return unknown.length > 0 ? unknown : filteredChars;
  }, [filteredChars, statusMap]);

  const activeFlashCard = unassessedQueue[flashIndex % Math.max(1, unassessedQueue.length)];

  const handleMark = async (char: string, status: PrereqKnowledgeStatus) => {
    await setPrereqKnowledge(char, status);
    setPeekPinyin(false);
    setFlashIndex((idx) => (idx + 1) % Math.max(1, unassessedQueue.length));
    onRefreshData();
  };

  const handleBulkKnown = async () => {
    const nowIso = new Date().toISOString();
    await db.prereqStatus.bulkPut(
      filteredChars.map((c) => ({ char: c.char, status: 'known' as const, updatedAt: nowIso }))
    );
    onRefreshData();
  };

  useEffect(() => {
    if (viewMode !== 'flash' || !activeFlashCard) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === 'INPUT') return;
      if (e.key.toLowerCase() === 'k') {
        handleMark(activeFlashCard.char, 'known');
      } else if (e.key.toLowerCase() === 'r') {
        handleMark(activeFlashCard.char, 'needs-review');
      } else if (e.code === 'Space') {
        e.preventDefault();
        setPeekPinyin((v) => !v);
        playMandarinAudio({ text: activeFlashCard.char, voice: settings.voiceGender });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewMode, activeFlashCard, settings.voiceGender]);

  const knownCount = UNIQUE_PREREQ_CATALOG.filter((c) => statusMap.get(c.char) === 'known').length;
  const reviewCount = UNIQUE_PREREQ_CATALOG.filter((c) => statusMap.get(c.char) === 'needs-review').length;
  const book5Total = UNIQUE_PREREQ_CATALOG.filter((c) => c.inBook5).length;
  const book5Cleared = UNIQUE_PREREQ_CATALOG.filter(
    (c) => c.inBook5 && statusMap.get(c.char) === 'known'
  ).length;
  const unitCount = (n: number) =>
    UNIQUE_PREREQ_CATALOG.filter((c) => c.inUnits?.includes(n)).length;

  return (
    <div className="space-y-5">
      {/* Header Summary */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
            <div className="text-[0.6875rem] text-[var(--ink-muted)]">Book 5 Ready</div>
          </div>
          <div className="px-3 py-2 rounded-xl bg-[var(--surface-muted)]">
            <div className="font-mono font-bold text-base">{formatCount(knownCount)}</div>
            <div className="text-[0.6875rem] text-[var(--ink-muted)]">Known</div>
          </div>
          <div className="px-3 py-2 rounded-xl bg-[var(--amber-soft)]">
            <div className="font-mono font-bold text-base text-[var(--amber-text)]">
              {formatCount(reviewCount)}
            </div>
            <div className="text-[0.6875rem] text-[var(--ink-muted)]">Flagged</div>
          </div>
        </div>
      </div>

      {/* Filters & Mode Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
              onClick={() => {
                setFilter(f.id);
                setFlashIndex(0);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                filter === f.id
                  ? 'bg-[var(--seal-fill)] text-white border-[var(--seal-fill)]'
                  : 'bg-[var(--surface)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded-xl bg-[var(--surface)] border border-[var(--border)] p-1 gap-1 self-start">
          <button
            type="button"
            onClick={() => setViewMode('flash')}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold ${
              viewMode === 'flash' ? 'bg-[var(--ink)] text-[var(--bg)]' : 'text-[var(--ink-muted)]'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            Rapid Flash-Check
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold ${
              viewMode === 'grid' ? 'bg-[var(--ink)] text-[var(--bg)]' : 'text-[var(--ink-muted)]'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            Catalog Grid
          </button>
        </div>
      </div>

      {/* RAPID FLASH-CHECK VIEW */}
      {viewMode === 'flash' ? (
        activeFlashCard ? (
          <div className="max-w-lg mx-auto rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-6 sm:p-8 text-center space-y-5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
              <span>
                Book {activeFlashCard.book} · L{activeFlashCard.lesson}
                {activeFlashCard.inUnits && activeFlashCard.inUnits.length > 0 && (
                  <span className="ml-2 px-1.5 py-0.5 rounded bg-[var(--seal-soft)] text-[var(--seal-text)] font-semibold">
                    In Book 5 ({activeFlashCard.inUnits.map((u) => `U${u}`).join(', ')})
                  </span>
                )}
              </span>
              <span className="font-mono">
                {formatCount((flashIndex % unassessedQueue.length) + 1)} /{' '}
                {formatCount(unassessedQueue.length)}
              </span>
            </div>

            <div className="font-hanzi text-7xl font-bold py-2">
              <ToneColoredWord
                text={activeFlashCard.char}
                tones={[activeFlashCard.tone]}
                enabled={settings.toneColors && peekPinyin}
              />
            </div>

            {peekPinyin ? (
              <div className="space-y-1">
                <div className="font-mono text-lg font-semibold text-[var(--seal-text)]">
                  {activeFlashCard.pinyin}
                  {activeFlashCard.traditional && (
                    <span className="ml-2 text-sm text-[var(--ink-muted)] font-hanzi">
                      (繁: {activeFlashCard.traditional})
                    </span>
                  )}
                </div>
                <div className="text-sm text-[var(--ink-muted)]">{activeFlashCard.gloss}</div>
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
                Peek Pinyin &amp; Audio [Space]
              </button>
            )}

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => handleMark(activeFlashCard.char, 'needs-review')}
                className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-3 rounded-xl bg-[var(--amber-soft)] border border-[var(--amber)] text-[var(--amber-text)] text-xs font-bold"
              >
                <AlertTriangle className="w-4 h-4" />
                Need Pinyin + FSRS [R]
              </button>
              <button
                type="button"
                onClick={() => handleMark(activeFlashCard.char, 'known')}
                className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-3 rounded-xl bg-[var(--jade-soft)] border border-[var(--jade)] text-[var(--jade-text)] text-xs font-bold"
              >
                <Check className="w-4 h-4" />
                I Know This [K]
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-8 text-center space-y-2">
            <CheckCircle2 className="w-7 h-7 text-[var(--jade-text)] mx-auto" />
            <p className="text-sm font-semibold">No matching characters in this filter.</p>
          </div>
        )
      ) : (
        /* CATALOG GRID VIEW */
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="diagnostic-search" className="sr-only">
              Search Hanzi, Pinyin, or English gloss
            </label>
            <input
              id="diagnostic-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Hanzi, Pinyin, or English gloss..."
              className="w-full sm:w-72 px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)]"
            />
            <button
              type="button"
              onClick={handleBulkKnown}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--jade-soft)] text-[var(--jade-text)] text-xs font-semibold"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark Filtered ({formatCount(filteredChars.length)}) as Known
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
            {filteredChars.map((item) => {
              const st = statusMap.get(item.char) ?? 'unknown';
              return (
                <div
                  key={item.char}
                  className={`rounded-xl border p-3 flex flex-col justify-between gap-2 ${
                    st === 'known'
                      ? 'bg-[var(--jade-soft)]/50 border-[var(--jade)]/40'
                      : st === 'needs-review'
                        ? 'bg-[var(--amber-soft)]/60 border-[var(--amber)]/50'
                        : 'bg-[var(--surface)] border-[var(--border)]'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <button
                      type="button"
                      onClick={() => playMandarinAudio({ text: item.char, voice: settings.voiceGender })}
                      className="text-left"
                      title="Hear pronunciation"
                    >
                      <span className="font-hanzi text-2xl font-bold">{item.char}</span>
                      <span className="block text-[0.6875rem] font-mono text-[var(--seal-text)]">
                        {item.pinyin}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => playMandarinAudio({ text: item.char, voice: settings.voiceGender })}
                      className="p-1 text-[var(--ink-muted)]"
                      aria-label={`Speak ${item.char}`}
                    >
                      <Volume2 className="w-3 h-3" />
                    </button>
                  </div>

                  <div
                    className="text-[0.6875rem] text-[var(--ink-muted)] line-clamp-2"
                    title={item.gloss}
                  >
                    {item.gloss}
                  </div>

                  <div className="grid grid-cols-2 gap-1 pt-1">
                    <button
                      type="button"
                      onClick={() => handleMark(item.char, 'known')}
                      className={`py-1 rounded text-[0.6875rem] font-semibold ${
                        st === 'known'
                          ? 'bg-[var(--jade-fill)] text-white'
                          : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                      }`}
                    >
                      Known
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMark(item.char, 'needs-review')}
                      className={`py-1 rounded text-[0.6875rem] font-semibold ${
                        st === 'needs-review'
                          ? 'bg-[var(--amber-fill)] text-white'
                          : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                      }`}
                    >
                      Review
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
