import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  Lock,
  RotateCcw,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { openReading, textbookName } from '../lib/originalReading';
import './OriginalReading.css';

type ReadingHandle = NonNullable<Awaited<ReturnType<typeof openReading>>>;
type Phase = 'loading' | 'ready' | 'empty' | 'error';

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.5;
const ZOOM_STEP = 0.25;

function clampZoom(value: number): number {
  const stepped = Math.round(value / ZOOM_STEP) * ZOOM_STEP;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(stepped * 100) / 100));
}

function isPdfFile(file: File): boolean {
  if (file.type === 'application/pdf') return true;
  return /\.pdf$/i.test(file.name) && (!file.type || file.type === 'application/octet-stream');
}

function messageOf(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === 'string' && error.trim()) return error;
  return fallback;
}

function safeDestroy(handle: ReadingHandle | null | undefined): void {
  try {
    handle?.destroy();
  } catch {
    // The PDF engine may already have released its worker; nothing else to clean up.
  }
}

export function OriginalReading({ book, lesson }: { book: number; lesson: number }) {
  const rawId = useId();
  const baseId = `or-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const toggleId = `${baseId}-toggle`;
  const panelId = `${baseId}-panel`;

  const [expanded, setExpanded] = useState(false);
  const [phase, setPhase] = useState<Phase>('loading');
  const [handle, setHandle] = useState<ReadingHandle | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [pageIndex, setPageIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [renderNonce, setRenderNonce] = useState(0);
  const [pendingName, setPendingName] = useState<string | null>(null);

  const handleRef = useRef<ReadingHandle | null>(null);
  const requestSeqRef = useRef(0);
  const renderSeqRef = useRef(0);
  const renderChainRef = useRef<Promise<void>>(Promise.resolve());
  const lastFileRef = useRef<File | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const releaseHandle = useCallback(() => {
    renderSeqRef.current += 1;
    const current = handleRef.current;
    handleRef.current = null;
    safeDestroy(current);
    renderChainRef.current = Promise.resolve();
  }, []);

  const load = useCallback(
    async (file?: File) => {
      const seq = ++requestSeqRef.current;
      releaseHandle();
      lastFileRef.current = file ?? null;
      setPendingName(file?.name ?? null);
      setHandle(null);
      setPageCount(0);
      setPageIndex(0);
      setZoom(1);
      setError(null);
      setActionError(null);
      setRenderError(null);
      setRendering(false);
      setPhase('loading');

      try {
        const next = await openReading(book, lesson, file);
        if (seq !== requestSeqRef.current) {
          safeDestroy(next);
          return;
        }
        if (!next || !Number.isFinite(next.pages) || next.pages < 1 || typeof next.render !== 'function') {
          safeDestroy(next);
          setPendingName(null);
          if (file) {
            setError('We couldn’t find lesson pages in that PDF. Try the original textbook file for this book.');
            setPhase('error');
          } else {
            setPhase('empty');
          }
          return;
        }
        handleRef.current = next;
        renderChainRef.current = Promise.resolve();
        setPendingName(null);
        setHandle(next);
        setPageCount(next.pages);
        setPageIndex(0);
        setPhase('ready');
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        setPendingName(null);
        setError(
          messageOf(
            err,
            file
              ? 'We couldn’t open that PDF. It may be damaged, password-protected, or not the right file.'
              : 'We couldn’t open the saved PDF. It may have been moved or removed from this device.',
          ),
        );
        setPhase('error');
      }
    },
    [book, lesson, releaseHandle],
  );

  // Open (or re-open) the saved PDF whenever the lesson changes.
  useEffect(() => {
    void load();
  }, [load]);

  // Destroy the active PDF document and ignore any in-flight requests on unmount.
  useEffect(
    () => () => {
      requestSeqRef.current += 1;
      releaseHandle();
    },
    [releaseHandle],
  );

  useEffect(() => {
    if (!expanded) {
      setRendering(false);
      setRenderError(null);
    }
  }, [expanded]);

  const safeIndex = pageCount > 0 ? Math.min(Math.max(pageIndex, 0), pageCount - 1) : 0;

  // Render the visible page. Obsolete requests are skipped before they start, and the
  // sequence guard discards anything that resolves after a newer page/zoom request.
  useEffect(() => {
    if (!expanded || phase !== 'ready' || !handle) return;
    if (safeIndex < 0 || safeIndex >= pageCount) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const seq = ++renderSeqRef.current;
    setRendering(true);
    setRenderError(null);

    const task = renderChainRef.current.then(async () => {
      if (seq !== renderSeqRef.current || handleRef.current !== handle) return;
      const target = canvasRef.current ?? canvas;
      await handle.render(safeIndex, target);
    });
    renderChainRef.current = task.catch(() => undefined);

    task.then(
      () => {
        if (seq === renderSeqRef.current) setRendering(false);
      },
      (err: unknown) => {
        if (seq !== renderSeqRef.current) return;
        setRendering(false);
        setRenderError(messageOf(err, 'This page couldn’t be drawn. Try reloading the page.'));
      },
    );

    return () => {
      renderSeqRef.current += 1;
    };
  }, [expanded, phase, handle, safeIndex, pageCount, renderNonce]);

  const goToPage = useCallback(
    (next: number) => {
      if (pageCount < 1) return;
      const clamped = Math.min(Math.max(next, 0), pageCount - 1);
      setPageIndex((current) => (current === clamped ? current : clamped));
    },
    [pageCount],
  );

  const openFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0] ?? null;
      // Reset so picking the same file again still fires a change event.
      event.target.value = '';
      if (!file) return;
      if (!isPdfFile(file)) {
        setActionError(`“${file.name}” isn’t a PDF. Choose a file that ends in .pdf.`);
        return;
      }
      void load(file);
    },
    [load],
  );

  const retry = useCallback(() => {
    const file = lastFileRef.current;
    if (phase === 'ready') {
      setRenderNonce((n) => n + 1);
      return;
    }
    void load(file ?? undefined);
  }, [load, phase]);

  const handleViewerKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goToPage(safeIndex - 1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        goToPage(safeIndex + 1);
      }
    },
    [goToPage, safeIndex],
  );

  const zoomOut = () => setZoom((z) => clampZoom(z - ZOOM_STEP));
  const zoomIn = () => setZoom((z) => clampZoom(z + ZOOM_STEP));
  const resetZoom = () => setZoom(1);

  const percent = Math.round(zoom * 100);
  const subtitle =
    phase === 'loading'
      ? pendingName
        ? `Opening “${pendingName}” on this device…`
        : 'Checking this device for the saved PDF…'
      : phase === 'ready'
        ? `${pageCount} page${pageCount === 1 ? '' : 's'} · rendered privately on this device`
        : phase === 'empty'
          ? 'Not added yet · choose the PDF from this device'
          : 'The saved PDF could not be opened';
  const badge = phase === 'ready' ? `${pageCount} ${pageCount === 1 ? 'page' : 'pages'}` : phase === 'loading' ? 'Loading' : phase === 'empty' ? 'Not added' : 'Needs attention';
  const liveMessage =
    phase === 'loading'
      ? 'Loading original textbook'
      : phase === 'ready'
        ? `Original textbook open. Page ${safeIndex + 1} of ${pageCount}${rendering ? ', rendering' : ''}.`
        : phase === 'error'
          ? 'Original textbook could not be opened.'
          : 'No original textbook PDF saved for this lesson.';

  return (
    <section
      className="or-card"
      data-phase={phase}
      data-expanded={expanded ? 'true' : 'false'}
      aria-labelledby={toggleId}
    >
      <h3 className="or-heading">
        <button
          type="button"
          id={toggleId}
          className="or-toggle"
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={() => setExpanded((open) => !open)}
        >
          <span className="or-toggle-icon" aria-hidden="true">
            <BookOpen size={18} strokeWidth={2} />
          </span>
          <span className="or-toggle-text">
            <span className="or-toggle-title">
              {expanded ? 'Close original textbook' : 'Open original textbook'}
              <span className={`or-badge or-badge--${phase}`}>{badge}</span>
            </span>
            <span className="or-toggle-subtitle">{subtitle}</span>
          </span>
          <ChevronDown className="or-chevron" size={20} aria-hidden="true" />
        </button>
      </h3>

      <input
        ref={fileInputRef}
        className="or-file-input"
        type="file"
        accept="application/pdf,.pdf"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleFileChange}
      />

      <p className="or-sr-only" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </p>

      {expanded && (
        <div id={panelId} className="or-panel" role="region" aria-labelledby={toggleId}>
          {phase === 'loading' && (
            <div className="or-state or-loading" role="status">
              <span className="or-loading-page" aria-hidden="true" />
              <span className="or-state-icon or-spin" aria-hidden="true">
                <Loader2 size={22} />
              </span>
              <span className="or-state-title">
                {pendingName ? 'Opening your PDF…' : 'Looking for the saved PDF…'}
              </span>
              <span className="or-state-copy">
                {pendingName
                  ? 'Rendering happens on this device. Larger textbooks can take a few seconds.'
                  : 'Everything stays in this browser — nothing is uploaded.'}
              </span>
            </div>
          )}

          {phase === 'empty' && (
            <div className="or-state or-empty">
              <span className="or-state-icon" aria-hidden="true">
                <FileText size={24} />
              </span>
              <span className="or-state-title">Add the original textbook PDF</span>
              <span className="or-state-copy">
                Choose <strong>{textbookName(book)}</strong> from this device. This edition opens to the
                exact lesson pages here, alongside the reading.
              </span>
              {actionError && (
                <p className="or-alert" role="alert">
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span>{actionError}</span>
                </p>
              )}
              <div className="or-state-actions">
                <button type="button" className="or-btn or-btn--primary" onClick={openFilePicker}>
                  <Upload size={16} aria-hidden="true" />
                  <span>Choose PDF</span>
                </button>
              </div>
              <span className="or-privacy">
                <Lock size={13} aria-hidden="true" />
                <span>Stays on this device · PDF files only · never uploaded</span>
              </span>
            </div>
          )}

          {phase === 'error' && (
            <div className="or-state or-error">
              <span className="or-state-icon" aria-hidden="true">
                <AlertTriangle size={24} />
              </span>
              <span className="or-state-title">We couldn’t open this PDF</span>
              <p className="or-alert" role="alert">
                <span>{error ?? 'Something went wrong while opening the PDF.'}</span>
              </p>
              {actionError && (
                <p className="or-alert" role="alert">
                  <span>{actionError}</span>
                </p>
              )}
              <div className="or-state-actions">
                <button type="button" className="or-btn or-btn--primary" onClick={retry}>
                  <RotateCcw size={16} aria-hidden="true" />
                  <span>Retry</span>
                </button>
                <button type="button" className="or-btn" onClick={openFilePicker}>
                  <Upload size={16} aria-hidden="true" />
                  <span>{lastFileRef.current ? 'Choose a different PDF' : 'Choose PDF'}</span>
                </button>
              </div>
              <span className="or-privacy">
                <Lock size={13} aria-hidden="true" />
                <span>Stays on this device · PDF files only · never uploaded</span>
              </span>
            </div>
          )}

          {phase === 'ready' && (
            <div className="or-ready">
              {actionError && (
                <p className="or-alert or-alert--inline" role="alert">
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span>{actionError}</span>
                </p>
              )}

              <div className="or-toolbar" role="toolbar" aria-label="Original textbook controls">
                <div className="or-group">
                  <button
                    type="button"
                    className="or-btn or-btn--icon"
                    aria-label="Previous page"
                    title="Previous page"
                    disabled={safeIndex <= 0}
                    onClick={() => goToPage(safeIndex - 1)}
                  >
                    <ChevronLeft size={18} aria-hidden="true" />
                    <span className="or-btn-label">Previous</span>
                  </button>
                  <span className="or-page-count" aria-live="off">
                    Page <strong>{safeIndex + 1}</strong> of {pageCount}
                  </span>
                  <button
                    type="button"
                    className="or-btn or-btn--icon"
                    aria-label="Next page"
                    title="Next page"
                    disabled={safeIndex >= pageCount - 1}
                    onClick={() => goToPage(safeIndex + 1)}
                  >
                    <span className="or-btn-label">Next</span>
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </div>

                <div className="or-group">
                  <button
                    type="button"
                    className="or-btn or-btn--icon"
                    aria-label="Zoom out"
                    title="Zoom out"
                    disabled={zoom <= ZOOM_MIN}
                    onClick={zoomOut}
                  >
                    <ZoomOut size={17} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="or-zoom-readout"
                    title="Reset zoom to fit width"
                    aria-label={`Zoom ${percent} percent. Reset to fit width`}
                    onClick={resetZoom}
                  >
                    {percent}%
                  </button>
                  <button
                    type="button"
                    className="or-btn or-btn--icon"
                    aria-label="Zoom in"
                    title="Zoom in"
                    disabled={zoom >= ZOOM_MAX}
                    onClick={zoomIn}
                  >
                    <ZoomIn size={17} aria-hidden="true" />
                  </button>
                  <span className="or-group-divider" aria-hidden="true" />
                    <button
                      type="button"
                      className="or-btn or-btn--icon"
                      aria-label="Replace PDF"
                      title="Replace PDF"
                      onClick={openFilePicker}
                    >
                      <Upload size={16} aria-hidden="true" />
                      <span className="or-btn-label">Replace PDF</span>
                    </button>
                </div>
              </div>

              <div className="or-viewer">
                <div
                  ref={viewerRef}
                  className="or-viewport"
                  tabIndex={0}
                  role="group"
                  aria-label={`Textbook page viewer. Page ${safeIndex + 1} of ${pageCount}. Use the left and right arrow keys to turn pages.`}
                  onKeyDown={handleViewerKeyDown}
                  data-rendering={rendering ? 'true' : 'false'}
                >
                  <div className="or-stage">
                    <canvas
                      ref={canvasRef}
                      className="or-canvas"
                      role="img"
                      aria-label={`Original textbook, page ${safeIndex + 1} of ${pageCount}`}
                      aria-busy={rendering || undefined}
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </div>

                {rendering && !renderError && (
                  <div className="or-render-status" role="status">
                    <Loader2 size={15} className="or-spin" aria-hidden="true" />
                    <span>Rendering page {safeIndex + 1}…</span>
                  </div>
                )}

                {renderError && (
                  <div className="or-render-error" role="alert">
                    <AlertTriangle size={20} aria-hidden="true" />
                    <p>{renderError}</p>
                    <button type="button" className="or-btn or-btn--primary" onClick={retry}>
                      <RotateCcw size={16} aria-hidden="true" />
                      <span>Retry page</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="or-footer">
                <span className="or-privacy">
                  <Lock size={13} aria-hidden="true" />
                  <span>Saved and rendered on this device only</span>
                </span>
                <span className="or-hint">Use ← → to turn pages when the viewer is focused</span>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default OriginalReading;
